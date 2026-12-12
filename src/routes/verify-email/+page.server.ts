import { fail } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { consumeAuthToken, getTrustedOrigin, issueAuthToken } from '$lib/server/auth';
import { db } from '$lib/server/db';
import { appUser } from '$lib/server/db/schema.carpool';
import { sendVerificationEmail } from '$lib/server/mailer';
import { consumeRateLimit } from '$lib/server/rateLimit';
import * as m from '$lib/paraglide/messages';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url, locals, setHeaders }) => {
	setHeaders({ 'Referrer-Policy': 'no-referrer' });

	const token = url.searchParams.get('token');
	if (!token) {
		return {
			status: locals.user?.emailVerifiedAt ? ('already_verified' as const) : ('pending' as const),
			user: locals.user ?? null
		};
	}

	const consumed = await consumeAuthToken(token, 'verify_email');
	if (!consumed) {
		return {
			status: 'invalid' as const,
			user: locals.user ?? null
		};
	}

	const verifiedAt = new Date();
	await db
		.update(appUser)
		.set({ emailVerifiedAt: verifiedAt })
		.where(eq(appUser.id, consumed.userId));

	if (locals.user && locals.user.id === consumed.userId) {
		locals.user.emailVerifiedAt = verifiedAt.toISOString();
	}

	return {
		status: 'verified' as const,
		user: locals.user ?? null
	};
};

export const actions: Actions = {
	resend: async ({ locals, url, getClientAddress }) => {
		if (!locals.user) {
			return fail(401, { error: m.auth_err_auth_required() });
		}
		if (locals.user.emailVerifiedAt) {
			return { sent: true, message: m.verify_already_verified() };
		}

		const rl = consumeRateLimit(`verify:resend:${locals.user.id}:${getClientAddress()}`, 3, 15 * 60 * 1000);
		if (!rl.allowed) {
			return fail(429, {
				error: m.auth_err_rate_limit({ seconds: rl.retryAfterSeconds })
			});
		}

		const rawToken = await issueAuthToken(locals.user.id, 'verify_email', 30 * 60 * 1000);
		const verifyUrl = `${getTrustedOrigin(url)}/verify-email?token=${encodeURIComponent(rawToken)}`;
		await sendVerificationEmail(locals.user.email, locals.user.name, verifyUrl);

		return {
			sent: true,
			message: m.verify_resent_ok({ email: locals.user.email })
		};
	}
};
