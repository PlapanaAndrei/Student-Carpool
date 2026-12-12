import {
	assertCanAccessRideChat,
	assertCanSendRideMessage,
	getRideChatParticipantIds,
	resolveSenderRole,
	validateMessageContent,
	type RideChatMessage
} from '$lib/domain/chat';
import { DomainError, type Ride } from '$lib/domain/types';
import {
	getOnlineUserIdsInRide,
	realtimeHub,
	rideRoom,
	sessionRoom,
	setSocketServer,
	userRoom,
	type TypedSocketIOServer
} from './hub';

export interface RealtimeRideMeta extends Ride {
	origin: string;
	destination: string;
}

export interface RealtimeServerDeps {
	sessionCookieName: string;
	allowedOrigins?: string[];
	resolveSessionUser: (
		token: string
	) => Promise<{
		id: string;
		name: string;
		email: string;
		sessionId?: string;
		expiresAtMs?: number;
	} | null>;
	loadRide: (rideId: string) => Promise<RealtimeRideMeta | null>;
	saveRideMessage: (
		input: Omit<RideChatMessage, 'id' | 'createdAt'>
	) => Promise<RideChatMessage & { _deduplicated?: boolean }>;
	markRideAsRead: (userId: string, rideId: string) => Promise<string>;
	notifyChatMessage: (params: {
		recipientIds: string[];
		senderName: string;
		rideId: string;
		origin: string;
		destination: string;
		content: string;
	}) => Promise<void>;
}

const BOUND_KEY = Symbol.for('studentcarpool.socketIoBound');
const DEPS_KEY = Symbol.for('studentcarpool.socketIoDeps');
const GATE_KEY = Symbol.for('studentcarpool.socketIoGate');
const AUTH_FN_KEY = Symbol.for('studentcarpool.socketAuthFn');

export function parseCookieValue(cookieHeader: string | undefined, name: string): string | null {
	if (!cookieHeader) return null;
	const parts = cookieHeader.split(';');
	for (const part of parts) {
		const idx = part.indexOf('=');
		if (idx === -1) continue;
		const key = part.slice(0, idx).trim();
		if (key === name) {
			const raw = part.slice(idx + 1).trim();
			try {
				return decodeURIComponent(raw);
			} catch {
				return raw;
			}
		}
	}
	return null;
}

export function wireRealtimeServer(io: TypedSocketIOServer, deps: RealtimeServerDeps): void {
	setSocketServer(io);

	// Always refresh deps so Vite SSR HMR reloads run fresh closures without duplicate listeners
	const ioRecord = io as unknown as Record<symbol, unknown>;
	ioRecord[DEPS_KEY] = deps;
	const getDeps = (): RealtimeServerDeps => ioRecord[DEPS_KEY] as RealtimeServerDeps;

	const authMiddleware: Parameters<TypedSocketIOServer['use']>[0] = async (socket, next) => {
		try {
			const currentDeps = getDeps();
			const origin = socket.handshake.headers.origin;
			if (origin && currentDeps.allowedOrigins && currentDeps.allowedOrigins.length > 0) {
				if (!currentDeps.allowedOrigins.includes(origin)) {
					return next(new Error('FORBIDDEN_ORIGIN'));
				}
			}

			const token = parseCookieValue(
				socket.handshake.headers.cookie,
				currentDeps.sessionCookieName
			);
			if (!token) {
				return next(new Error('UNAUTHORIZED'));
			}
			const user = await currentDeps.resolveSessionUser(token);
			if (!user) {
				return next(new Error('UNAUTHORIZED'));
			}
			socket.data.user = user;
			return next();
		} catch (err) {
			return next(err instanceof Error ? err : new Error('AUTH_ERROR'));
		}
	};

	(globalThis as Record<symbol, unknown>)[AUTH_FN_KEY] = authMiddleware;

	if (ioRecord[BOUND_KEY]) return;
	ioRecord[BOUND_KEY] = true;

	// If Vite dev gate middleware is already registered, it delegates directly to AUTH_FN_KEY
	if (!ioRecord[GATE_KEY]) {
		io.use(authMiddleware);
	}

	io.on('connection', (socket) => {
		const user = socket.data.user;
		if (!user) {
			socket.disconnect(true);
			return;
		}

		const isSessionExpired = (): boolean =>
			typeof user.expiresAtMs === 'number' && user.expiresAtMs <= Date.now();

		socket.join(userRoom(user.id));
		if (user.sessionId) {
			socket.join(sessionRoom(user.sessionId));
		}

		socket.on('chat:join', async (rideId, ack) => {
			try {
				if (isSessionExpired()) {
					socket.disconnect(true);
					ack?.({ ok: false, error: 'Session expired', errorCode: 'UNAUTHORIZED' });
					return;
				}
				if (typeof rideId !== 'string' || !rideId.trim()) {
					ack?.({ ok: false, error: 'INVALID_RIDE', errorCode: 'INVALID_RIDE' });
					return;
				}
				const ride = await getDeps().loadRide(rideId);
				if (!ride) {
					ack?.({ ok: false, error: 'RIDE_NOT_FOUND', errorCode: 'RIDE_NOT_FOUND' });
					return;
				}
				assertCanAccessRideChat(ride, user.id);

				await socket.join(rideRoom(rideId));
				const onlineUserIds = getOnlineUserIdsInRide(io, rideId);
				realtimeHub.publishPresence(rideId);
				ack?.({ ok: true, onlineUserIds });
			} catch (err) {
				const errorCode = err instanceof DomainError ? err.code : 'CHAT_JOIN_FAILED';
				const message =
					err instanceof DomainError ? err.message : 'Unable to join ride chat';
				ack?.({ ok: false, error: message, errorCode });
			}
		});

		socket.on('chat:leave', async (rideId) => {
			if (typeof rideId !== 'string' || !rideId.trim()) return;
			await socket.leave(rideRoom(rideId));
			realtimeHub.publishPresence(rideId);
		});

		socket.on('chat:send', async (payload, ack) => {
			try {
				if (isSessionExpired()) {
					socket.disconnect(true);
					ack?.({ ok: false, error: 'Session expired', errorCode: 'UNAUTHORIZED' });
					return;
				}
				if (!payload || typeof payload.rideId !== 'string') {
					ack?.({ ok: false, error: 'Invalid payload', errorCode: 'INVALID_PAYLOAD' });
					return;
				}

				const currentDeps = getDeps();
				const ride = await currentDeps.loadRide(payload.rideId);
				if (!ride) {
					ack?.({ ok: false, error: 'Ride not found', errorCode: 'RIDE_NOT_FOUND' });
					return;
				}

				assertCanSendRideMessage(ride, user.id);
				const content = validateMessageContent(payload.content);
				const clientId =
					typeof payload.clientId === 'string' &&
					payload.clientId.trim().length > 0 &&
					payload.clientId.length <= 64
						? payload.clientId.trim()
						: undefined;

				const { _deduplicated, ...saved } = await currentDeps.saveRideMessage({
					rideId: payload.rideId,
					senderId: user.id,
					senderName: user.name,
					senderRole: resolveSenderRole(ride, user.id),
					content,
					...(clientId ? { clientId } : {})
				});

				const participants = getRideChatParticipantIds(ride);
				if (!_deduplicated) {
					realtimeHub.publishMessage(payload.rideId, saved, participants);
					realtimeHub.publishRead(
						payload.rideId,
						{ rideId: payload.rideId, userId: user.id, readAt: saved.createdAt },
						participants
					);
				}
				ack?.({ ok: true, message: saved });

				// Notify only recipients who are NOT actively viewing this ride's chat right now
				if (!_deduplicated) {
					const offlineRecipients = participants.filter(
						(uid) => uid !== user.id && !realtimeHub.isUserOnlineInRide(payload.rideId, uid)
					);
					if (offlineRecipients.length > 0) {
						void currentDeps
							.notifyChatMessage({
								recipientIds: offlineRecipients,
								senderName: user.name,
								rideId: payload.rideId,
								origin: ride.origin,
								destination: ride.destination,
								content
							})
							.catch(() => {});
					}
				}
			} catch (err) {
				const errorCode = err instanceof DomainError ? err.code : 'CHAT_SEND_FAILED';
				const message =
					err instanceof DomainError ? err.message : 'Message could not be sent.';
				ack?.({ ok: false, error: message, errorCode });
			}
		});

		socket.on('chat:typing', async (payload) => {
			try {
				if (isSessionExpired()) {
					socket.disconnect(true);
					return;
				}
				if (!payload || typeof payload.rideId !== 'string') return;
				const ride = await getDeps().loadRide(payload.rideId);
				if (!ride) return;
				assertCanSendRideMessage(ride, user.id);

				const participants = getRideChatParticipantIds(ride);
				realtimeHub.publishTyping(
					payload.rideId,
					{
						rideId: payload.rideId,
						userId: user.id,
						userName: user.name,
						isTyping: Boolean(payload.isTyping)
					},
					participants,
					socket.id
				);
			} catch {
				// Ignore unauthorized typing events
			}
		});

		socket.on('chat:read', async (payload, ack) => {
			try {
				if (isSessionExpired()) {
					socket.disconnect(true);
					ack?.({ ok: false, error: 'Session expired' });
					return;
				}
				if (!payload || typeof payload.rideId !== 'string') {
					ack?.({ ok: false, error: 'Invalid ride' });
					return;
				}

				const currentDeps = getDeps();
				const ride = await currentDeps.loadRide(payload.rideId);
				if (!ride) {
					ack?.({ ok: false, error: 'Ride not found' });
					return;
				}
				assertCanAccessRideChat(ride, user.id);

				const readAt = await currentDeps.markRideAsRead(user.id, payload.rideId);
				const participants = getRideChatParticipantIds(ride);
				realtimeHub.publishRead(
					payload.rideId,
					{ rideId: payload.rideId, userId: user.id, readAt },
					participants
				);
				ack?.({ ok: true, readAt });
			} catch {
				ack?.({ ok: false, error: 'Unable to mark read' });
			}
		});

		socket.on('disconnecting', () => {
			for (const room of socket.rooms) {
				if (room.startsWith('ride:')) {
					const rideId = room.slice('ride:'.length);
					realtimeHub.publishPresence(rideId, socket.id);
				}
			}
		});
	});
}
