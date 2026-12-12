import { getSessionContext, SESSION_COOKIE_NAME } from '$lib/server/auth';
import { markRideAsRead, saveRideMessage } from '$lib/server/chat/repository';
import { notifyChatMessage } from '$lib/server/notifications/triggers';
import { loadRide } from '$lib/server/rideRepository';
import type { TypedSocketIOServer } from './hub';
import { wireRealtimeServer } from './socketServer';

const RAW_IO_KEY = Symbol.for('studentcarpool.rawSocketIo');
const g = globalThis as Record<symbol, unknown>;

export function bindSocketServerIfReady(): void {
	const io = g[RAW_IO_KEY] as TypedSocketIOServer | undefined;
	if (!io) return;

	wireRealtimeServer(io, {
		sessionCookieName: SESSION_COOKIE_NAME,
		resolveSessionUser: async (token) => {
			const ctx = await getSessionContext(token);
			return ctx
				? { id: ctx.user.id, name: ctx.user.name, email: ctx.user.email }
				: null;
		},
		loadRide,
		saveRideMessage,
		markRideAsRead,
		notifyChatMessage
	});
}
