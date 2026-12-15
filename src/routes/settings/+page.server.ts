import { fail, redirect } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { DomainError } from '$lib/domain/types';
import { normalizeAndValidatePhone } from '$lib/domain/review';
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
			phone: appUser.phone,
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
				values: { name: '', faculty: '', phone: '' }
			});
		}

		const formData = await request.formData();
		const rawName = formData.get('name');
		const rawFaculty = formData.get('faculty');
		const rawPhone = formData.get('phone');

		const name = typeof rawName === 'string' ? rawName.trim() : '';
		const faculty = typeof rawFaculty === 'string' ? rawFaculty.trim().slice(0, 120) : '';
		const rawPhoneStr = typeof rawPhone === 'string' ? rawPhone.trim() : '';

		if (name.length < 2 || name.length > 80) {
			return fail(400, {
				error: m.auth_err_invalid_name(),
				values: { name, faculty, phone: rawPhoneStr }
			});
		}

		let phone = '';
		try {
			phone = normalizeAndValidatePhone(rawPhoneStr);
		} catch (err) {
			if (err instanceof DomainError && err.code === 'INVALID_PHONE') {
				return fail(400, {
					error: m.settings_err_invalid_phone(),
					values: { name, faculty, phone: rawPhoneStr }
				});
			}
			throw err;
		}

		await db.transaction(async (tx) => {
			await tx
				.update(appUser)
				.set({ name, faculty, phone })
				.where(eq(appUser.id, locals.user!.id));

			await tx
				.update(ride)
				.set({ driverFaculty: faculty })
				.where(and(eq(ride.driverId, locals.user!.id), eq(ride.status, 'open')));
		});

		return { saved: true };
	}
};
