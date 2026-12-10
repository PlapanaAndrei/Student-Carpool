import { randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { eq } from 'drizzle-orm';
import type { Cookies } from '@sveltejs/kit';
import { db } from '$lib/server/db';
import { appUser, userSession } from '$lib/server/db/schema.carpool';
import type { AppUser } from '$lib/server/users';

const scrypt = promisify(scryptCb);
const KEY_LENGTH = 64;
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

export const SESSION_COOKIE_NAME = 'sc_session';

export async function hashPassword(password: string): Promise<string> {
	const salt = randomBytes(16).toString('hex');
	const derived = (await scrypt(password, salt, KEY_LENGTH)) as Buffer;
	return `scrypt:${salt}:${derived.toString('hex')}`;
}

export async function verifyPassword(password: string, storedHash: string | null): Promise<boolean> {
	if (!storedHash || !storedHash.startsWith('scrypt:')) return false;

	const parts = storedHash.split(':');
	if (parts.length !== 3) return false;

	const [, salt, hexKey] = parts;
	if (!salt || !hexKey) return false;

	const expected = Buffer.from(hexKey, 'hex');
	const derived = (await scrypt(password, salt, expected.length)) as Buffer;

	if (derived.length !== expected.length) return false;
	return timingSafeEqual(derived, expected);
}

export async function createSession(userId: string, cookies: Cookies): Promise<string> {
	const token = randomBytes(32).toString('hex');
	const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

	await db.insert(userSession).values({
		id: token,
		userId,
		expiresAt
	});

	cookies.set(SESSION_COOKIE_NAME, token, {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure: process.env.NODE_ENV === 'production',
		expires: expiresAt
	});

	return token;
}

export async function getSessionUser(token: string): Promise<AppUser | null> {
	const [row] = await db
		.select({
			sessionId: userSession.id,
			expiresAt: userSession.expiresAt,
			user: appUser
		})
		.from(userSession)
		.innerJoin(appUser, eq(userSession.userId, appUser.id))
		.where(eq(userSession.id, token))
		.limit(1);

	if (!row) return null;

	if (row.expiresAt.getTime() <= Date.now()) {
		await db.delete(userSession).where(eq(userSession.id, row.sessionId));
		return null;
	}

	return {
		id: row.user.id,
		name: row.user.name,
		email: row.user.email,
		universityShortName: row.user.universityShortName,
		universityName: row.user.universityName
	};
}

export async function invalidateSession(token: string | undefined, cookies: Cookies): Promise<void> {
	if (token) {
		await db.delete(userSession).where(eq(userSession.id, token));
	}
	cookies.delete(SESSION_COOKIE_NAME, { path: '/' });
}
