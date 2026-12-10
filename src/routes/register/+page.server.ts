import { fail, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { validateRegistrationInput } from '$lib/domain/auth';
import { DomainError } from '$lib/domain/types';
import { resolveUniversityByEmail } from '$lib/domain/university';
import { createSession, hashPassword } from '$lib/server/auth';
import { db } from '$lib/server/db';
import { appUser } from '$lib/server/db/schema.carpool';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	if (locals.user) {
		throw redirect(303, '/');
	}
	return {};
};

export const actions: Actions = {
	default: async ({ request, cookies }) => {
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
				return fail(400, { error: e.message, code: e.code, values });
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
				error: 'Există deja un cont înregistrat cu această adresă de e-mail.',
				code: 'EMAIL_EXISTS',
				values
			});
		}

		const passwordHash = await hashPassword(validated.password);
		const uni = resolveUniversityByEmail(validated.email);
		const domain = validated.email.split('@')[1] ?? 'universitate';

		const [created] = await db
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

		await createSession(created.id, cookies);

		throw redirect(303, '/');
	}
};
