import type { Server as SocketIOServer } from 'socket.io';
import type { ChatReadEvent, ChatTypingEvent, RideChatMessage } from '$lib/domain/chat';
import type { NotificationItem } from '$lib/domain/notifications';
import type {
	BookingUpdateEvent,
	ClientToServerEvents,
	ServerToClientEvents,
	SocketUserData
} from '$lib/domain/realtime';

export type TypedSocketIOServer = SocketIOServer<
	ClientToServerEvents,
	ServerToClientEvents,
	Record<string, never>,
	SocketUserData
>;

const IO_KEY = Symbol.for('studentcarpool.socketIo');
const g = globalThis as Record<symbol, unknown>;

export function rideRoom(rideId: string): string {
	return `ride:${rideId}`;
}

export function userRoom(userId: string): string {
	return `user:${userId}`;
}

export function sessionRoom(sessionId: string): string {
	return `session:${sessionId}`;
}

export function setSocketServer(io: TypedSocketIOServer | null): void {
	g[IO_KEY] = io;
}

export function getSocketServer(): TypedSocketIOServer | null {
	return (g[IO_KEY] as TypedSocketIOServer | null | undefined) ?? null;
}

export function getOnlineUserIdsInRide(
	io: TypedSocketIOServer,
	rideId: string,
	excludeSocketId?: string
): string[] {
	const room = io.sockets.adapter.rooms.get(rideRoom(rideId));
	if (!room) return [];

	const users = new Set<string>();
	for (const sid of room) {
		if (excludeSocketId && sid === excludeSocketId) continue;
		const sock = io.sockets.sockets.get(sid);
		const uid = sock?.data?.user?.id;
		if (uid) users.add(uid);
	}
	return Array.from(users);
}

export const realtimeHub = {
	publishMessage(rideId: string, msg: RideChatMessage, participantUserIds: string[] = []): void {
		const io = getSocketServer();
		if (!io) return;

		const rooms = [rideRoom(rideId), ...Array.from(new Set(participantUserIds)).map(userRoom)];
		io.to(rooms).emit('chat:message', msg);
	},

	publishTyping(
		rideId: string,
		event: ChatTypingEvent,
		participantUserIds: string[] = [],
		excludeSocketId?: string
	): void {
		const io = getSocketServer();
		if (!io) return;

		const rooms = [
			rideRoom(rideId),
			...Array.from(new Set(participantUserIds))
				.filter((uid) => uid !== event.userId)
				.map(userRoom)
		];

		// Exclude all sockets belonging to the typing user
		const broadcaster = excludeSocketId
			? io.to(rooms).except([excludeSocketId, userRoom(event.userId)])
			: io.to(rooms).except(userRoom(event.userId));
		broadcaster.emit('chat:typing', event);
	},

	publishRead(rideId: string, event: ChatReadEvent, participantUserIds: string[] = []): void {
		const io = getSocketServer();
		if (!io) return;

		const rooms = [rideRoom(rideId), ...Array.from(new Set(participantUserIds)).map(userRoom)];
		io.to(rooms).emit('chat:read', event);
	},

	isUserOnlineInRide(rideId: string, userId: string): boolean {
		const io = getSocketServer();
		if (!io) return false;
		return getOnlineUserIdsInRide(io, rideId).includes(userId);
	},

	publishPresence(rideId: string, excludeSocketId?: string): void {
		const io = getSocketServer();
		if (!io) return;

		const onlineUserIds = getOnlineUserIdsInRide(io, rideId, excludeSocketId);
		io.to(rideRoom(rideId)).emit('chat:presence', { rideId, onlineUserIds });
	},

	publishBookingUpdated(event: BookingUpdateEvent, notifyUserIds: string[]): void {
		const io = getSocketServer();
		if (!io) return;

		const rooms = Array.from(new Set(notifyUserIds)).map(userRoom);
		if (rooms.length === 0) return;
		io.to(rooms).emit('booking:updated', event);
	},

	publishNotificationCreated(
		userId: string,
		notification: NotificationItem,
		unreadCount: number,
		silent = false
	): void {
		const io = getSocketServer();
		if (!io) return;

		io.to(userRoom(userId)).emit('notification:new', { notification, unreadCount, silent });
	},

	publishNotificationCount(userId: string, unreadCount: number): void {
		const io = getSocketServer();
		if (!io) return;

		io.to(userRoom(userId)).emit('notification:count', { unreadCount });
	},

	disconnectUserFromRide(rideId: string, userId: string): void {
		const io = getSocketServer();
		if (!io) return;

		const roomName = rideRoom(rideId);
		const room = io.sockets.adapter.rooms.get(roomName);
		if (!room) return;

		let removed = false;
		for (const sid of Array.from(room)) {
			const sock = io.sockets.sockets.get(sid);
			if (sock?.data?.user?.id === userId) {
				sock.leave(roomName);
				removed = true;
			}
		}

		if (removed) {
			this.publishPresence(rideId);
		}
	},

	disconnectSession(sessionId: string): void {
		const io = getSocketServer();
		if (!io) return;

		const room = io.sockets.adapter.rooms.get(sessionRoom(sessionId));
		if (!room) return;
		for (const sid of Array.from(room)) {
			io.sockets.sockets.get(sid)?.disconnect(true);
		}
	},

	disconnectUserSessions(userId: string, exceptSessionId?: string): void {
		const io = getSocketServer();
		if (!io) return;

		const room = io.sockets.adapter.rooms.get(userRoom(userId));
		if (!room) return;
		for (const sid of Array.from(room)) {
			const sock = io.sockets.sockets.get(sid);
			if (!sock) continue;
			if (exceptSessionId && sock.data?.user?.sessionId === exceptSessionId) continue;
			sock.disconnect(true);
		}
	}
};
