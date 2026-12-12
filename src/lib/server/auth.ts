import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { and, desc, eq, gt, ne } from 'drizzle-orm';
import type { Cookies } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import { db } from '$lib/server/db';
import {
	appUser,
	authToken,
	userSession,
	type AuthTokenPurpose
} from '$lib/server/db/schema.carpool';
import { realtimeHub } from '$lib/server/realtime/hub';
import type { AppUser } from '$lib/server/users';

export function getTrustedOrigin(fallbackUrl: URL): string {
	const configured = (env.ORIGIN || env.APP_ORIGIN || '').trim();
	if (configured) {
		try {
			return new URL(configured).origin;
		} catch {
			// Fall back to request URL if misconfigured
		}
	}
	return fallbackUrl.origin;
}

const scrypt = promisify(scryptCb);
const KEY_LENGTH = 64;
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days
const LAST_USED_UPDATE_INTERVAL_MS = 1000 * 60 * 5; // 5 minutes

export const SESSION_COOKIE_NAME = 'sc_session';

// Constant valid scrypt hash used when user does not exist (mitigates timing attacks on /login)
const DUMMY_PASSWORD_HASH =
	'scrypt:00112233445566778899aabbccddeeff:' + '00'.repeat(KEY_LENGTH);

export interface ActiveSessionInfo {
	id: string;
	userAgent: string;
	ipAddress: string;
	lastUsedAt: string;
	createdAt: string;
	expiresAt: string;
	isCurrent: boolean;
}

export function hashToken(rawToken: string): string {
	return createHash('sha256').update(rawToken).digest('hex');
}

export async function hashPassword(password: string): Promise<string> {
	const salt = randomBytes(16).toString('hex');
	const derived = (await scrypt(password, salt, KEY_LENGTH)) as Buffer;
	return `scrypt:${salt}:${derived.toString('hex')}`;
}

export async function verifyPassword(password: string, storedHash: string | null): Promise<boolean> {
	const hasRealHash = Boolean(storedHash && storedHash.startsWith('scrypt:'));
	const targetHash = hasRealHash && storedHash ? storedHash : DUMMY_PASSWORD_HASH;

	const parts = targetHash.split(':');
	if (parts.length !== 3) return false;

	const [, salt, hexKey] = parts;
	if (!salt || !hexKey) return false;

	const expected = Buffer.from(hexKey, 'hex');
	const derived = (await scrypt(password, salt, expected.length)) as Buffer;

	if (derived.length !== expected.length) return false;
	const match = timingSafeEqual(derived, expected);
	return hasRealHash && match;
}

export async function createSession(
	userId: string,
	cookies: Cookies,
	meta: { userAgent?: string; ipAddress?: string } = {}
): Promise<string> {
	// Clean up any prior session cookie owned by this browser to prevent orphaned DB sessions
	const previousToken = cookies.get(SESSION_COOKIE_NAME);
	if (previousToken) {
		const prevHash = hashToken(previousToken);
		await db.delete(userSession).where(eq(userSession.id, prevHash)).catch(() => {});
		realtimeHub.disconnectSession(prevHash);
	}

	const rawToken = randomBytes(32).toString('hex');
	const tokenHash = hashToken(rawToken);
	const now = new Date();
	const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);

	await db.insert(userSession).values({
		id: tokenHash,
		userId,
		userAgent: (meta.userAgent ?? '').slice(0, 256),
		ipAddress: (meta.ipAddress ?? '').slice(0, 64),
		lastUsedAt: now,
		expiresAt
	});

	cookies.set(SESSION_COOKIE_NAME, rawToken, {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure: process.env.NODE_ENV === 'production',
		expires: expiresAt
	});

	return tokenHash;
}

export async function getSessionContext(
	rawToken: string
): Promise<{ user: AppUser; sessionId: string; expiresAtMs: number } | null> {
	const tokenHash = hashToken(rawToken);

	const [row] = await db
		.select({
			sessionId: userSession.id,
			expiresAt: userSession.expiresAt,
			lastUsedAt: userSession.lastUsedAt,
			user: appUser
		})
		.from(userSession)
		.innerJoin(appUser, eq(userSession.userId, appUser.id))
		.where(eq(userSession.id, tokenHash))
		.limit(1);

	if (!row) return null;

	const now = Date.now();
	if (row.expiresAt.getTime() <= now) {
		await db.delete(userSession).where(eq(userSession.id, row.sessionId));
		return null;
	}

	if (now - row.lastUsedAt.getTime() > LAST_USED_UPDATE_INTERVAL_MS) {
		await db
			.update(userSession)
			.set({ lastUsedAt: new Date(now) })
			.where(eq(userSession.id, row.sessionId));
	}

	return {
		sessionId: row.sessionId,
		expiresAtMs: row.expiresAt.getTime(),
		user: {
			id: row.user.id,
			name: row.user.name,
			email: row.user.email,
			universityShortName: row.user.universityShortName,
			universityName: row.user.universityName,
			emailVerifiedAt: row.user.emailVerifiedAt ? row.user.emailVerifiedAt.toISOString() : null
		}
	};
}

export async function invalidateSession(
	rawToken: string | undefined,
	cookies: Cookies
): Promise<void> {
	if (rawToken) {
		const tokenHash = hashToken(rawToken);
		await db.delete(userSession).where(eq(userSession.id, tokenHash));
		realtimeHub.disconnectSession(tokenHash);
	}
	cookies.delete(SESSION_COOKIE_NAME, { path: '/' });
}

export async function listActiveUserSessions(
	userId: string,
	currentSessionId?: string
): Promise<ActiveSessionInfo[]> {
	const rows = await db
		.select({
			id: userSession.id,
			userAgent: userSession.userAgent,
			ipAddress: userSession.ipAddress,
			lastUsedAt: userSession.lastUsedAt,
			createdAt: userSession.createdAt,
			expiresAt: userSession.expiresAt
		})
		.from(userSession)
		.where(and(eq(userSession.userId, userId), gt(userSession.expiresAt, new Date())))
		.orderBy(desc(userSession.lastUsedAt));

	return rows.map((r) => ({
		id: r.id,
		userAgent: r.userAgent || 'Browser necunoscut',
		ipAddress: r.ipAddress || '—',
		lastUsedAt: r.lastUsedAt.toISOString(),
		createdAt: r.createdAt.toISOString(),
		expiresAt: r.expiresAt.toISOString(),
		isCurrent: Boolean(currentSessionId && r.id === currentSessionId)
	}));
}

export async function revokeUserSessionById(userId: string, sessionId: string): Promise<boolean> {
	const deleted = await db
		.delete(userSession)
		.where(and(eq(userSession.id, sessionId), eq(userSession.userId, userId)))
		.returning({ id: userSession.id });
	if (deleted.length > 0) {
		realtimeHub.disconnectSession(sessionId);
		return true;
	}
	return false;
}

export async function revokeAllUserSessions(
	userId: string,
	exceptSessionId?: string
): Promise<number> {
	const condition = exceptSessionId
		? and(eq(userSession.userId, userId), ne(userSession.id, exceptSessionId))
		: eq(userSession.userId, userId);

	const deleted = await db.delete(userSession).where(condition).returning({ id: userSession.id });
	if (deleted.length > 0) {
		realtimeHub.disconnectUserSessions(userId, exceptSessionId);
	}
	return deleted.length;
}

export async function issueAuthToken(
	userId: string,
	purpose: AuthTokenPurpose,
	ttlMs: number
): Promise<string> {
	const rawToken = randomBytes(32).toString('base64url');
	const tokenHash = hashToken(rawToken);
	const expiresAt = new Date(Date.now() + ttlMs);

	// Atomically replace any previous unused token for the same user + purpose
	await db.transaction(async (tx) => {
		await tx
			.delete(authToken)
			.where(and(eq(authToken.userId, userId), eq(authToken.purpose, purpose)));

		await tx.insert(authToken).values({
			tokenHash,
			userId,
			purpose,
			expiresAt
		});
	});

	return rawToken;
}

export async function peekAuthToken(
	rawToken: string,
	purpose: AuthTokenPurpose
): Promise<{ userId: string } | null> {
	const tokenHash = hashToken(rawToken);
	const [row] = await db
		.select({ userId: authToken.userId, expiresAt: authToken.expiresAt })
		.from(authToken)
		.where(and(eq(authToken.tokenHash, tokenHash), eq(authToken.purpose, purpose)))
		.limit(1);

	if (!row || row.expiresAt.getTime() <= Date.now()) {
		return null;
	}

	return { userId: row.userId };
}

export async function consumeAuthToken(
	rawToken: string,
	purpose: AuthTokenPurpose
): Promise<{ userId: string } | null> {
	const tokenHash = hashToken(rawToken);
	const [deleted] = await db
		.delete(authToken)
		.where(and(eq(authToken.tokenHash, tokenHash), eq(authToken.purpose, purpose)))
		.returning({ userId: authToken.userId, expiresAt: authToken.expiresAt });

	if (!deleted || deleted.expiresAt.getTime() <= Date.now()) {
		return null;
	}

	return { userId: deleted.userId };
}
