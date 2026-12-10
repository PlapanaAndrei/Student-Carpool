import { fail, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { sanitizeRedirectPath, validateLoginInput } from '$lib/domain/auth';
import { DomainError } from '$lib/domain/types';
import { createSession, issueAuthToken, verifyPassword } from '$lib/server/auth';
import { db } from '$lib/server/db';
import { appUser } from '$lib/server/db/schema.carpool';
import { sendMagicLinkEmail } from '$lib/server/mailer';
import {
	checkRateLimit,
	consumeRateLimit,
	recordRateLimitHit,
	resetRateLimit
} from '$lib/server/rateLimit';
import type { Actions, PageServerLoad } from './$types';

const LOGIN_WINDOW_MS = 15 * 60 * 1000; // 15 minutes

export const load: PageServerLoad = async ({ locals, url }) => {
	if (locals.user) {
		throw redirect(303, sanitizeRedirectPath(url.searchParams.get('redirectTo')));
	}

	const resetSuccess = url.searchParams.get('reset') === 'success';
	const errorParam = url.searchParams.get('error');
	const bannerError =
		errorParam === 'expired_magic_link'
			? 'Link-ul de conectare rapidă a expirat sau a fost deja folosit.'
			: errorParam === 'invalid_magic_link'
				? 'Link-ul de conectare rapidă este invalid.'
				: null;

	return {
		redirectTo: sanitizeRedirectPath(url.searchParams.get('redirectTo')),
		resetSuccess,
		bannerError
	};
};

export const actions: Actions = {
	password: async ({ request, cookies, url, getClientAddress }) => {
		const ip = getClientAddress();
		const ipCheck = checkRateLimit(`login:ip:${ip}`, 15, LOGIN_WINDOW_MS);
		if (!ipCheck.allowed) {
			return fail(429, {
				error: `Prea multe încercări de autentificare. Încearcă din nou în ${ipCheck.retryAfterSeconds}s.`,
				values: { email: '' }
			});
		}

		const formData = await request.formData();
		const email = formData.get('email');
		const password = formData.get('password');

		const values = {
			email: typeof email === 'string' ? email : ''
		};

		let validated;
		try {
			validated = validateLoginInput({ email, password });
		} catch (e) {
			if (e instanceof DomainError) {
				return fail(400, { error: e.message, values });
			}
			throw e;
		}

		const accountKey = `login:email:${validated.email}`;
		const accountCheck = checkRateLimit(accountKey, 5, LOGIN_WINDOW_MS);
		if (!accountCheck.allowed) {
			return fail(429, {
				error: `Cont temporar blocat după prea multe încercări eșuate. Încearcă din nou în ${accountCheck.retryAfterSeconds}s.`,
				values
			});
		}

		const [user] = await db
			.select()
			.from(appUser)
			.where(eq(appUser.email, validated.email))
			.limit(1);

		// Always run scrypt verify even when user is missing (prevents timing-based enumeration)
		const valid = await verifyPassword(validated.password, user?.passwordHash ?? null);

		if (!user || !valid) {
			recordRateLimitHit(`login:ip:${ip}`, LOGIN_WINDOW_MS);
			recordRateLimitHit(accountKey, LOGIN_WINDOW_MS);
			return fail(401, {
				error: 'Adresă de e-mail sau parolă incorectă.',
				values
			});
		}

		resetRateLimit(accountKey);

		await createSession(user.id, cookies, {
			userAgent: request.headers.get('user-agent') ?? '',
			ipAddress: ip
		});

		const target = sanitizeRedirectPath(
			(formData.get('redirectTo') as string | null) ?? url.searchParams.get('redirectTo')
		);
		throw redirect(303, target);
	},

	magicLink: async ({ request, url, getClientAddress }) => {
		const ip = getClientAddress();
		const ipLimit = consumeRateLimit(`magic:ip:${ip}`, 10, LOGIN_WINDOW_MS);
		if (!ipLimit.allowed) {
			return fail(429, {
				error: `Prea multe solicitări de link magic. Încearcă din nou în ${ipLimit.retryAfterSeconds}s.`,
				values: { email: '' }
			});
		}

		const formData = await request.formData();
		const rawEmail = formData.get('email');
		const email = typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : '';

		if (!email || !email.includes('@')) {
			return fail(400, { error: 'Introdu o adresă de e-mail validă.', values: { email } });
		}

		const emailLimit = consumeRateLimit(`magic:email:${email}`, 3, LOGIN_WINDOW_MS);
		if (emailLimit.allowed) {
			const [user] = await db
				.select({ id: appUser.id, name: appUser.name, email: appUser.email })
				.from(appUser)
				.where(eq(appUser.email, email))
				.limit(1);

			if (user) {
				const rawToken = await issueAuthToken(user.id, 'magic_link', 15 * 60 * 1000);
				const magicUrl = `${url.origin}/auth/magic?token=${encodeURIComponent(rawToken)}`;
				await sendMagicLinkEmail(user.email, user.name, magicUrl);
			}
		}

		return {
			magicSent: true,
			message:
				'Dacă există un cont asociat acestei adrese, am trimis un link de conectare rapidă (valabil 15 minute).'
		};
	}
};
