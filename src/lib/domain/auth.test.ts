import { describe, expect, test } from 'vitest';
import {
	sanitizeRedirectPath,
	validateLoginInput,
	validateRegistrationInput
} from './auth';

function codeOf(fn: () => unknown): string | undefined {
	try {
		fn();
	} catch (e) {
		return (e as { code?: string }).code;
	}
}

describe('validateRegistrationInput', () => {
	test('accepts valid Romanian university registration input', () => {
		const res = validateRegistrationInput({
			name: '  Radu Daniel  ',
			email: '  Daniel.Radu@S.UniBuc.ro ',
			password: 'Password123',
			confirmPassword: 'Password123',
			faculty: '  Facultatea de Matematică și Informatică  '
		});

		expect(res).toEqual({
			name: 'Radu Daniel',
			email: 'daniel.radu@s.unibuc.ro',
			password: 'Password123',
			faculty: 'Facultatea de Matematică și Informatică'
		});
	});

	test('rejects non-university emails', () => {
		expect(
			codeOf(() =>
				validateRegistrationInput({
					name: 'Ion Popescu',
					email: 'ion@gmail.com',
					password: 'Password123',
					confirmPassword: 'Password123'
				})
			)
		).toBe('UNAUTHORIZED_EMAIL');
	});

	test('rejects weak passwords and mismatched confirmation', () => {
		expect(
			codeOf(() =>
				validateRegistrationInput({
					name: 'Ion Popescu',
					email: 'ion@s.unibuc.ro',
					password: 'short1',
					confirmPassword: 'short1'
				})
			)
		).toBe('WEAK_PASSWORD');

		expect(
			codeOf(() =>
				validateRegistrationInput({
					name: 'Ion Popescu',
					email: 'ion@s.unibuc.ro',
					password: 'onlyletters',
					confirmPassword: 'onlyletters'
				})
			)
		).toBe('WEAK_PASSWORD');

		expect(
			codeOf(() =>
				validateRegistrationInput({
					name: 'Ion Popescu',
					email: 'ion@s.unibuc.ro',
					password: 'Password123',
					confirmPassword: 'Password456'
				})
			)
		).toBe('PASSWORD_MISMATCH');
	});

	test('rejects too-short names', () => {
		expect(
			codeOf(() =>
				validateRegistrationInput({
					name: 'A',
					email: 'a@s.unibuc.ro',
					password: 'Password123',
					confirmPassword: 'Password123'
				})
			)
		).toBe('INVALID_NAME');
	});
});

describe('validateLoginInput & sanitizeRedirectPath', () => {
	test('validates login credentials presence and normalizes email', () => {
		expect(validateLoginInput({ email: ' User@Stud.UBBCluj.ro ', password: 'secret' })).toEqual({
			email: 'user@stud.ubbcluj.ro',
			password: 'secret'
		});

		expect(codeOf(() => validateLoginInput({ email: '', password: 'secret' }))).toBe(
			'INVALID_EMAIL'
		);
		expect(codeOf(() => validateLoginInput({ email: 'a@s.unibuc.ro', password: '' }))).toBe(
			'INVALID_PASSWORD'
		);
	});

	test('prevents open redirects', () => {
		expect(sanitizeRedirectPath('/chat?ride=1')).toBe('/chat?ride=1');
		expect(sanitizeRedirectPath('https://evil.com')).toBe('/');
		expect(sanitizeRedirectPath('//evil.com')).toBe('/');
		expect(sanitizeRedirectPath(null)).toBe('/');
	});
});
