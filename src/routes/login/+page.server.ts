import { fail, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { sanitizeRedirectPath, validateLoginInput } from '$lib/domain/auth';
import { DomainError } from '$lib/domain/types';
import { createSession, verifyPassword } from '$lib/server/auth';
import { db } from '$lib/server/db';
import { appUser } from '$lib/server/db/schema.carpool';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	if (locals.user) {
		throw redirect(303, sanitizeRedirectPath(url.searchParams.get('redirectTo')));
	}
	return {
		redirectTo: sanitizeRedirectPath(url.searchParams.get('redirectTo'))
	};
};

export const actions: Actions = {
	default: async ({ request, cookies, url }) => {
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

		const [user] = await db
			.select()
			.from(appUser)
			.where(eq(appUser.email, validated.email))
			.limit(1);

		const valid = user ? await verifyPassword(validated.password, user.passwordHash) : false;

		if (!user || !valid) {
			return fail(401, {
				error: 'Adresă de e-mail sau parolă incorectă.',
				values
			});
		}

		await createSession(user.id, cookies);

		const target = sanitizeRedirectPath(
			(formData.get('redirectTo') as string | null) ?? url.searchParams.get('redirectTo')
		);
		throw redirect(303, target);
	}
};
