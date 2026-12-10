import type { ChatReadEvent, ChatTypingEvent, RideChatMessage } from '$lib/domain/chat';

export interface BookingUpdateEvent {
	rideId: string;
	bookingId?: string;
	action: 'booked' | 'cancelled' | 'accepted' | 'rejected';
	passengerId: string;
}

type Subscriber = {
	userId: string;
	send: (chunk: Uint8Array) => boolean;
	close: () => void;
};

const encoder = new TextEncoder();
const HEARTBEAT_MS = 25_000;
const pingChunk = encoder.encode(': ping\n\n');

function formatSseEvent(event: string, payload: unknown, id?: string): Uint8Array {
	const idLine = id ? `id: ${id}\n` : '';
	return encoder.encode(`${idLine}event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
}

class RideChatBroker {
	private rideChannels = new Map<string, Set<Subscriber>>();
	private userChannels = new Map<string, Set<Subscriber>>();

	private broadcast(map: Map<string, Set<Subscriber>>, key: string, chunk: Uint8Array, excludeUserId?: string): void {
		const subs = map.get(key);
		if (!subs || subs.size === 0) return;

		for (const sub of Array.from(subs)) {
			if (excludeUserId && sub.userId === excludeUserId) continue;
			const ok = sub.send(chunk);
			if (!ok) {
				sub.close();
			}
		}
	}

	publishMessage(rideId: string, msg: RideChatMessage, participantUserIds: string[] = []): void {
		const chunk = formatSseEvent('message', msg, msg.id);
		this.broadcast(this.rideChannels, rideId, chunk);

		for (const uid of new Set(participantUserIds)) {
			this.broadcast(this.userChannels, uid, chunk);
		}
	}

	publishTyping(rideId: string, event: ChatTypingEvent, participantUserIds: string[] = []): void {
		const chunk = formatSseEvent('typing', event);
		this.broadcast(this.rideChannels, rideId, chunk, event.userId);

		for (const uid of new Set(participantUserIds)) {
			if (uid !== event.userId) {
				this.broadcast(this.userChannels, uid, chunk);
			}
		}
	}

	publishRead(rideId: string, event: ChatReadEvent, participantUserIds: string[] = []): void {
		const chunk = formatSseEvent('read', event);
		this.broadcast(this.rideChannels, rideId, chunk);

		for (const uid of new Set(participantUserIds)) {
			this.broadcast(this.userChannels, uid, chunk);
		}
	}

	publishBookingUpdated(event: BookingUpdateEvent, notifyUserIds: string[]): void {
		const chunk = formatSseEvent('booking_updated', event);
		for (const uid of new Set(notifyUserIds)) {
			this.broadcast(this.userChannels, uid, chunk);
		}
	}

	disconnectUserFromRide(rideId: string, userId: string): void {
		const subs = this.rideChannels.get(rideId);
		if (!subs) return;

		for (const sub of Array.from(subs)) {
			if (sub.userId === userId) {
				sub.close();
			}
		}
	}

	getSubscriberCount(rideId: string): number {
		return this.rideChannels.get(rideId)?.size ?? 0;
	}

	getUserSubscriberCount(userId: string): number {
		return this.userChannels.get(userId)?.size ?? 0;
	}

	private createChannelStream(
		map: Map<string, Set<Subscriber>>,
		channelKey: string,
		userId: string,
		signal: AbortSignal,
		catchUpMessages: RideChatMessage[] = [],
		heartbeatMs: number = HEARTBEAT_MS
	): ReadableStream<Uint8Array> {
		let closed = false;
		let heartbeat: ReturnType<typeof setInterval> | null = null;
		let subscriber: Subscriber | null = null;

		let cleanup = () => {};

		return new ReadableStream<Uint8Array>({
			start: (controller) => {
				cleanup = () => {
					if (closed) return;
					closed = true;

					if (heartbeat) {
						clearInterval(heartbeat);
						heartbeat = null;
					}

					signal.removeEventListener('abort', cleanup);

					if (subscriber) {
						const set = map.get(channelKey);
						if (set) {
							set.delete(subscriber);
							if (set.size === 0) {
								map.delete(channelKey);
							}
						}
						subscriber = null;
					}

					try {
						controller.close();
					} catch {
						// Stream controller may already be closed
					}
				};

				const safeEnqueue = (chunk: Uint8Array): boolean => {
					if (closed) return false;
					try {
						controller.enqueue(chunk);
						return true;
					} catch {
						cleanup();
						return false;
					}
				};

				if (signal.aborted) {
					cleanup();
					return;
				}

				if (!safeEnqueue(encoder.encode('retry: 3000\nevent: connected\ndata: {"ok":true}\n\n'))) {
					return;
				}

				for (const msg of catchUpMessages) {
					if (!safeEnqueue(formatSseEvent('message', msg, msg.id))) {
						return;
					}
				}

				subscriber = {
					userId,
					send: safeEnqueue,
					close: cleanup
				};

				let set = map.get(channelKey);
				if (!set) {
					set = new Set<Subscriber>();
					map.set(channelKey, set);
				}
				set.add(subscriber);

				signal.addEventListener('abort', cleanup, { once: true });

				if (heartbeatMs > 0) {
					heartbeat = setInterval(() => {
						safeEnqueue(pingChunk);
					}, heartbeatMs);
				}
			},
			cancel: () => {
				cleanup();
			}
		});
	}

	createRideStream(
		rideId: string,
		userId: string,
		signal: AbortSignal,
		catchUpMessages: RideChatMessage[] = [],
		heartbeatMs: number = HEARTBEAT_MS
	): ReadableStream<Uint8Array> {
		return this.createChannelStream(
			this.rideChannels,
			rideId,
			userId,
			signal,
			catchUpMessages,
			heartbeatMs
		);
	}

	createUserStream(
		userId: string,
		signal: AbortSignal,
		heartbeatMs: number = HEARTBEAT_MS
	): ReadableStream<Uint8Array> {
		return this.createChannelStream(
			this.userChannels,
			userId,
			userId,
			signal,
			[],
			heartbeatMs
		);
	}
}

const BROKER_KEY = Symbol.for('studentcarpool.chatBroker');
const g = globalThis as Record<symbol, unknown>;

export const rideChatBroker: RideChatBroker =
	(g[BROKER_KEY] as RideChatBroker | undefined) ??
	((g[BROKER_KEY] = new RideChatBroker()) as RideChatBroker);
