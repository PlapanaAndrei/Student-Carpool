import { DomainError, type BookingStatus, type Ride } from './types';

export type ChatRole = 'driver' | 'passenger';

export interface RideChatMessage {
	id: string;
	rideId: string;
	senderId: string;
	senderName: string;
	senderRole: ChatRole;
	content: string;
	createdAt: string;
	clientId?: string;
}

export interface ChatTypingEvent {
	rideId: string;
	userId: string;
	userName: string;
	isTyping: boolean;
}

export interface ChatReadEvent {
	rideId: string;
	userId: string;
	readAt: string;
}

export const MAX_CHAT_MESSAGE_LENGTH = 1000;

const isActiveBooking = (status: BookingStatus) =>
	status === 'pending' || status === 'accepted';

export function canAccessRideChat(ride: Ride, userId: string): boolean {
	if (!userId) return false;
	if (ride.driverId === userId) return true;
	return ride.bookings.some((b) => b.passengerId === userId && isActiveBooking(b.status));
}

export function assertCanAccessRideChat(ride: Ride, userId: string): void {
	if (!canAccessRideChat(ride, userId)) {
		throw new DomainError(
			'CHAT_ACCESS_DENIED',
			'Only the driver and passengers with an active booking can access this ride chat'
		);
	}
}

export function canSendRideMessage(ride: Ride, userId: string): boolean {
	return canAccessRideChat(ride, userId) && ride.status === 'open';
}

export function assertCanSendRideMessage(ride: Ride, userId: string): void {
	assertCanAccessRideChat(ride, userId);
	if (ride.status !== 'open') {
		throw new DomainError(
			'RIDE_CHAT_CLOSED',
			'Cannot send new messages because this ride is no longer open'
		);
	}
}

export function resolveSenderRole(ride: Ride, userId: string): ChatRole {
	return ride.driverId === userId ? 'driver' : 'passenger';
}

export function getRideChatParticipantIds(ride: Ride): string[] {
	const ids = new Set<string>([ride.driverId]);
	for (const b of ride.bookings) {
		if (isActiveBooking(b.status)) {
			ids.add(b.passengerId);
		}
	}
	return Array.from(ids);
}

export function countUnreadMessages(
	messages: readonly RideChatMessage[],
	userId: string,
	lastReadAt?: string | null
): number {
	const readTime = lastReadAt ? new Date(lastReadAt).getTime() : 0;
	let count = 0;

	for (const msg of messages) {
		if (msg.senderId === userId) continue;
		const msgTime = new Date(msg.createdAt).getTime();
		if (Number.isNaN(readTime) || msgTime > readTime) {
			count++;
		}
	}

	return count;
}

export function validateMessageContent(raw: unknown): string {
	if (typeof raw !== 'string') {
		throw new DomainError('EMPTY_MESSAGE', 'Message content must be a non-empty string');
	}

	// Strip NUL and non-printable control characters while preserving newlines and tabs
	const cleaned = raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();

	if (cleaned.length === 0) {
		throw new DomainError('EMPTY_MESSAGE', 'Message cannot be empty');
	}

	if (cleaned.length > MAX_CHAT_MESSAGE_LENGTH) {
		throw new DomainError(
			'MESSAGE_TOO_LONG',
			`Message cannot exceed ${MAX_CHAT_MESSAGE_LENGTH} characters`
		);
	}

	return cleaned;
}
