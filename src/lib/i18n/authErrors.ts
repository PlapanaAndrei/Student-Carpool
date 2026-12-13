import * as m from '$lib/paraglide/messages';
import type { PasswordStrength } from '$lib/domain/auth';

export function localizeAuthDomainError(code: string, fallback: string): string {
	switch (code) {
		case 'INVALID_NAME':
			return m.auth_err_invalid_name();
		case 'UNAUTHORIZED_EMAIL':
			return m.auth_err_unauthorized_email();
		case 'WEAK_PASSWORD':
			return m.auth_err_weak_password();
		case 'PASSWORD_TOO_LONG':
			return m.auth_err_password_too_long();
		case 'COMMON_PASSWORD':
			return m.auth_err_common_password();
		case 'PASSWORD_MISMATCH':
			return m.auth_err_password_mismatch();
		case 'INVALID_EMAIL':
			return m.auth_err_invalid_email();
		case 'INVALID_PASSWORD':
			return m.auth_err_invalid_credentials();
		default:
			return fallback;
	}
}

export function localizePasswordStrength(score: PasswordStrength['score']): string {
	switch (score) {
		case 0:
			return m.password_strength_0();
		case 1:
			return m.password_strength_1();
		case 2:
			return m.password_strength_2();
		case 3:
			return m.password_strength_3();
		case 4:
			return m.password_strength_4();
	}
}
