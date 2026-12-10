import { json, error } from '@sveltejs/kit';
import type { NotificationFilter } from '$lib/domain/notifications';
import {
	clearReadNotifications,
	getUnreadNotificationCount,
	listUserNotifications
} from '$lib/server/notifications/repository';
import type { RequestHandler } from './$types';

const VALID_FILTERS = new Set<NotificationFilter>(['all', 'unread', 'booking', 'chat', 'system']);

export const GET: RequestHandler = async ({ locals, url }) => {
	if (!locals.user) {
		throw error(401, 'Authentication required');
	}

	const rawFilter = (url.searchParams.get('filter') ?? 'all') as NotificationFilter;
	const filter: NotificationFilter = VALID_FILTERS.has(rawFilter) ? rawFilter : 'all';
	const limitParam = Number(url.searchParams.get('limit') ?? '30');
	const limit = Number.isFinite(limitParam) ? limitParam : 30;

	const [notifications, unreadCount] = await Promise.all([
		listUserNotifications(locals.user.id, { limit, filter }),
		getUnreadNotificationCount(locals.user.id)
	]);

	return json({ notifications, unreadCount });
};

export const DELETE: RequestHandler = async ({ locals }) => {
	if (!locals.user) {
		throw error(401, 'Authentication required');
	}

	const { deletedCount } = await clearReadNotifications(locals.user.id);
	const unreadCount = await getUnreadNotificationCount(locals.user.id);
	return json({ deletedCount, unreadCount });
};
