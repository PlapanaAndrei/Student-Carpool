import { describe, expect, test } from 'vitest';
import { hashPassword, verifyPassword } from './auth';

describe('scrypt password hashing', () => {
	test('hashes passwords with unique salts and verifies correctly', async () => {
		const h1 = await hashPassword('StudentPass123');
		const h2 = await hashPassword('StudentPass123');

		expect(h1).not.toBe(h2);
		expect(h1.startsWith('scrypt:')).toBe(true);

		expect(await verifyPassword('StudentPass123', h1)).toBe(true);
		expect(await verifyPassword('StudentPass123', h2)).toBe(true);
		expect(await verifyPassword('WrongPass123', h1)).toBe(false);
		expect(await verifyPassword('StudentPass123', null)).toBe(false);
		expect(await verifyPassword('StudentPass123', 'malformed')).toBe(false);
	});
});
