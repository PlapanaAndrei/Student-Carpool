import { fail, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { validatePasswordPair } from '$lib/domain/auth';
import { DomainError } from '$lib/domain/types';
import {
	consumeAuthToken,
	hashPassword,
	peekAuthToken,
	revokeAllUserSessions
} from '$lib/server/auth';
import { db } from '$lib/server/db';
import { appUser } from '$lib/server/db/schema.carpool';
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
	default: async ({ request }) => {
		const formData = await request.formData();
		const token = formData.get('token');
		const password = formData.get('password');
		const confirmPassword = formData.get('confirmPassword');

		if (typeof token !== 'string' || !token.trim()) {
			return fail(400, { error: 'Link de resetare lipsă sau invalid.' });
		}

		let validatedPassword: string;
		try {
			validatedPassword = validatePasswordPair(password, confirmPassword);
		} catch (e) {
			if (e instanceof DomainError) {
				return fail(400, { error: e.message });
			}
			throw e;
		}

		const consumed = await consumeAuthToken(token, 'reset_password');
		if (!consumed) {
			return fail(400, {
				error: 'Link-ul de resetare a expirat sau a fost deja folosit. Solicită unul nou.'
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
