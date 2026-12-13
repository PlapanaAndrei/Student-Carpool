import { describe, expect, test } from 'vitest';
import {
	evaluatePasswordStrength,
	isCommonPassword,
	sanitizeRedirectPath,
	validateLoginInput,
	validatePasswordPair,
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
			password: 'MyUnique!Ride99',
			confirmPassword: 'MyUnique!Ride99',
			faculty: '  Facultatea de Matematică și Informatică  '
		});

		expect(res).toEqual({
			name: 'Radu Daniel',
			email: 'daniel.radu@s.unibuc.ro',
			password: 'MyUnique!Ride99',
			faculty: 'Facultatea de Matematică și Informatică'
		});
	});

	test('rejects non-university emails', () => {
		expect(
			codeOf(() =>
				validateRegistrationInput({
					name: 'Ion Popescu',
					email: 'ion@gmail.com',
					password: 'MyUnique!Ride99',
					confirmPassword: 'MyUnique!Ride99'
				})
			)
		).toBe('UNAUTHORIZED_EMAIL');
	});

	test('rejects weak, common, and mismatched passwords', () => {
		expect(codeOf(() => validatePasswordPair('short1', 'short1'))).toBe('WEAK_PASSWORD');
		expect(codeOf(() => validatePasswordPair('onlyletters', 'onlyletters'))).toBe('WEAK_PASSWORD');
		expect(codeOf(() => validatePasswordPair('Password123', 'Password123'))).toBe(
			'COMMON_PASSWORD'
		);
		expect(codeOf(() => validatePasswordPair('MyUnique!Ride99', 'OtherPass99!'))).toBe(
			'PASSWORD_MISMATCH'
		);
		expect(isCommonPassword('parola123')).toBe(true);
	});

	test('evaluates password strength levels accurately', () => {
		expect(evaluatePasswordStrength('').score).toBe(0);
		expect(evaluatePasswordStrength('Password123').score).toBe(1);
		expect(evaluatePasswordStrength('abc12345x').score).toBe(1);
		expect(evaluatePasswordStrength('MyCampusRide1').score).toBe(3);
		expect(evaluatePasswordStrength('MyCampus!Ride2026').score).toBe(4);
	});

	test('rejects too-short names', () => {
		expect(
			codeOf(() =>
				validateRegistrationInput({
					name: 'A',
					email: 'a@s.unibuc.ro',
					password: 'MyUnique!Ride99',
					confirmPassword: 'MyUnique!Ride99'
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
		expect(
			codeOf(() => validateLoginInput({ email: 'a@s.unibuc.ro', password: 'x'.repeat(200) }))
		).toBe('PASSWORD_TOO_LONG');
	});

	test('prevents open redirects including backslash and control char bypasses', () => {
		expect(sanitizeRedirectPath('/chat?ride=1')).toBe('/chat?ride=1');
		expect(sanitizeRedirectPath('https://evil.com')).toBe('/');
		expect(sanitizeRedirectPath('//evil.com')).toBe('/');
		expect(sanitizeRedirectPath('/\\evil.com')).toBe('/');
		expect(sanitizeRedirectPath('/\t/evil.com')).toBe('/');
		expect(sanitizeRedirectPath(null)).toBe('/');
	});
});
