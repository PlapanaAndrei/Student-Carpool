import { fail } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { consumeAuthToken, issueAuthToken } from '$lib/server/auth';
import { db } from '$lib/server/db';
import { appUser } from '$lib/server/db/schema.carpool';
import { sendVerificationEmail } from '$lib/server/mailer';
import { consumeRateLimit } from '$lib/server/rateLimit';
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

	await db
		.update(appUser)
		.set({ emailVerifiedAt: new Date() })
		.where(eq(appUser.id, consumed.userId));

	return {
		status: 'verified' as const,
		user: locals.user ?? null
	};
};

export const actions: Actions = {
	resend: async ({ locals, url, getClientAddress }) => {
		if (!locals.user) {
			return fail(401, { error: 'Trebuie să fii autentificat.' });
		}
		if (locals.user.emailVerifiedAt) {
			return { sent: true, message: 'Adresa ta este deja verificată.' };
		}

		const rl = consumeRateLimit(`verify:resend:${locals.user.id}:${getClientAddress()}`, 3, 15 * 60 * 1000);
		if (!rl.allowed) {
			return fail(429, {
				error: `Ai solicitat prea multe retrimiteri. Încearcă din nou în ${rl.retryAfterSeconds}s.`
			});
		}

		const rawToken = await issueAuthToken(locals.user.id, 'verify_email', 30 * 60 * 1000);
		const verifyUrl = `${url.origin}/verify-email?token=${encodeURIComponent(rawToken)}`;
		await sendVerificationEmail(locals.user.email, locals.user.name, verifyUrl);

		return {
			sent: true,
			message: `Am trimis un nou link de verificare către ${locals.user.email}.`
		};
	}
};
