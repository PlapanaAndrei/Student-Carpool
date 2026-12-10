import { describe, expect, it } from 'vitest';
import { NotificationBroker } from './broker';
import type { NotificationItem } from '$lib/domain/notifications';

const decoder = new TextDecoder();

const sampleItem: NotificationItem = {
	id: 'notif-1',
	userId: 'user-1',
	type: 'booking_requested',
	category: 'booking',
	title: 'New seat request',
	body: 'Ana requested a seat',
	link: '/',
	rideId: 'ride-1',
	actorName: 'Ana',
	metadata: { actorName: 'Ana', origin: 'Unirii', destination: 'FMI' },
	readAt: null,
	createdAt: '2026-06-01T10:00:00.000Z'
};

describe('NotificationBroker', () => {
	it('streams handshake and live notification events to subscribed users', async () => {
		const broker = new NotificationBroker();
		const ac = new AbortController();
		const stream = broker.createStream('user-1', ac.signal, 60_000);
		const reader = stream.getReader();

		const first = await reader.read();
		expect(decoder.decode(first.value)).toContain('event: connected');
		expect(broker.getSubscriberCount('user-1')).toBe(1);

		broker.publishCreated('user-1', sampleItem, 3);
		const second = await reader.read();
		const payload = decoder.decode(second.value);
		expect(payload).toContain('id: notif-1');
		expect(payload).toContain('event: notification');
		expect(payload).toContain('"unreadCount":3');

		broker.publishCount('user-1', 0);
		const third = await reader.read();
		expect(decoder.decode(third.value)).toContain('event: count');
		expect(decoder.decode(third.value)).toContain('"unreadCount":0');

		ac.abort();
		expect(broker.getSubscriberCount('user-1')).toBe(0);
		reader.releaseLock();
	});

	it('isolates events per user and cleans up on stream cancel', async () => {
		const broker = new NotificationBroker();
		const ac1 = new AbortController();
		const ac2 = new AbortController();

		const stream1 = broker.createStream('user-1', ac1.signal, 60_000);
		const stream2 = broker.createStream('user-2', ac2.signal, 60_000);
		const r1 = stream1.getReader();
		const r2 = stream2.getReader();

		await r1.read();
		await r2.read();

		broker.publishCount('user-2', 5);
		const u2Event = await r2.read();
		expect(decoder.decode(u2Event.value)).toContain('"unreadCount":5');

		await r1.cancel();
		expect(broker.getSubscriberCount('user-1')).toBe(0);
		expect(broker.getSubscriberCount('user-2')).toBe(1);

		ac2.abort();
		expect(broker.getSubscriberCount('user-2')).toBe(0);
	});
});
