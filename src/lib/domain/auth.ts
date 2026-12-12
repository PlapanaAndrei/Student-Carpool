import { DomainError } from './types';
import { isAuthorizedUniversityEmail } from './university';

export interface RegistrationInput {
	name: unknown;
	email: unknown;
	password: unknown;
	confirmPassword: unknown;
	faculty?: unknown;
}

export interface ValidatedRegistration {
	name: string;
	email: string;
	password: string;
	faculty: string;
}

export interface LoginInput {
	email: unknown;
	password: unknown;
}

export interface ValidatedLogin {
	email: string;
	password: string;
}

export interface PasswordStrength {
	score: 0 | 1 | 2 | 3 | 4;
	label: 'Foarte slabă' | 'Slabă' | 'Medie' | 'Bună' | 'Puternică';
}

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 128;

// NIST SP 800-63B common/compromised password blocklist (normalized lowercase)
const BLOCKED_COMMON_PASSWORDS = new Set([
	'password1',
	'password12',
	'password123',
	'password1234',
	'parola123',
	'parola1234',
	'qwerty123',
	'qwerty1234',
	'12345678',
	'123456789',
	'1234567890',
	'abc12345',
	'abcdef12',
	'student123',
	'carpool123',
	'admin123',
	'admin1234',
	'welcome1',
	'welcome123',
	'letmein1',
	'letmein123',
	'iloveyou1',
	'unibuc123',
	'romania123'
]);

export function isCommonPassword(password: string): boolean {
	return BLOCKED_COMMON_PASSWORDS.has(password.trim().toLowerCase());
}

export function evaluatePasswordStrength(password: string): PasswordStrength {
	if (!password) {
		return { score: 0, label: 'Foarte slabă' };
	}

	if (isCommonPassword(password) || password.length < MIN_PASSWORD_LENGTH) {
		return { score: 1, label: 'Slabă' };
	}

	let points = 1;
	if (password.length >= 12) points++;
	if (/[a-z]/.test(password) && /[A-Z]/.test(password)) points++;
	if (/[0-9]/.test(password) && /[^A-Za-z0-9]/.test(password)) points++;

	const score = Math.min(4, points) as 1 | 2 | 3 | 4;
	const labels: Record<1 | 2 | 3 | 4, PasswordStrength['label']> = {
		1: 'Slabă',
		2: 'Medie',
		3: 'Bună',
		4: 'Puternică'
	};

	return { score, label: labels[score] };
}

export function validatePasswordPair(passwordRaw: unknown, confirmPasswordRaw: unknown): string {
	const password = typeof passwordRaw === 'string' ? passwordRaw : '';
	if (password.length < MIN_PASSWORD_LENGTH) {
		throw new DomainError(
			'WEAK_PASSWORD',
			`Parola trebuie să aibă cel puțin ${MIN_PASSWORD_LENGTH} caractere.`
		);
	}
	if (password.length > MAX_PASSWORD_LENGTH) {
		throw new DomainError(
			'PASSWORD_TOO_LONG',
			`Parola nu poate depăși ${MAX_PASSWORD_LENGTH} de caractere.`
		);
	}
	if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
		throw new DomainError(
			'WEAK_PASSWORD',
			'Parola trebuie să conțină cel puțin o literă și o cifră.'
		);
	}
	if (isCommonPassword(password)) {
		throw new DomainError(
			'COMMON_PASSWORD',
			'Această parolă este prea comună și nesigură. Alege o parolă unică.'
		);
	}

	const confirmPassword = typeof confirmPasswordRaw === 'string' ? confirmPasswordRaw : '';
	if (password !== confirmPassword) {
		throw new DomainError('PASSWORD_MISMATCH', 'Parolele introduse nu coincid.');
	}

	return password;
}

export function validateRegistrationInput(input: RegistrationInput): ValidatedRegistration {
	const name = typeof input.name === 'string' ? input.name.trim() : '';
	if (name.length < 2 || name.length > 80) {
		throw new DomainError(
			'INVALID_NAME',
			'Numele complet trebuie să aibă între 2 și 80 de caractere.'
		);
	}

	const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
	if (!email || !isAuthorizedUniversityEmail(email)) {
		throw new DomainError(
			'UNAUTHORIZED_EMAIL',
			'Folosește o adresă de e-mail instituțională validă dintr-o universitate din România (ex: @s.unibuc.ro, @stud.ubbcluj.ro, @stud.acs.upb.ro).'
		);
	}

	const password = validatePasswordPair(input.password, input.confirmPassword);
	const faculty = typeof input.faculty === 'string' ? input.faculty.trim().slice(0, 120) : '';

	return { name, email, password, faculty };
}

export function validateLoginInput(input: LoginInput): ValidatedLogin {
	const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
	if (!email || !email.includes('@') || email.length > 254) {
		throw new DomainError('INVALID_EMAIL', 'Introdu o adresă de e-mail validă.');
	}

	const password = typeof input.password === 'string' ? input.password : '';
	if (!password) {
		throw new DomainError('INVALID_PASSWORD', 'Introdu parola contului.');
	}
	if (password.length > MAX_PASSWORD_LENGTH) {
		throw new DomainError(
			'PASSWORD_TOO_LONG',
			`Parola nu poate depăși ${MAX_PASSWORD_LENGTH} de caractere.`
		);
	}

	return { email, password };
}

export function sanitizeRedirectPath(raw: string | null | undefined): string {
	if (!raw) return '/';
	if (!raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\')) {
		return '/';
	}
	if (raw.includes('\\') || /[\u0000-\u001f\u007f]/.test(raw)) {
		return '/';
	}
	try {
		const parsed = new URL(raw, 'http://localhost');
		if (parsed.origin !== 'http://localhost') return '/';
		return `${parsed.pathname}${parsed.search}${parsed.hash}`;
	} catch {
		return '/';
	}
}
