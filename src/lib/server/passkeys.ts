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
import { DomainError } from '$lib/domain/types';
import { getTrustedOrigin } from '$lib/server/auth';
import { db } from '$lib/server/db';
import { userPasskey } from '$lib/server/db/schema.carpool';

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
const MAX_CHALLENGES = 2000;
const RP_NAME = 'StudentCarpool';

function getRpConfig(url: URL) {
	const trustedOrigin = getTrustedOrigin(url);
	const parsed = new URL(trustedOrigin);
	return {
		rpName: RP_NAME,
		rpID: parsed.hostname,
		expectedOrigin: parsed.origin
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
	if (challengeStore.size >= MAX_CHALLENGES) {
		const firstKey = challengeStore.keys().next().value;
		if (firstKey) challengeStore.delete(firstKey);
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
		throw new DomainError('PASSKEY_CHALLENGE_EXPIRED', 'WebAuthn challenge expired.');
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
		throw new DomainError('PASSKEY_VERIFICATION_FAILED', 'Passkey verification failed.');
	}

	const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;
	const publicKeyB64 = Buffer.from(credential.publicKey).toString('base64url');
	const transports = JSON.stringify(credential.transports ?? []);
	const cleanName = label?.trim().slice(0, 60) || 'Passkey';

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

export async function beginPasskeyAuthentication(_email: string | undefined, url: URL) {
	const { rpID } = getRpConfig(url);

	// Use discoverable credentials (omit allowCredentials) to prevent unauthenticated account/credential enumeration
	const options = await generateAuthenticationOptions({
		rpID,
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
	if (!response || typeof response.id !== 'string' || !response.id.trim()) {
		throw new DomainError('INVALID_PAYLOAD', 'Invalid passkey response.');
	}

	const stored = consumeChallenge(`auth:${challengeId}`);
	if (!stored) {
		throw new DomainError('PASSKEY_CHALLENGE_EXPIRED', 'Passkey authentication challenge expired.');
	}

	const [passkey] = await db
		.select()
		.from(userPasskey)
		.where(eq(userPasskey.id, response.id))
		.limit(1);

	if (!passkey) {
		throw new DomainError('PASSKEY_NOT_FOUND', 'Passkey is not associated with any account.');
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
		throw new DomainError('PASSKEY_VERIFICATION_FAILED', 'Passkey authentication failed.');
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
