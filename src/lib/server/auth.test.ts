import { describe, expect, test, vi } from 'vitest';

vi.mock('./db', () => ({ db: {} }));

import { hashPassword, hashToken, verifyPassword } from './auth';

describe('scrypt password hashing & SHA-256 token hashing', () => {
	test('hashes passwords with unique salts and verifies in constant time', async () => {
		const h1 = await hashPassword('MyCampus!Ride2026');
		const h2 = await hashPassword('MyCampus!Ride2026');

		expect(h1).not.toBe(h2);
		expect(h1.startsWith('scrypt:')).toBe(true);

		expect(await verifyPassword('MyCampus!Ride2026', h1)).toBe(true);
		expect(await verifyPassword('MyCampus!Ride2026', h2)).toBe(true);
		expect(await verifyPassword('WrongPass!99', h1)).toBe(false);
		expect(await verifyPassword('MyCampus!Ride2026', null)).toBe(false);
		expect(await verifyPassword('MyCampus!Ride2026', 'malformed')).toBe(false);
	});

	test('hashes session and auth tokens deterministically with SHA-256', () => {
		const digest = hashToken('raw-secret-token');
		expect(digest).toHaveLength(64);
		expect(digest).toBe(hashToken('raw-secret-token'));
		expect(digest).not.toBe(hashToken('other-secret-token'));
	});
});
