import { and, count, desc, eq, isNotNull, isNull } from 'drizzle-orm';
import { db } from '$lib/server/db';
import {
	appUser,
	notification,
	notificationPreference,
	type NotificationRecord
} from '$lib/server/db/schema.carpool';
import {
	DEFAULT_NOTIFICATION_PREFERENCES,
	getCategoryForType,
	isValidClockTime,
	parseNotificationMetadata,
	shouldDeliverNotification,
	shouldPushRealTimeAlert,
	shouldSendEmailAlert,
	type NotificationCategory,
	type NotificationFilter,
	type NotificationItem,
	type NotificationMetadata,
	type NotificationPreferences,
	type NotificationType
} from '$lib/domain/notifications';
import { sendNotificationAlertEmail } from '$lib/server/mailer';
import { realtimeHub } from '$lib/server/realtime/hub';
import { sendWebPushToUser } from './push';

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
		chatMessages: row.chatMessages,
		rideReminders: row.rideReminders,
		emailAlerts: row.emailAlerts,
		pushEnabled: row.pushEnabled,
		quietHoursEnabled: row.quietHoursEnabled,
		quietHoursStart: row.quietHoursStart,
		quietHoursEnd: row.quietHoursEnd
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
		chatMessages: patch.chatMessages ?? current.chatMessages,
		rideReminders: patch.rideReminders ?? current.rideReminders,
		emailAlerts: patch.emailAlerts ?? current.emailAlerts,
		pushEnabled: patch.pushEnabled ?? current.pushEnabled,
		quietHoursEnabled: patch.quietHoursEnabled ?? current.quietHoursEnabled,
		quietHoursStart:
			patch.quietHoursStart && isValidClockTime(patch.quietHoursStart)
				? patch.quietHoursStart
				: current.quietHoursStart,
		quietHoursEnd:
			patch.quietHoursEnd && isValidClockTime(patch.quietHoursEnd)
				? patch.quietHoursEnd
				: current.quietHoursEnd
	};

	await db
		.insert(notificationPreference)
		.values({
			userId,
			bookingRequests: next.bookingRequests,
			bookingUpdates: next.bookingUpdates,
			chatMessages: next.chatMessages,
			rideReminders: next.rideReminders,
			emailAlerts: next.emailAlerts,
			pushEnabled: next.pushEnabled,
			quietHoursEnabled: next.quietHoursEnabled,
			quietHoursStart: next.quietHoursStart,
			quietHoursEnd: next.quietHoursEnd,
			updatedAt: new Date()
		})
		.onConflictDoUpdate({
			target: notificationPreference.userId,
			set: {
				bookingRequests: next.bookingRequests,
				bookingUpdates: next.bookingUpdates,
				chatMessages: next.chatMessages,
				rideReminders: next.rideReminders,
				emailAlerts: next.emailAlerts,
				pushEnabled: next.pushEnabled,
				quietHoursEnabled: next.quietHoursEnabled,
				quietHoursStart: next.quietHoursStart,
				quietHoursEnd: next.quietHoursEnd,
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
	dedupeKey?: string | null;
}

export async function createNotification(
	input: CreateNotificationInput
): Promise<NotificationItem | null> {
	const prefs = await getNotificationPreferences(input.userId);
	if (!shouldDeliverNotification(input.type, prefs)) {
		return null;
	}

	// Idempotent deduplication (used for departure reminders)
	if (input.dedupeKey) {
		const [existing] = await db
			.select({ id: notification.id })
			.from(notification)
			.where(
				and(eq(notification.userId, input.userId), eq(notification.dedupeKey, input.dedupeKey))
			)
			.limit(1);
		if (existing) return null;
	}

	let record: NotificationRecord | undefined;

	// Smart batching for unread chat messages on the same ride
	if (input.type === 'chat_message' && input.rideId) {
		const [existingUnreadChat] = await db
			.select()
			.from(notification)
			.where(
				and(
					eq(notification.userId, input.userId),
					eq(notification.rideId, input.rideId),
					eq(notification.type, 'chat_message'),
					isNull(notification.readAt)
				)
			)
			.orderBy(desc(notification.createdAt))
			.limit(1);

		if (existingUnreadChat) {
			const prevMeta = parseNotificationMetadata(existingUnreadChat.metadata) ?? {};
			const nextCount = (prevMeta.messageCount ?? 1) + 1;
			const mergedMeta: NotificationMetadata = {
				...prevMeta,
				...(input.metadata ?? {}),
				messageCount: nextCount
			};

			const [updated] = await db
				.update(notification)
				.set({
					title: `${nextCount} new messages in ride chat`,
					body: input.body,
					actorName: input.actorName ?? existingUnreadChat.actorName,
					metadata: JSON.stringify(mergedMeta),
					createdAt: new Date()
				})
				.where(eq(notification.id, existingUnreadChat.id))
				.returning();

			record = updated;
		}
	}

	if (!record) {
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
				metadata: input.metadata ? JSON.stringify(input.metadata) : null,
				dedupeKey: input.dedupeKey ?? null
			})
			.returning();
		record = created;
	}

	if (!record) return null;

	const item = toNotificationItem(record);
	const unreadCount = await getUnreadNotificationCount(input.userId);
	const activeAlert = shouldPushRealTimeAlert(input.type, prefs);

	// Always push live event to keep badge/list synced; silent=true during quiet hours
	realtimeHub.publishNotificationCreated(input.userId, item, unreadCount, !activeAlert);

	// Web Push channel (non-blocking)
	if (prefs.pushEnabled && activeAlert) {
		void sendWebPushToUser(input.userId, {
			id: item.id,
			title: item.title,
			body: item.body,
			url: item.link || '/notifications',
			tag: item.rideId ? `${item.type}-${item.rideId}` : item.id,
			bookingId: item.metadata?.bookingId
		}).catch(() => {});
	}

	// Email channel for critical booking/reminder alerts (non-blocking)
	if (shouldSendEmailAlert(input.type, prefs)) {
		void (async () => {
			try {
				const [recipient] = await db
					.select({ email: appUser.email, name: appUser.name })
					.from(appUser)
					.where(eq(appUser.id, input.userId))
					.limit(1);
				if (recipient) {
					await sendNotificationAlertEmail({
						to: recipient.email,
						name: recipient.name,
						title: item.title,
						body: item.body,
						actionUrl: item.link || '/notifications'
					});
				}
			} catch (err) {
				console.error('[notifications] email dispatch failed:', err);
			}
		})();
	}

	return item;
}

export async function markBookingNotificationActioned(
	userId: string,
	bookingId: string,
	actionStatus: 'accepted' | 'rejected'
): Promise<void> {
	const candidates = await db
		.select()
		.from(notification)
		.where(
			and(eq(notification.userId, userId), eq(notification.type, 'booking_requested'))
		)
		.orderBy(desc(notification.createdAt))
		.limit(20);

	const match = candidates.find((row) => {
		const meta = parseNotificationMetadata(row.metadata);
		return meta?.bookingId === bookingId;
	});

	if (!match) return;

	const nextMeta: NotificationMetadata = {
		...(parseNotificationMetadata(match.metadata) ?? {}),
		actionStatus
	};

	await db
		.update(notification)
		.set({
			readAt: match.readAt ?? new Date(),
			metadata: JSON.stringify(nextMeta)
		})
		.where(eq(notification.id, match.id));

	const unreadCount = await getUnreadNotificationCount(userId);
	realtimeHub.publishNotificationCount(userId, unreadCount);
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
		realtimeHub.publishNotificationCount(userId, unreadCount);
	}
	return { updated: updated.length > 0, unreadCount };
}

export async function markChatNotificationsReadForRide(
	userId: string,
	rideId: string
): Promise<void> {
	const updated = await db
		.update(notification)
		.set({ readAt: new Date() })
		.where(
			and(
				eq(notification.userId, userId),
				eq(notification.rideId, rideId),
				eq(notification.type, 'chat_message'),
				isNull(notification.readAt)
			)
		)
		.returning({ id: notification.id });

	if (updated.length > 0) {
		const unreadCount = await getUnreadNotificationCount(userId);
		realtimeHub.publishNotificationCount(userId, unreadCount);
	}
}

export async function markAllNotificationsRead(userId: string): Promise<{ unreadCount: number }> {
	await db
		.update(notification)
		.set({ readAt: new Date() })
		.where(and(eq(notification.userId, userId), isNull(notification.readAt)));

	realtimeHub.publishNotificationCount(userId, 0);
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
		realtimeHub.publishNotificationCount(userId, unreadCount);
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
