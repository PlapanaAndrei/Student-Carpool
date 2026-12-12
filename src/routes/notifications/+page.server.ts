import { redirect } from '@sveltejs/kit';
import {
	getUnreadNotificationCount,
	listUserNotificationsPage
} from '$lib/server/notifications/repository';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) {
		throw redirect(303, '/login?redirectTo=/notifications');
	}

	const [{ notifications, hasMore }, unreadCount] = await Promise.all([
		listUserNotificationsPage(locals.user.id, { limit: 30, offset: 0 }),
		getUnreadNotificationCount(locals.user.id)
	]);

	return {
		notifications,
		hasMore,
		unreadCount
	};
};
