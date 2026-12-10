import { redirect } from '@sveltejs/kit';
import {
	getUnreadNotificationCount,
	listUserNotifications
} from '$lib/server/notifications/repository';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) {
		throw redirect(303, '/login?redirectTo=/notifications');
	}

	const [notifications, unreadCount] = await Promise.all([
		listUserNotifications(locals.user.id, { limit: 60 }),
		getUnreadNotificationCount(locals.user.id)
	]);

	return {
		notifications,
		unreadCount
	};
};
