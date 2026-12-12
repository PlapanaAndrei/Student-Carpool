import { fail, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { validateRegistrationInput } from '$lib/domain/auth';
import { DomainError } from '$lib/domain/types';
import { localizeAuthDomainError } from '$lib/i18n/authErrors';
import * as m from '$lib/paraglide/messages';
import { resolveUniversityByEmail } from '$lib/domain/university';
import {
	createSession,
	getTrustedOrigin,
	hashPassword,
	issueAuthToken
} from '$lib/server/auth';
import { db } from '$lib/server/db';
import { appUser } from '$lib/server/db/schema.carpool';
import { sendVerificationEmail } from '$lib/server/mailer';
import { consumeRateLimit } from '$lib/server/rateLimit';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	if (locals.user) {
		throw redirect(303, '/');
	}
	return {};
};

export const actions: Actions = {
	default: async ({ request, cookies, url, getClientAddress }) => {
		const ip = getClientAddress();
		const rl = consumeRateLimit(`register:ip:${ip}`, 10, 15 * 60 * 1000);
		if (!rl.allowed) {
			return fail(429, {
				error: m.auth_err_rate_limit({ seconds: rl.retryAfterSeconds }),
				code: 'RATE_LIMITED',
				values: { name: '', email: '', faculty: '' }
			});
		}

		const formData = await request.formData();
		const name = formData.get('name');
		const email = formData.get('email');
		const faculty = formData.get('faculty');
		const password = formData.get('password');
		const confirmPassword = formData.get('confirmPassword');

		const values = {
			name: typeof name === 'string' ? name : '',
			email: typeof email === 'string' ? email : '',
			faculty: typeof faculty === 'string' ? faculty : ''
		};

		let validated;
		try {
			validated = validateRegistrationInput({
				name,
				email,
				password,
				confirmPassword,
				faculty
			});
		} catch (e) {
			if (e instanceof DomainError) {
				return fail(400, { error: localizeAuthDomainError(e.code, e.message), code: e.code, values });
			}
			throw e;
		}

		const [existing] = await db
			.select({ id: appUser.id })
			.from(appUser)
			.where(eq(appUser.email, validated.email))
			.limit(1);

		if (existing) {
			return fail(409, {
				error: m.auth_err_email_exists(),
				code: 'EMAIL_EXISTS',
				values
			});
		}

		const passwordHash = await hashPassword(validated.password);
		const uni = resolveUniversityByEmail(validated.email);
		const domain = validated.email.split('@')[1] ?? 'universitate';

		let created: { id: string };
		try {
			const [row] = await db
				.insert(appUser)
				.values({
					name: validated.name,
					email: validated.email,
					passwordHash,
					faculty: validated.faculty,
					universityShortName: uni?.shortName ?? domain,
					universityName: uni?.name ?? domain
				})
				.returning({ id: appUser.id });
			created = row;
		} catch (e) {
			const pgCode = (e as { code?: string; cause?: { code?: string } })?.code ??
				(e as { cause?: { code?: string } })?.cause?.code;
			if (pgCode === '23505') {
				return fail(409, {
					error: m.auth_err_email_exists(),
					code: 'EMAIL_EXISTS',
					values
				});
			}
			throw e;
		}

		await createSession(created.id, cookies, {
			userAgent: request.headers.get('user-agent') ?? '',
			ipAddress: ip
		});

		const verifyToken = await issueAuthToken(created.id, 'verify_email', 30 * 60 * 1000);
		const verifyUrl = `${getTrustedOrigin(url)}/verify-email?token=${encodeURIComponent(verifyToken)}`;
		await sendVerificationEmail(validated.email, validated.name, verifyUrl);

		throw redirect(303, '/verify-email');
	}
};
