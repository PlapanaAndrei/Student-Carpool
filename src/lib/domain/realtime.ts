import type { ChatReadEvent, ChatTypingEvent, RideChatMessage } from './chat';
import type { NotificationItem } from './notifications';

export interface BookingUpdateEvent {
	rideId: string;
	bookingId?: string;
	action: 'booked' | 'cancelled' | 'accepted' | 'rejected' | 'ride_updated' | 'ride_deleted';
	passengerId?: string;
}

export interface ChatPresenceEvent {
	rideId: string;
	onlineUserIds: string[];
}

export interface NotificationPushEvent {
	notification: NotificationItem;
	unreadCount: number;
	silent: boolean;
}

export interface NotificationCountEvent {
	unreadCount: number;
}

export interface JoinRideAck {
	ok: boolean;
	error?: string;
	errorCode?: string;
	onlineUserIds?: string[];
}

export interface SendMessageAck {
	ok: boolean;
	message?: RideChatMessage;
	error?: string;
	errorCode?: string;
}

export interface MarkReadAck {
	ok: boolean;
	readAt?: string;
	error?: string;
}

export interface ServerToClientEvents {
	'chat:message': (msg: RideChatMessage) => void;
	'chat:typing': (event: ChatTypingEvent) => void;
	'chat:read': (event: ChatReadEvent) => void;
	'chat:presence': (event: ChatPresenceEvent) => void;
	'booking:updated': (event: BookingUpdateEvent) => void;
	'notification:new': (event: NotificationPushEvent) => void;
	'notification:count': (event: NotificationCountEvent) => void;
}

export interface ClientToServerEvents {
	'chat:join': (rideId: string, ack?: (res: JoinRideAck) => void) => void;
	'chat:leave': (rideId: string) => void;
	'chat:send': (
		payload: { rideId: string; content: string; clientId?: string },
		ack?: (res: SendMessageAck) => void
	) => void;
	'chat:typing': (payload: { rideId: string; isTyping: boolean }) => void;
	'chat:read': (payload: { rideId: string }, ack?: (res: MarkReadAck) => void) => void;
}

export interface SocketUserData {
	user: {
		id: string;
		name: string;
		email: string;
		sessionId?: string;
		expiresAtMs?: number;
	};
}
