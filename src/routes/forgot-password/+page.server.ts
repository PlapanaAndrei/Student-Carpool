import { fail, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { getTrustedOrigin, issueAuthToken } from '$lib/server/auth';
import { db } from '$lib/server/db';
import { appUser } from '$lib/server/db/schema.carpool';
import { sendPasswordResetEmail } from '$lib/server/mailer';
import { consumeRateLimit } from '$lib/server/rateLimit';
import * as m from '$lib/paraglide/messages';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	if (locals.user) {
		throw redirect(303, '/');
	}
	return {};
};

export const actions: Actions = {
	default: async ({ request, url, getClientAddress }) => {
		const ip = getClientAddress();
		const ipLimit = consumeRateLimit(`forgot:ip:${ip}`, 10, 15 * 60 * 1000);
		if (!ipLimit.allowed) {
			return fail(429, {
				error: m.auth_err_rate_limit({ seconds: ipLimit.retryAfterSeconds })
			});
		}

		const formData = await request.formData();
		const rawEmail = formData.get('email');
		const email = typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : '';

		if (!email || !email.includes('@')) {
			return fail(400, { error: m.auth_err_invalid_email() });
		}

		const emailLimit = consumeRateLimit(`forgot:email:${email}`, 3, 15 * 60 * 1000);
		if (emailLimit.allowed) {
			const [user] = await db
				.select({ id: appUser.id, name: appUser.name, email: appUser.email })
				.from(appUser)
				.where(eq(appUser.email, email))
				.limit(1);

			if (user) {
				const rawToken = await issueAuthToken(user.id, 'reset_password', 30 * 60 * 1000);
				const resetUrl = `${getTrustedOrigin(url)}/reset-password?token=${encodeURIComponent(rawToken)}`;
				await sendPasswordResetEmail(user.email, user.name, resetUrl);
			}
		}

		// Always return identical neutral response to prevent account enumeration
		return {
			submitted: true,
			message: m.auth_forgot_sent_neutral()
		};
	}
};
