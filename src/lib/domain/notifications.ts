export type NotificationType =
	| 'booking_requested'
	| 'booking_accepted'
	| 'booking_rejected'
	| 'booking_cancelled'
	| 'chat_message'
	| 'ride_reminder'
	| 'system';

export type NotificationCategory = 'booking' | 'chat' | 'system';

export type NotificationFilter = 'all' | 'unread' | NotificationCategory;

export interface NotificationMetadata {
	actorName?: string;
	origin?: string;
	destination?: string;
	preview?: string;
	bookingId?: string;
	messageCount?: number;
	minutesBefore?: number;
	actionStatus?: 'accepted' | 'rejected';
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
	rideReminders: boolean;
	emailAlerts: boolean;
	pushEnabled: boolean;
	quietHoursEnabled: boolean;
	quietHoursStart: string;
	quietHoursEnd: string;
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
	bookingRequests: true,
	bookingUpdates: true,
	chatMessages: true,
	rideReminders: true,
	emailAlerts: true,
	pushEnabled: false,
	quietHoursEnabled: false,
	quietHoursStart: '23:00',
	quietHoursEnd: '07:00'
};

const CLOCK_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isValidClockTime(value: string): boolean {
	return CLOCK_RE.test(value);
}

function toMinutesOfDay(clock: string): number {
	const match = CLOCK_RE.exec(clock);
	if (!match) return 0;
	return Number(match[1]) * 60 + Number(match[2]);
}

export function isWithinQuietHours(
	now: Date,
	prefs: Pick<NotificationPreferences, 'quietHoursEnabled' | 'quietHoursStart' | 'quietHoursEnd'>
): boolean {
	if (!prefs.quietHoursEnabled) return false;
	if (!isValidClockTime(prefs.quietHoursStart) || !isValidClockTime(prefs.quietHoursEnd)) {
		return false;
	}

	const start = toMinutesOfDay(prefs.quietHoursStart);
	const end = toMinutesOfDay(prefs.quietHoursEnd);
	if (start === end) return false;

	const current = now.getHours() * 60 + now.getMinutes();

	if (start < end) {
		return current >= start && current < end;
	}
	// Overnight window (e.g. 23:00 -> 07:00)
	return current >= start || current < end;
}

export function isUrgentNotification(type: NotificationType): boolean {
	return type === 'ride_reminder' || type === 'booking_cancelled' || type === 'system';
}

export function getCategoryForType(type: NotificationType): NotificationCategory {
	switch (type) {
		case 'booking_requested':
		case 'booking_accepted':
		case 'booking_rejected':
		case 'booking_cancelled':
		case 'ride_reminder':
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
		case 'ride_reminder':
			return prefs.rideReminders;
		case 'system':
			return true;
	}
}

export function shouldPushRealTimeAlert(
	type: NotificationType,
	prefs: NotificationPreferences,
	now: Date = new Date()
): boolean {
	if (!shouldDeliverNotification(type, prefs)) return false;
	if (isUrgentNotification(type)) return true;
	return !isWithinQuietHours(now, prefs);
}

export function shouldSendEmailAlert(
	type: NotificationType,
	prefs: NotificationPreferences
): boolean {
	if (!prefs.emailAlerts) return false;
	if (!shouldDeliverNotification(type, prefs)) return false;
	return (
		type === 'booking_requested' ||
		type === 'booking_accepted' ||
		type === 'booking_rejected' ||
		type === 'booking_cancelled' ||
		type === 'ride_reminder'
	);
}

export function truncatePreview(text: string, maxLength = 90): string {
	const clean = text.trim().replace(/\s+/g, ' ');
	if (clean.length <= maxLength) return clean;
	return `${clean.slice(0, Math.max(1, maxLength - 1)).trimEnd()}…`;
}

export function parseNotificationMetadata(
	raw: string | null | undefined
): NotificationMetadata | null {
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
