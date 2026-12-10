export type NotificationType =
	| 'booking_requested'
	| 'booking_accepted'
	| 'booking_rejected'
	| 'booking_cancelled'
	| 'chat_message'
	| 'system';

export type NotificationCategory = 'booking' | 'chat' | 'system';

export type NotificationFilter = 'all' | 'unread' | NotificationCategory;

export interface NotificationMetadata {
	actorName?: string;
	origin?: string;
	destination?: string;
	preview?: string;
}

export interface NotificationItem {
	id: string;
	userId: string;
	type: NotificationType;
	category: NotificationCategory;
	title: string;
	body: string;
	link: string | null;
	rideId: string | null;
	actorName: string | null;
	metadata: NotificationMetadata | null;
	readAt: string | null;
	createdAt: string;
}

export interface NotificationPreferences {
	bookingRequests: boolean;
	bookingUpdates: boolean;
	chatMessages: boolean;
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
	bookingRequests: true,
	bookingUpdates: true,
	chatMessages: true
};

export function getCategoryForType(type: NotificationType): NotificationCategory {
	switch (type) {
		case 'booking_requested':
		case 'booking_accepted':
		case 'booking_rejected':
		case 'booking_cancelled':
			return 'booking';
		case 'chat_message':
			return 'chat';
		case 'system':
			return 'system';
	}
}

export function shouldDeliverNotification(
	type: NotificationType,
	prefs: NotificationPreferences
): boolean {
	switch (type) {
		case 'booking_requested':
		case 'booking_cancelled':
			return prefs.bookingRequests;
		case 'booking_accepted':
		case 'booking_rejected':
			return prefs.bookingUpdates;
		case 'chat_message':
			return prefs.chatMessages;
		case 'system':
			return true;
	}
}

export function truncatePreview(text: string, maxLength = 90): string {
	const clean = text.trim().replace(/\s+/g, ' ');
	if (clean.length <= maxLength) return clean;
	return `${clean.slice(0, Math.max(1, maxLength - 1)).trimEnd()}…`;
}

export function parseNotificationMetadata(raw: string | null | undefined): NotificationMetadata | null {
	if (!raw) return null;
	try {
		const parsed = JSON.parse(raw);
		if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
			return parsed as NotificationMetadata;
		}
		return null;
	} catch {
		return null;
	}
}

export function filterNotifications(
	items: NotificationItem[],
	filter: NotificationFilter
): NotificationItem[] {
	switch (filter) {
		case 'all':
			return items;
		case 'unread':
			return items.filter((item) => item.readAt === null);
		case 'booking':
		case 'chat':
		case 'system':
			return items.filter((item) => item.category === filter);
	}
}
