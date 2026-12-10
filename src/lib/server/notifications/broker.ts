import type { NotificationItem } from '$lib/domain/notifications';

type Subscriber = {
	send: (chunk: Uint8Array) => boolean;
	close: () => void;
};

const encoder = new TextEncoder();
const HEARTBEAT_MS = 25_000;
const pingChunk = encoder.encode(': ping\n\n');

export function formatNotificationSse(event: string, data: unknown, id?: string): Uint8Array {
	const idLine = id ? `id: ${id}\n` : '';
	return encoder.encode(`${idLine}event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

export class NotificationBroker {
	private channels = new Map<string, Set<Subscriber>>();

	createStream(
		userId: string,
		signal: AbortSignal,
		heartbeatMs: number = HEARTBEAT_MS
	): ReadableStream<Uint8Array> {
		let closed = false;
		let heartbeat: ReturnType<typeof setInterval> | null = null;
		let subscriber: Subscriber | null = null;
		let streamController: ReadableStreamDefaultController<Uint8Array> | null = null;

		const cleanup = () => {
			if (closed) return;
			closed = true;
			if (heartbeat) {
				clearInterval(heartbeat);
				heartbeat = null;
			}
			signal.removeEventListener('abort', cleanup);
			if (subscriber) {
				const subs = this.channels.get(userId);
				if (subs) {
					subs.delete(subscriber);
					if (subs.size === 0) this.channels.delete(userId);
				}
				subscriber = null;
			}
			if (streamController) {
				try {
					streamController.close();
				} catch {
					// Already closed
				}
				streamController = null;
			}
		};

		const safeEnqueue = (chunk: Uint8Array): boolean => {
			if (closed || !streamController) return false;
			try {
				streamController.enqueue(chunk);
				return true;
			} catch {
				cleanup();
				return false;
			}
		};

		return new ReadableStream<Uint8Array>({
			start: (controller) => {
				streamController = controller;
				if (signal.aborted) {
					cleanup();
					return;
				}

				safeEnqueue(encoder.encode('retry: 3000\nevent: connected\ndata: {"ok":true}\n\n'));

				subscriber = {
					send: safeEnqueue,
					close: cleanup
				};

				let subs = this.channels.get(userId);
				if (!subs) {
					subs = new Set();
					this.channels.set(userId, subs);
				}
				subs.add(subscriber);

				signal.addEventListener('abort', cleanup, { once: true });
				heartbeat = setInterval(() => {
					safeEnqueue(pingChunk);
				}, heartbeatMs);
			},
			cancel: () => {
				cleanup();
			}
		});
	}

	publishCreated(
		userId: string,
		notification: NotificationItem,
		unreadCount: number,
		silent = false
	): void {
		this.broadcast(
			userId,
			formatNotificationSse('notification', { notification, unreadCount, silent }, notification.id)
		);
	}

	publishCount(userId: string, unreadCount: number): void {
		this.broadcast(userId, formatNotificationSse('count', { unreadCount }));
	}

	getSubscriberCount(userId: string): number {
		return this.channels.get(userId)?.size ?? 0;
	}

	private broadcast(userId: string, chunk: Uint8Array): void {
		const subs = this.channels.get(userId);
		if (!subs || subs.size === 0) return;
		for (const sub of Array.from(subs)) {
			if (!sub.send(chunk)) {
				sub.close();
			}
		}
	}
}

const BROKER_KEY = Symbol.for('studentcarpool.notificationBroker');
const globalForBroker = globalThis as unknown as Record<symbol, NotificationBroker | undefined>;

export const notificationBroker: NotificationBroker =
	globalForBroker[BROKER_KEY] ?? (globalForBroker[BROKER_KEY] = new NotificationBroker());
