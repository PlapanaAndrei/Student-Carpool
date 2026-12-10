import { describe, expect, test } from 'vitest';
import { rideChatBroker } from './broker';
import type { RideChatMessage } from '$lib/domain/chat';

const decoder = new TextDecoder();

function makeMessage(id: string, rideId: string, senderId: string, content: string): RideChatMessage {
	return {
		id,
		rideId,
		senderId,
		senderName: senderId === 'driver-1' ? 'Andrei Plăpană' : 'Radu Daniel',
		senderRole: senderId === 'driver-1' ? 'driver' : 'passenger',
		content,
		createdAt: new Date().toISOString()
	};
}

describe('RideChatBroker (SSE pub/sub)', () => {
	test('delivers catch-up and live published messages to both ride and user streams, then cleans up', async () => {
		const rideId = 'ride-broker-test-1';
		const acRide = new AbortController();
		const acDriver = new AbortController();
		const catchUp = [makeMessage('m1', rideId, 'p1', 'Mesaj anterior')];

		const rideStream = rideChatBroker.createRideStream(rideId, 'p1', acRide.signal, catchUp, 0);
		const driverStream = rideChatBroker.createUserStream('driver-1', acDriver.signal, 0);

		expect(rideChatBroker.getSubscriberCount(rideId)).toBe(1);
		expect(rideChatBroker.getUserSubscriberCount('driver-1')).toBe(1);

		const rideReader = rideStream.getReader();
		const driverReader = driverStream.getReader();

		// Initial connected events
		expect(decoder.decode((await rideReader.read()).value)).toContain('event: connected');
		expect(decoder.decode((await driverReader.read()).value)).toContain('event: connected');

		// Catch-up on ride stream
		expect(decoder.decode((await rideReader.read()).value)).toContain('Mesaj anterior');

		// Live publish reaches BOTH ride stream and driver's user-level stream
		const liveMsg = makeMessage('m2', rideId, 'p1', 'Salut, ajung la A1!');
		rideChatBroker.publishMessage(rideId, liveMsg, ['driver-1', 'p1']);

		const rideEvent = decoder.decode((await rideReader.read()).value);
		expect(rideEvent).toContain('id: m2');
		expect(rideEvent).toContain('Salut, ajung la A1!');

		const driverEvent = decoder.decode((await driverReader.read()).value);
		expect(driverEvent).toContain('id: m2');
		expect(driverEvent).toContain('Salut, ajung la A1!');

		await rideReader.cancel();
		await driverReader.cancel();
		expect(rideChatBroker.getSubscriberCount(rideId)).toBe(0);
		expect(rideChatBroker.getUserSubscriberCount('driver-1')).toBe(0);
	});

	test('disconnectUserFromRide revokes only the target user stream cleanly', async () => {
		const rideId = 'ride-broker-test-revoke';
		const ac1 = new AbortController();
		const ac2 = new AbortController();

		rideChatBroker.createRideStream(rideId, 'p1', ac1.signal, [], 0);
		rideChatBroker.createRideStream(rideId, 'driver-1', ac2.signal, [], 0);
		expect(rideChatBroker.getSubscriberCount(rideId)).toBe(2);

		rideChatBroker.disconnectUserFromRide(rideId, 'p1');
		expect(rideChatBroker.getSubscriberCount(rideId)).toBe(1);

		ac2.abort();
		expect(rideChatBroker.getSubscriberCount(rideId)).toBe(0);
	});

	test('broadcasts typing events to other participants only', async () => {
		const rideId = 'ride-broker-test-typing';
		const acDriver = new AbortController();
		const driverStream = rideChatBroker.createUserStream('driver-1', acDriver.signal, 0);
		const reader = driverStream.getReader();

		await reader.read(); // connected

		rideChatBroker.publishTyping(
			rideId,
			{ rideId, userId: 'p1', userName: 'Radu Daniel', isTyping: true },
			['driver-1', 'p1']
		);

		const chunk = decoder.decode((await reader.read()).value);
		expect(chunk).toContain('event: typing');
		expect(chunk).toContain('Radu Daniel');

		await reader.cancel();
		expect(rideChatBroker.getUserSubscriberCount('driver-1')).toBe(0);
	});
});
