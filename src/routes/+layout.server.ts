import { getUserConversations } from '$lib/server/chat/conversations';
import {
	getNotificationPreferences,
	getUnreadNotificationCount,
	listUserNotifications
} from '$lib/server/notifications/repository';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals }) => {
	if (!locals.user) {
		return {
			currentUser: null,
			initialUnreadCount: 0,
			initialNotifications: [],
			initialNotificationUnreadCount: 0,
			initialPushEnabled: false
		};
	}

	const [{ totalUnread }, initialNotifications, initialNotificationUnreadCount, notifPrefs] =
		await Promise.all([
			getUserConversations(locals.user.id),
			listUserNotifications(locals.user.id, { limit: 10 }),
			getUnreadNotificationCount(locals.user.id),
			getNotificationPreferences(locals.user.id)
		]);

	return {
		currentUser: locals.user,
		initialUnreadCount: totalUnread,
		initialNotifications,
		initialNotificationUnreadCount,
		initialPushEnabled: notifPrefs.pushEnabled
	};
};
