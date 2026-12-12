import { fail, redirect } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { appUser, ride } from '$lib/server/db/schema.carpool';
import { getNotificationPreferences } from '$lib/server/notifications/repository';
import * as m from '$lib/paraglide/messages';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) {
		throw redirect(303, '/login?redirectTo=/settings');
	}

	const [row] = await db
		.select({
			id: appUser.id,
			name: appUser.name,
			email: appUser.email,
			faculty: appUser.faculty,
			universityName: appUser.universityName,
			universityShortName: appUser.universityShortName
		})
		.from(appUser)
		.where(eq(appUser.id, locals.user.id))
		.limit(1);

	if (!row) {
		throw redirect(303, '/login');
	}

	const notificationPreferences = await getNotificationPreferences(locals.user.id);

	return { profile: row, notificationPreferences };
};

export const actions: Actions = {
	saveProfile: async ({ locals, request }) => {
		if (!locals.user) {
			return fail(401, {
				error: m.auth_err_auth_required(),
				values: { name: '', faculty: '' }
			});
		}

		const formData = await request.formData();
		const rawName = formData.get('name');
		const rawFaculty = formData.get('faculty');

		const name = typeof rawName === 'string' ? rawName.trim() : '';
		const faculty = typeof rawFaculty === 'string' ? rawFaculty.trim().slice(0, 120) : '';

		if (name.length < 2 || name.length > 80) {
			return fail(400, {
				error: m.auth_err_invalid_name(),
				values: { name, faculty }
			});
		}

		await db.transaction(async (tx) => {
			await tx
				.update(appUser)
				.set({ name, faculty })
				.where(eq(appUser.id, locals.user!.id));

			await tx
				.update(ride)
				.set({ driverFaculty: faculty })
				.where(and(eq(ride.driverId, locals.user!.id), eq(ride.status, 'open')));
		});

		return { saved: true };
	}
};
