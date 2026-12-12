import { json, error } from '@sveltejs/kit';
import type { NotificationFilter } from '$lib/domain/notifications';
import {
	clearAllNotifications,
	clearReadNotifications,
	getUnreadNotificationCount,
	listUserNotificationsPage
} from '$lib/server/notifications/repository';
import type { RequestHandler } from './$types';

const VALID_FILTERS = new Set<NotificationFilter>([
	'all',
	'unread',
	'booking',
	'chat',
	'reminder',
	'system'
]);

export const GET: RequestHandler = async ({ locals, url }) => {
	if (!locals.user) {
		throw error(401, 'Authentication required');
	}

	const rawFilter = (url.searchParams.get('filter') ?? 'all') as NotificationFilter;
	const filter: NotificationFilter = VALID_FILTERS.has(rawFilter) ? rawFilter : 'all';

	const rawLimit = url.searchParams.get('limit');
	const parsedLimit = rawLimit && rawLimit.trim() !== '' ? Number(rawLimit) : 30;
	const limit = Number.isFinite(parsedLimit) ? Math.trunc(parsedLimit) : 30;

	const rawOffset = url.searchParams.get('offset');
	const parsedOffset = rawOffset && rawOffset.trim() !== '' ? Number(rawOffset) : 0;
	const offset = Number.isFinite(parsedOffset) ? Math.max(0, Math.trunc(parsedOffset)) : 0;

	const [{ notifications, hasMore }, unreadCount] = await Promise.all([
		listUserNotificationsPage(locals.user.id, { limit, offset, filter }),
		getUnreadNotificationCount(locals.user.id)
	]);

	return json({ notifications, hasMore, unreadCount });
};

export const DELETE: RequestHandler = async ({ locals, url }) => {
	if (!locals.user) {
		throw error(401, 'Authentication required');
	}

	const scope = url.searchParams.get('scope');
	const { deletedCount, unreadCount } =
		scope === 'all'
			? await clearAllNotifications(locals.user.id)
			: await clearReadNotifications(locals.user.id);
	return json({ deletedCount, unreadCount });
};
