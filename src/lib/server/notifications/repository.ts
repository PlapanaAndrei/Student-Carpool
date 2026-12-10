import { and, count, desc, eq, isNotNull, isNull } from 'drizzle-orm';
import { db } from '$lib/server/db';
import {
	notification,
	notificationPreference,
	type NotificationRecord
} from '$lib/server/db/schema.carpool';
import {
	DEFAULT_NOTIFICATION_PREFERENCES,
	getCategoryForType,
	parseNotificationMetadata,
	shouldDeliverNotification,
	type NotificationCategory,
	type NotificationFilter,
	type NotificationItem,
	type NotificationMetadata,
	type NotificationPreferences,
	type NotificationType
} from '$lib/domain/notifications';
import { notificationBroker } from './broker';

function toNotificationItem(row: NotificationRecord): NotificationItem {
	return {
		id: row.id,
		userId: row.userId,
		type: row.type,
		category: row.category,
		title: row.title,
		body: row.body,
		link: row.link ?? null,
		rideId: row.rideId ?? null,
		actorName: row.actorName ?? null,
		metadata: parseNotificationMetadata(row.metadata),
		readAt: row.readAt ? row.readAt.toISOString() : null,
		createdAt: row.createdAt.toISOString()
	};
}

export async function getNotificationPreferences(userId: string): Promise<NotificationPreferences> {
	const [row] = await db
		.select()
		.from(notificationPreference)
		.where(eq(notificationPreference.userId, userId))
		.limit(1);

	if (!row) return { ...DEFAULT_NOTIFICATION_PREFERENCES };

	return {
		bookingRequests: row.bookingRequests,
		bookingUpdates: row.bookingUpdates,
		chatMessages: row.chatMessages
	};
}

export async function updateNotificationPreferences(
	userId: string,
	patch: Partial<NotificationPreferences>
): Promise<NotificationPreferences> {
	const current = await getNotificationPreferences(userId);
	const next: NotificationPreferences = {
		bookingRequests: patch.bookingRequests ?? current.bookingRequests,
		bookingUpdates: patch.bookingUpdates ?? current.bookingUpdates,
		chatMessages: patch.chatMessages ?? current.chatMessages
	};

	await db
		.insert(notificationPreference)
		.values({
			userId,
			bookingRequests: next.bookingRequests,
			bookingUpdates: next.bookingUpdates,
			chatMessages: next.chatMessages,
			updatedAt: new Date()
		})
		.onConflictDoUpdate({
			target: notificationPreference.userId,
			set: {
				bookingRequests: next.bookingRequests,
				bookingUpdates: next.bookingUpdates,
				chatMessages: next.chatMessages,
				updatedAt: new Date()
			}
		});

	return next;
}

export async function getUnreadNotificationCount(userId: string): Promise<number> {
	const [row] = await db
		.select({ total: count() })
		.from(notification)
		.where(and(eq(notification.userId, userId), isNull(notification.readAt)));
	return Number(row?.total ?? 0);
}

export async function listUserNotifications(
	userId: string,
	options: { limit?: number; filter?: NotificationFilter } = {}
): Promise<NotificationItem[]> {
	const limit = Math.min(Math.max(options.limit ?? 30, 1), 100);
	const filter = options.filter ?? 'all';

	const conditions = [eq(notification.userId, userId)];
	if (filter === 'unread') {
		conditions.push(isNull(notification.readAt));
	} else if (filter === 'booking' || filter === 'chat' || filter === 'system') {
		conditions.push(eq(notification.category, filter as NotificationCategory));
	}

	const rows = await db
		.select()
		.from(notification)
		.where(and(...conditions))
		.orderBy(desc(notification.createdAt))
		.limit(limit);

	return rows.map(toNotificationItem);
}

export interface CreateNotificationInput {
	userId: string;
	type: NotificationType;
	title: string;
	body: string;
	link?: string | null;
	rideId?: string | null;
	actorName?: string | null;
	metadata?: NotificationMetadata | null;
}

export async function createNotification(
	input: CreateNotificationInput
): Promise<NotificationItem | null> {
	const prefs = await getNotificationPreferences(input.userId);
	if (!shouldDeliverNotification(input.type, prefs)) {
		return null;
	}

	const [created] = await db
		.insert(notification)
		.values({
			userId: input.userId,
			type: input.type,
			category: getCategoryForType(input.type),
			title: input.title,
			body: input.body,
			link: input.link ?? null,
			rideId: input.rideId ?? null,
			actorName: input.actorName ?? null,
			metadata: input.metadata ? JSON.stringify(input.metadata) : null
		})
		.returning();

	if (!created) return null;

	const item = toNotificationItem(created);
	const unreadCount = await getUnreadNotificationCount(input.userId);
	notificationBroker.publishCreated(input.userId, item, unreadCount);
	return item;
}

export async function markNotificationRead(
	userId: string,
	notificationId: string
): Promise<{ updated: boolean; unreadCount: number }> {
	const updated = await db
		.update(notification)
		.set({ readAt: new Date() })
		.where(
			and(
				eq(notification.id, notificationId),
				eq(notification.userId, userId),
				isNull(notification.readAt)
			)
		)
		.returning({ id: notification.id });

	const unreadCount = await getUnreadNotificationCount(userId);
	if (updated.length > 0) {
		notificationBroker.publishCount(userId, unreadCount);
	}
	return { updated: updated.length > 0, unreadCount };
}

export async function markAllNotificationsRead(userId: string): Promise<{ unreadCount: number }> {
	await db
		.update(notification)
		.set({ readAt: new Date() })
		.where(and(eq(notification.userId, userId), isNull(notification.readAt)));

	notificationBroker.publishCount(userId, 0);
	return { unreadCount: 0 };
}

export async function deleteNotification(
	userId: string,
	notificationId: string
): Promise<{ deleted: boolean; unreadCount: number }> {
	const deleted = await db
		.delete(notification)
		.where(and(eq(notification.id, notificationId), eq(notification.userId, userId)))
		.returning({ id: notification.id });

	const unreadCount = await getUnreadNotificationCount(userId);
	if (deleted.length > 0) {
		notificationBroker.publishCount(userId, unreadCount);
	}
	return { deleted: deleted.length > 0, unreadCount };
}

export async function clearReadNotifications(userId: string): Promise<{ deletedCount: number }> {
	const deleted = await db
		.delete(notification)
		.where(and(eq(notification.userId, userId), isNotNull(notification.readAt)))
		.returning({ id: notification.id });

	return { deletedCount: deleted.length };
}
