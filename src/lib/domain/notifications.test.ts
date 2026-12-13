import { describe, expect, it } from 'vitest';
import {
	DEFAULT_NOTIFICATION_PREFERENCES,
	filterNotifications,
	getCategoryForType,
	isValidClockTime,
	isValidWebPushEndpoint,
	isWithinQuietHours,
	parseNotificationMetadata,
	shouldDeliverNotification,
	shouldPushRealTimeAlert,
	shouldSendEmailAlert,
	truncatePreview,
	type NotificationItem
} from './notifications';

function makeItem(overrides: Partial<NotificationItem> = {}): NotificationItem {
	return {
		id: 'n-1',
		userId: 'u-1',
		type: 'booking_requested',
		category: 'booking',
		title: 'New booking request',
		body: 'Ana requested a seat',
		link: '/',
		rideId: 'r-1',
		actorName: 'Ana',
		metadata: { actorName: 'Ana', origin: 'Unirii', destination: 'FMI' },
		readAt: null,
		createdAt: '2026-06-01T10:00:00.000Z',
		...overrides
	};
}

describe('notifications domain', () => {
	it('maps notification types to categories', () => {
		expect(getCategoryForType('booking_requested')).toBe('booking');
		expect(getCategoryForType('booking_accepted')).toBe('booking');
		expect(getCategoryForType('booking_rejected')).toBe('booking');
		expect(getCategoryForType('booking_cancelled')).toBe('booking');
		expect(getCategoryForType('ride_updated')).toBe('booking');
		expect(getCategoryForType('ride_cancelled')).toBe('booking');
		expect(getCategoryForType('ride_reminder')).toBe('booking');
		expect(getCategoryForType('chat_message')).toBe('chat');
		expect(getCategoryForType('system')).toBe('system');
	});

	it('respects user notification preferences', () => {
		expect(shouldDeliverNotification('booking_requested', DEFAULT_NOTIFICATION_PREFERENCES)).toBe(true);
		expect(
			shouldDeliverNotification('booking_requested', {
				...DEFAULT_NOTIFICATION_PREFERENCES,
				bookingRequests: false
			})
		).toBe(false);
		expect(
			shouldDeliverNotification('booking_accepted', {
				...DEFAULT_NOTIFICATION_PREFERENCES,
				bookingUpdates: false
			})
		).toBe(false);
		expect(
			shouldDeliverNotification('chat_message', {
				...DEFAULT_NOTIFICATION_PREFERENCES,
				chatMessages: false
			})
		).toBe(false);
		expect(
			shouldDeliverNotification('ride_reminder', {
				...DEFAULT_NOTIFICATION_PREFERENCES,
				rideReminders: false
			})
		).toBe(false);
		expect(
			shouldDeliverNotification('system', {
				...DEFAULT_NOTIFICATION_PREFERENCES,
				bookingRequests: false,
				bookingUpdates: false,
				chatMessages: false,
				rideReminders: false
			})
		).toBe(true);
	});

	it('evaluates overnight and same-day quiet hours accurately in Europe/Bucharest timezone', () => {
		const overnight = {
			quietHoursEnabled: true,
			quietHoursStart: '23:00',
			quietHoursEnd: '07:00'
		};
		// 2026-06-01 is in EEST (UTC+3): 20:30Z = 23:30 Bucharest, 00:15Z = 03:15 Bucharest, 11:00Z = 14:00 Bucharest
		expect(isWithinQuietHours(new Date('2026-06-01T20:30:00.000Z'), overnight)).toBe(true);
		expect(isWithinQuietHours(new Date('2026-06-01T00:15:00.000Z'), overnight)).toBe(true);
		expect(isWithinQuietHours(new Date('2026-06-01T11:00:00.000Z'), overnight)).toBe(false);

		const sameDay = {
			quietHoursEnabled: true,
			quietHoursStart: '13:00',
			quietHoursEnd: '15:00'
		};
		expect(isWithinQuietHours(new Date('2026-06-01T11:00:00.000Z'), sameDay)).toBe(true);
		expect(isWithinQuietHours(new Date('2026-06-01T13:00:00.000Z'), sameDay)).toBe(false);

		expect(isValidClockTime('23:59')).toBe(true);
		expect(isValidClockTime('25:00')).toBe(false);
	});

	it('allows urgent alerts to bypass quiet hours while muting chat alerts', () => {
		const quietPrefs = {
			...DEFAULT_NOTIFICATION_PREFERENCES,
			quietHoursEnabled: true,
			quietHoursStart: '22:00',
			quietHoursEnd: '07:00'
		};
		// 20:45Z = 23:45 Europe/Bucharest (EEST)
		const nightTime = new Date('2026-06-01T20:45:00.000Z');
		expect(shouldPushRealTimeAlert('chat_message', quietPrefs, nightTime)).toBe(false);
		expect(shouldPushRealTimeAlert('ride_reminder', quietPrefs, nightTime)).toBe(true);
		expect(shouldPushRealTimeAlert('booking_cancelled', quietPrefs, nightTime)).toBe(true);
		expect(shouldPushRealTimeAlert('ride_cancelled', quietPrefs, nightTime)).toBe(true);
		expect(shouldPushRealTimeAlert('ride_updated', quietPrefs, nightTime)).toBe(false);
	});

	it('validates Web Push endpoints against SSRF and invalid URLs', () => {
		expect(isValidWebPushEndpoint('https://fcm.googleapis.com/fcm/send/abc123')).toBe(true);
		expect(isValidWebPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/xyz')).toBe(
			true
		);
		expect(isValidWebPushEndpoint('http://fcm.googleapis.com/fcm/send/abc')).toBe(false);
		expect(isValidWebPushEndpoint('https://localhost:8080/push')).toBe(false);
		expect(isValidWebPushEndpoint('https://127.0.0.1/push')).toBe(false);
		expect(isValidWebPushEndpoint('https://169.254.169.254/latest/meta-data')).toBe(false);
		expect(isValidWebPushEndpoint('https://10.0.0.1/internal')).toBe(false);
		expect(isValidWebPushEndpoint('https://192.168.1.5/admin')).toBe(false);
		expect(isValidWebPushEndpoint('https://evil-ssrf.example.com/push')).toBe(false);
		expect(isValidWebPushEndpoint('https://web.push.apple.com/Q12345')).toBe(true);
		expect(isValidWebPushEndpoint('not-a-url')).toBe(false);
	});

	it('decides email alert eligibility only for critical booking/reminder types', () => {
		expect(shouldSendEmailAlert('booking_requested', DEFAULT_NOTIFICATION_PREFERENCES)).toBe(true);
		expect(shouldSendEmailAlert('ride_updated', DEFAULT_NOTIFICATION_PREFERENCES)).toBe(true);
		expect(shouldSendEmailAlert('ride_cancelled', DEFAULT_NOTIFICATION_PREFERENCES)).toBe(true);
		expect(shouldSendEmailAlert('ride_reminder', DEFAULT_NOTIFICATION_PREFERENCES)).toBe(true);
		expect(shouldSendEmailAlert('chat_message', DEFAULT_NOTIFICATION_PREFERENCES)).toBe(false);
		expect(
			shouldSendEmailAlert('booking_requested', {
				...DEFAULT_NOTIFICATION_PREFERENCES,
				emailAlerts: false
			})
		).toBe(false);
	});

	it('truncates long message previews cleanly', () => {
		expect(truncatePreview('   hello   world   ', 20)).toBe('hello world');
		const long = 'a'.repeat(120);
		const truncated = truncatePreview(long, 20);
		expect(truncated.length).toBeLessThanOrEqual(20);
		expect(truncated.endsWith('…')).toBe(true);
	});

	it('parses metadata JSON safely', () => {
		expect(parseNotificationMetadata(null)).toBeNull();
		expect(parseNotificationMetadata('not-json')).toBeNull();
		expect(parseNotificationMetadata('[1,2]')).toBeNull();
		expect(parseNotificationMetadata('{"actorName":"Ion","bookingId":"b-1"}')).toEqual({
			actorName: 'Ion',
			bookingId: 'b-1'
		});
	});

	it('filters notifications by all, unread, reminder, and category', () => {
		const items: NotificationItem[] = [
			makeItem({ id: '1', category: 'booking', type: 'booking_requested', readAt: null }),
			makeItem({
				id: '2',
				category: 'chat',
				type: 'chat_message',
				readAt: '2026-06-01T11:00:00.000Z'
			}),
			makeItem({ id: '3', category: 'system', type: 'system', readAt: null }),
			makeItem({ id: '4', category: 'booking', type: 'ride_reminder', readAt: null })
		];
		expect(filterNotifications(items, 'all')).toHaveLength(4);
		expect(filterNotifications(items, 'unread').map((i) => i.id)).toEqual(['1', '3', '4']);
		expect(filterNotifications(items, 'booking').map((i) => i.id)).toEqual(['1']);
		expect(filterNotifications(items, 'reminder').map((i) => i.id)).toEqual(['4']);
		expect(filterNotifications(items, 'chat').map((i) => i.id)).toEqual(['2']);
		expect(filterNotifications(items, 'system').map((i) => i.id)).toEqual(['3']);
	});
});
