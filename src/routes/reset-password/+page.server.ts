import { fail, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { validatePasswordPair } from '$lib/domain/auth';
import { DomainError } from '$lib/domain/types';
import { localizeAuthDomainError } from '$lib/i18n/authErrors';
import * as m from '$lib/paraglide/messages';
import {
	consumeAuthToken,
	hashPassword,
	peekAuthToken,
	revokeAllUserSessions
} from '$lib/server/auth';
import { db } from '$lib/server/db';
import { appUser } from '$lib/server/db/schema.carpool';
import { consumeRateLimit } from '$lib/server/rateLimit';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url, setHeaders }) => {
	setHeaders({ 'Referrer-Policy': 'no-referrer' });

	const token = url.searchParams.get('token');
	if (!token) {
		return { valid: false, token: '' };
	}

	const valid = Boolean(await peekAuthToken(token, 'reset_password'));
	return { valid, token };
};

export const actions: Actions = {
	default: async ({ request, getClientAddress }) => {
		const ip = getClientAddress();
		const rl = consumeRateLimit(`reset:ip:${ip}`, 10, 15 * 60 * 1000);
		if (!rl.allowed) {
			return fail(429, {
				error: m.auth_err_rate_limit({ seconds: rl.retryAfterSeconds })
			});
		}

		const formData = await request.formData();
		const token = formData.get('token');
		const password = formData.get('password');
		const confirmPassword = formData.get('confirmPassword');

		if (typeof token !== 'string' || !token.trim()) {
			return fail(400, { error: m.auth_err_reset_missing_token() });
		}

		let validatedPassword: string;
		try {
			validatedPassword = validatePasswordPair(password, confirmPassword);
		} catch (e) {
			if (e instanceof DomainError) {
				return fail(400, { error: localizeAuthDomainError(e.code, e.message) });
			}
			throw e;
		}

		const consumed = await consumeAuthToken(token, 'reset_password');
		if (!consumed) {
			return fail(400, {
				error: m.auth_err_reset_expired_token()
			});
		}

		const newHash = await hashPassword(validatedPassword);
		await db
			.update(appUser)
			.set({ passwordHash: newHash })
			.where(eq(appUser.id, consumed.userId));

		// Revoke all existing sessions on password reset
		await revokeAllUserSessions(consumed.userId);

		throw redirect(303, '/login?reset=success');
	}
};
