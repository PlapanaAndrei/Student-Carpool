import { describe, expect, it } from 'vitest';
import {
	DEFAULT_NOTIFICATION_PREFERENCES,
	filterNotifications,
	getCategoryForType,
	parseNotificationMetadata,
	shouldDeliverNotification,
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
			shouldDeliverNotification('booking_cancelled', {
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
			shouldDeliverNotification('booking_rejected', {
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
			shouldDeliverNotification('system', {
				bookingRequests: false,
				bookingUpdates: false,
				chatMessages: false
			})
		).toBe(true);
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
		expect(parseNotificationMetadata('{"actorName":"Ion","origin":"A"}')).toEqual({
			actorName: 'Ion',
			origin: 'A'
		});
	});

	it('filters notifications by all, unread, and category', () => {
		const items: NotificationItem[] = [
			makeItem({ id: '1', category: 'booking', readAt: null }),
			makeItem({ id: '2', category: 'chat', type: 'chat_message', readAt: '2026-06-01T11:00:00.000Z' }),
			makeItem({ id: '3', category: 'system', type: 'system', readAt: null })
		];
		expect(filterNotifications(items, 'all')).toHaveLength(3);
		expect(filterNotifications(items, 'unread').map((i) => i.id)).toEqual(['1', '3']);
		expect(filterNotifications(items, 'booking').map((i) => i.id)).toEqual(['1']);
		expect(filterNotifications(items, 'chat').map((i) => i.id)).toEqual(['2']);
		expect(filterNotifications(items, 'system').map((i) => i.id)).toEqual(['3']);
	});
});
