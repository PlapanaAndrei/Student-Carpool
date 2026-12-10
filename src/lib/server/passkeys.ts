import {
	generateAuthenticationOptions,
	generateRegistrationOptions,
	verifyAuthenticationResponse,
	verifyRegistrationResponse,
	type AuthenticatorTransportFuture,
	type RegistrationResponseJSON,
	type AuthenticationResponseJSON
} from '@simplewebauthn/server';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { appUser, userPasskey } from '$lib/server/db/schema.carpool';

interface StoredChallenge {
	challenge: string;
	userId?: string;
	expiresAt: number;
}

const CHALLENGE_KEY = Symbol.for('studentcarpool.webauthnChallenges');
const g = globalThis as Record<symbol, unknown>;

const challengeStore: Map<string, StoredChallenge> =
	(g[CHALLENGE_KEY] as Map<string, StoredChallenge> | undefined) ??
	((g[CHALLENGE_KEY] = new Map<string, StoredChallenge>()) as Map<string, StoredChallenge>);

const CHALLENGE_TTL_MS = 1000 * 60 * 5; // 5 minutes
const RP_NAME = 'StudentCarpool';

function getRpConfig(url: URL) {
	return {
		rpName: RP_NAME,
		rpID: url.hostname,
		expectedOrigin: url.origin
	};
}

function parseTransports(raw: string): AuthenticatorTransportFuture[] | undefined {
	try {
		const parsed = JSON.parse(raw);
		return Array.isArray(parsed) ? (parsed as AuthenticatorTransportFuture[]) : undefined;
	} catch {
		return undefined;
	}
}

function saveChallenge(key: string, challenge: string, userId?: string) {
	const now = Date.now();
	for (const [k, v] of challengeStore.entries()) {
		if (v.expiresAt <= now) challengeStore.delete(k);
	}
	challengeStore.set(key, { challenge, userId, expiresAt: now + CHALLENGE_TTL_MS });
}

function consumeChallenge(key: string): StoredChallenge | null {
	const entry = challengeStore.get(key);
	challengeStore.delete(key);
	if (!entry || entry.expiresAt <= Date.now()) return null;
	return entry;
}

export async function listUserPasskeys(userId: string) {
	const rows = await db
		.select({
			id: userPasskey.id,
			name: userPasskey.name,
			deviceType: userPasskey.deviceType,
			backedUp: userPasskey.backedUp,
			lastUsedAt: userPasskey.lastUsedAt,
			createdAt: userPasskey.createdAt
		})
		.from(userPasskey)
		.where(eq(userPasskey.userId, userId))
		.orderBy(desc(userPasskey.createdAt));

	return rows.map((r) => ({
		id: r.id,
		name: r.name,
		deviceType: r.deviceType,
		backedUp: r.backedUp,
		lastUsedAt: r.lastUsedAt ? r.lastUsedAt.toISOString() : null,
		createdAt: r.createdAt.toISOString()
	}));
}

export async function deleteUserPasskey(userId: string, passkeyId: string): Promise<boolean> {
	const deleted = await db
		.delete(userPasskey)
		.where(and(eq(userPasskey.id, passkeyId), eq(userPasskey.userId, userId)))
		.returning({ id: userPasskey.id });
	return deleted.length > 0;
}

export async function beginPasskeyRegistration(
	user: { id: string; email: string; name: string },
	url: URL
) {
	const { rpName, rpID } = getRpConfig(url);
	const existing = await db
		.select({ id: userPasskey.id, transports: userPasskey.transports })
		.from(userPasskey)
		.where(eq(userPasskey.userId, user.id));

	const options = await generateRegistrationOptions({
		rpName,
		rpID,
		userID: new TextEncoder().encode(user.id),
		userName: user.email,
		userDisplayName: user.name,
		attestationType: 'none',
		excludeCredentials: existing.map((p) => ({
			id: p.id,
			transports: parseTransports(p.transports)
		})),
		authenticatorSelection: {
			residentKey: 'preferred',
			userVerification: 'preferred'
		}
	});

	saveChallenge(`reg:${user.id}`, options.challenge, user.id);
	return options;
}

export async function finishPasskeyRegistration(
	userId: string,
	response: RegistrationResponseJSON,
	label: string | undefined,
	url: URL
) {
	const stored = consumeChallenge(`reg:${userId}`);
	if (!stored) {
		throw new Error('Provocarea WebAuthn a expirat. Încearcă din nou.');
	}

	const { rpID, expectedOrigin } = getRpConfig(url);
	const verification = await verifyRegistrationResponse({
		response,
		expectedChallenge: stored.challenge,
		expectedOrigin,
		expectedRPID: rpID,
		requireUserVerification: false
	});

	if (!verification.verified || !verification.registrationInfo) {
		throw new Error('Verificarea Passkey-ului a eșuat.');
	}

	const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;
	const publicKeyB64 = Buffer.from(credential.publicKey).toString('base64url');
	const transports = JSON.stringify(credential.transports ?? []);
	const cleanName = label?.trim().slice(0, 60) || 'Dispozitiv Passkey';

	await db.insert(userPasskey).values({
		id: credential.id,
		userId,
		name: cleanName,
		publicKey: publicKeyB64,
		counter: credential.counter,
		deviceType: credentialDeviceType,
		backedUp: credentialBackedUp,
		transports
	});

	return { id: credential.id, name: cleanName };
}

export async function beginPasskeyAuthentication(email: string | undefined, url: URL) {
	const { rpID } = getRpConfig(url);
	let allowCredentials: { id: string; transports?: AuthenticatorTransportFuture[] }[] | undefined;

	if (email && email.trim()) {
		const [user] = await db
			.select({ id: appUser.id })
			.from(appUser)
			.where(eq(appUser.email, email.trim().toLowerCase()))
			.limit(1);

		if (user) {
			const keys = await db
				.select({ id: userPasskey.id, transports: userPasskey.transports })
				.from(userPasskey)
				.where(eq(userPasskey.userId, user.id));

			if (keys.length > 0) {
				allowCredentials = keys.map((k) => ({
					id: k.id,
					transports: parseTransports(k.transports)
				}));
			}
		}
	}

	const options = await generateAuthenticationOptions({
		rpID,
		allowCredentials,
		userVerification: 'preferred'
	});

	const challengeId = crypto.randomUUID();
	saveChallenge(`auth:${challengeId}`, options.challenge);

	return { challengeId, options };
}

export async function finishPasskeyAuthentication(
	challengeId: string,
	response: AuthenticationResponseJSON,
	url: URL
): Promise<{ userId: string }> {
	const stored = consumeChallenge(`auth:${challengeId}`);
	if (!stored) {
		throw new Error('Sesiunea de autentificare Passkey a expirat. Încearcă din nou.');
	}

	const [passkey] = await db
		.select()
		.from(userPasskey)
		.where(eq(userPasskey.id, response.id))
		.limit(1);

	if (!passkey) {
		throw new Error('Passkey-ul nu este asociat niciunui cont.');
	}

	const { rpID, expectedOrigin } = getRpConfig(url);
	const verification = await verifyAuthenticationResponse({
		response,
		expectedChallenge: stored.challenge,
		expectedOrigin,
		expectedRPID: rpID,
		credential: {
			id: passkey.id,
			publicKey: new Uint8Array(Buffer.from(passkey.publicKey, 'base64url')),
			counter: passkey.counter,
			transports: parseTransports(passkey.transports)
		},
		requireUserVerification: false
	});

	if (!verification.verified) {
		throw new Error('Autentificarea cu Passkey a eșuat.');
	}

	await db
		.update(userPasskey)
		.set({
			counter: verification.authenticationInfo.newCounter,
			lastUsedAt: new Date()
		})
		.where(eq(userPasskey.id, passkey.id));

	return { userId: passkey.userId };
}
