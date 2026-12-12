import { io, type Socket } from 'socket.io-client';
import type {
	ClientToServerEvents,
	JoinRideAck,
	MarkReadAck,
	SendMessageAck,
	ServerToClientEvents
} from '$lib/domain/realtime';

type TypedClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;
type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

class RealtimeClient {
	status = $state<ConnectionStatus>('disconnected');
	connectCount = $state(0);
	reconnectCount = $state(0);
	private socket: TypedClientSocket | null = null;
	private currentUserId: string | null = null;
	private hasConnectedOnce = false;
	private reconnectAttemptHandler: (() => void) | null = null;
	private joinedRides = new Set<string>();
	private listeners = new Map<keyof ServerToClientEvents, Set<(...args: any[]) => void>>();

	connect(userId: string): void {
		if (typeof window === 'undefined') return;
		if (this.socket && this.currentUserId === userId) {
			if (!this.socket.connected) this.socket.connect();
			return;
		}

		// Preserve early joinRide() registrations when transitioning from uninitialized -> logged in;
		// only clear joinedRides when switching between two distinct accounts.
		const preserveRides = this.currentUserId === null;
		this.teardownSocket(!preserveRides);
		this.currentUserId = userId;
		this.hasConnectedOnce = false;
		this.status = 'connecting';

		const socket: TypedClientSocket = io({
			path: '/socket.io',
			transports: ['websocket', 'polling'],
			withCredentials: true,
			reconnection: true,
			reconnectionAttempts: Infinity,
			reconnectionDelay: 1000,
			reconnectionDelayMax: 10000
		});

		this.socket = socket;

		socket.on('connect', () => {
			this.status = 'connected';
			this.connectCount += 1;
			if (this.hasConnectedOnce) {
				this.reconnectCount += 1;
			}
			this.hasConnectedOnce = true;

			// Automatically rejoin all active ride rooms after initial connect or reconnect
			for (const rideId of Array.from(this.joinedRides)) {
				socket.emit('chat:join', rideId, (ack) => {
					if (
						ack &&
						!ack.ok &&
						(ack.errorCode === 'RIDE_NOT_FOUND' ||
							ack.errorCode === 'CHAT_ACCESS_DENIED' ||
							ack.error === 'RIDE_NOT_FOUND')
					) {
						this.joinedRides.delete(rideId);
					}
				});
			}
		});

		socket.on('disconnect', () => {
			this.status = this.currentUserId ? 'reconnecting' : 'disconnected';
		});

		const onReconnectAttempt = () => {
			this.status = 'reconnecting';
		};
		this.reconnectAttemptHandler = onReconnectAttempt;
		socket.io.on('reconnect_attempt', onReconnectAttempt);

		socket.on('connect_error', (err) => {
			if (err?.message === 'UNAUTHORIZED' || err?.message === 'FORBIDDEN_ORIGIN') {
				// Stop infinite reconnect hammering once session has expired or been revoked
				this.teardownSocket(true);
				return;
			}
			this.status = this.currentUserId ? 'reconnecting' : 'disconnected';
		});

		// Attach any already-registered event listeners
		for (const [event, set] of this.listeners.entries()) {
			for (const fn of set) {
				socket.on(event, fn as never);
			}
		}
	}

	private teardownSocket(clearRides: boolean): void {
		this.currentUserId = null;
		this.hasConnectedOnce = false;
		if (clearRides) {
			this.joinedRides.clear();
		}
		if (this.socket) {
			if (this.reconnectAttemptHandler) {
				this.socket.io.off('reconnect_attempt', this.reconnectAttemptHandler);
				this.reconnectAttemptHandler = null;
			}
			this.socket.removeAllListeners();
			this.socket.disconnect();
			this.socket = null;
		}
		this.status = 'disconnected';
	}

	disconnect(): void {
		this.teardownSocket(true);
	}

	on<E extends keyof ServerToClientEvents>(
		event: E,
		handler: ServerToClientEvents[E]
	): () => void {
		let set = this.listeners.get(event);
		if (!set) {
			set = new Set();
			this.listeners.set(event, set);
		}
		set.add(handler as (...args: any[]) => void);
		this.socket?.on(event, handler as never);

		return () => {
			set?.delete(handler as (...args: any[]) => void);
			this.socket?.off(event, handler as never);
		};
	}

	async joinRide(rideId: string): Promise<JoinRideAck> {
		this.joinedRides.add(rideId);
		const sock = this.socket;
		if (!sock || !sock.connected) {
			return { ok: true };
		}
		try {
			const ack = await sock.timeout(6000).emitWithAck('chat:join', rideId);
			if (
				!ack.ok &&
				(ack.errorCode === 'RIDE_NOT_FOUND' ||
					ack.errorCode === 'CHAT_ACCESS_DENIED' ||
					ack.error === 'RIDE_NOT_FOUND')
			) {
				this.joinedRides.delete(rideId);
			}
			return ack;
		} catch {
			return { ok: false, error: 'Join timed out', errorCode: 'TIMEOUT' };
		}
	}

	leaveRide(rideId: string): void {
		this.joinedRides.delete(rideId);
		if (this.socket?.connected) {
			this.socket.emit('chat:leave', rideId);
		}
	}

	async sendMessage(
		rideId: string,
		content: string,
		clientId: string
	): Promise<SendMessageAck> {
		const sock = this.socket;
		if (sock?.connected) {
			try {
				return await sock
					.timeout(8000)
					.emitWithAck('chat:send', { rideId, content, clientId });
			} catch {
				return { ok: false, error: 'Timeout', errorCode: 'TIMEOUT' };
			}
		}

		// Automatic HTTP fallback if WebSocket is momentarily reconnecting
		try {
			const res = await fetch(`/api/rides/${encodeURIComponent(rideId)}/messages`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ content, clientId })
			});
			const body = await res.json().catch(() => ({}));
			if (!res.ok) {
				return {
					ok: false,
					error: body.message || 'Send failed',
					errorCode: body.error || (res.status === 404 ? 'RIDE_NOT_FOUND' : res.status === 403 ? 'CHAT_CLOSED' : 'CHAT_SEND_FAILED')
				};
			}
			return { ok: true, message: body.message };
		} catch {
			return { ok: false, error: 'Network error', errorCode: 'NETWORK_ERROR' };
		}
	}

	sendTyping(rideId: string, isTyping: boolean): void {
		if (this.socket?.connected) {
			this.socket.emit('chat:typing', { rideId, isTyping });
		}
	}

	async markRead(rideId: string): Promise<MarkReadAck> {
		const sock = this.socket;
		if (sock?.connected) {
			try {
				return await sock.timeout(5000).emitWithAck('chat:read', { rideId });
			} catch {
				return { ok: false };
			}
		}

		try {
			const res = await fetch(`/api/rides/${encodeURIComponent(rideId)}/messages/read`, {
				method: 'POST'
			});
			return res.ok ? { ok: true, ...(await res.json()) } : { ok: false };
		} catch {
			return { ok: false };
		}
	}
}

export const realtime = new RealtimeClient();
