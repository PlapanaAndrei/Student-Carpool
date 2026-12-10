import { describe, expect, test } from 'vitest';
import {
	assertCanAccessRideChat,
	assertCanSendRideMessage,
	canAccessRideChat,
	canSendRideMessage,
	countUnreadMessages,
	getRideChatParticipantIds,
	MAX_CHAT_MESSAGE_LENGTH,
	resolveSenderRole,
	validateMessageContent,
	type RideChatMessage
} from './chat';
import type { Ride } from './types';

function codeOf(fn: () => unknown): string | undefined {
	try {
		fn();
	} catch (e) {
		return (e as { code?: string }).code;
	}
}

function makeRide(over: Partial<Ride> = {}): Ride {
	return {
		id: 'ride-1',
		driverId: 'driver-1',
		origin: 'București (Complex Grozăvești)',
		destination: 'Brașov (Gara Centrală)',
		departureAt: new Date('2030-01-02T10:00:00Z'),
		totalSeats: 3,
		pricePerSeat: 35,
		status: 'open',
		bookings: [
			{ id: 'b1', passengerId: 'p-accepted', status: 'accepted' },
			{ id: 'b2', passengerId: 'p-pending', status: 'pending' },
			{ id: 'b3', passengerId: 'p-rejected', status: 'rejected' },
			{ id: 'b4', passengerId: 'p-cancelled', status: 'cancelled' }
		],
		...over
	};
}

describe('Ride chat authorization', () => {
	test('allows driver and passengers with accepted or pending bookings', () => {
		const ride = makeRide();
		expect(canAccessRideChat(ride, 'driver-1')).toBe(true);
		expect(canAccessRideChat(ride, 'p-accepted')).toBe(true);
		expect(canAccessRideChat(ride, 'p-pending')).toBe(true);
	});

	test('denies unrelated users and rejected or cancelled passengers', () => {
		const ride = makeRide();
		expect(canAccessRideChat(ride, 'stranger')).toBe(false);
		expect(canAccessRideChat(ride, 'p-rejected')).toBe(false);
		expect(canAccessRideChat(ride, 'p-cancelled')).toBe(false);
		expect(canAccessRideChat(ride, '')).toBe(false);
		expect(codeOf(() => assertCanAccessRideChat(ride, 'stranger'))).toBe('CHAT_ACCESS_DENIED');
	});

	test('allows reading history on completed/cancelled rides but blocks sending new messages', () => {
		const completed = makeRide({ status: 'completed' });
		expect(canAccessRideChat(completed, 'driver-1')).toBe(true);
		expect(canAccessRideChat(completed, 'p-accepted')).toBe(true);
		expect(canSendRideMessage(completed, 'driver-1')).toBe(false);
		expect(codeOf(() => assertCanSendRideMessage(completed, 'p-accepted'))).toBe('RIDE_CHAT_CLOSED');

		const cancelled = makeRide({ status: 'cancelled' });
		expect(codeOf(() => assertCanSendRideMessage(cancelled, 'driver-1'))).toBe('RIDE_CHAT_CLOSED');
	});

	test('resolves sender role accurately', () => {
		const ride = makeRide();
		expect(resolveSenderRole(ride, 'driver-1')).toBe('driver');
		expect(resolveSenderRole(ride, 'p-accepted')).toBe('passenger');
	});
});

describe('validateMessageContent', () => {
	test('trims whitespace, preserves newlines, and strips NUL/control chars', () => {
		expect(validateMessageContent('  Salut!\nNe vedem la A1.\u0000  ')).toBe(
			'Salut!\nNe vedem la A1.'
		);
	});

	test('rejects empty, whitespace-only, or non-string messages', () => {
		expect(codeOf(() => validateMessageContent(''))).toBe('EMPTY_MESSAGE');
		expect(codeOf(() => validateMessageContent('   \n\t  '))).toBe('EMPTY_MESSAGE');
		expect(codeOf(() => validateMessageContent(null))).toBe('EMPTY_MESSAGE');
		expect(codeOf(() => validateMessageContent(123))).toBe('EMPTY_MESSAGE');
	});

	test('rejects messages exceeding maximum length', () => {
		const maxOk = 'a'.repeat(MAX_CHAT_MESSAGE_LENGTH);
		expect(validateMessageContent(maxOk)).toHaveLength(MAX_CHAT_MESSAGE_LENGTH);

		const tooLong = 'a'.repeat(MAX_CHAT_MESSAGE_LENGTH + 1);
		expect(codeOf(() => validateMessageContent(tooLong))).toBe('MESSAGE_TOO_LONG');
	});
});

describe('Participants and unread counts', () => {
	test('lists driver plus active passengers without rejected/cancelled users', () => {
		const ids = getRideChatParticipantIds(makeRide());
		expect(ids.sort()).toEqual(['driver-1', 'p-accepted', 'p-pending']);
	});

	test('counts only unread messages from other users after lastReadAt', () => {
		const msgs: RideChatMessage[] = [
			{
				id: 'm1',
				rideId: 'ride-1',
				senderId: 'driver-1',
				senderName: 'Driver',
				senderRole: 'driver',
				content: 'Salut',
				createdAt: '2030-01-01T10:00:00.000Z'
			},
			{
				id: 'm2',
				rideId: 'ride-1',
				senderId: 'p-accepted',
				senderName: 'Pasager',
				senderRole: 'passenger',
				content: 'Vin la 10',
				createdAt: '2030-01-01T10:05:00.000Z'
			},
			{
				id: 'm3',
				rideId: 'ride-1',
				senderId: 'p-accepted',
				senderName: 'Pasager',
				senderRole: 'passenger',
				content: 'Am un rucsac',
				createdAt: '2030-01-01T10:10:00.000Z'
			}
		];

		expect(countUnreadMessages(msgs, 'driver-1', null)).toBe(2);
		expect(countUnreadMessages(msgs, 'driver-1', '2030-01-01T10:05:00.000Z')).toBe(1);
		expect(countUnreadMessages(msgs, 'driver-1', '2030-01-01T10:10:00.000Z')).toBe(0);
		expect(countUnreadMessages(msgs, 'p-accepted', null)).toBe(1);
	});
});
