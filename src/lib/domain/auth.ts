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

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 128;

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

	const password = typeof input.password === 'string' ? input.password : '';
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

	const confirmPassword = typeof input.confirmPassword === 'string' ? input.confirmPassword : '';
	if (password !== confirmPassword) {
		throw new DomainError('PASSWORD_MISMATCH', 'Parolele introduse nu coincid.');
	}

	const faculty = typeof input.faculty === 'string' ? input.faculty.trim().slice(0, 120) : '';

	return { name, email, password, faculty };
}

export function validateLoginInput(input: LoginInput): ValidatedLogin {
	const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
	if (!email || !email.includes('@')) {
		throw new DomainError('INVALID_EMAIL', 'Introdu o adresă de e-mail validă.');
	}

	const password = typeof input.password === 'string' ? input.password : '';
	if (!password) {
		throw new DomainError('INVALID_PASSWORD', 'Introdu parola contului.');
	}

	return { email, password };
}

export function sanitizeRedirectPath(raw: string | null | undefined): string {
	if (!raw) return '/';
	if (raw.startsWith('/') && !raw.startsWith('//')) {
		return raw;
	}
	return '/';
}
