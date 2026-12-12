import { env } from '$env/dynamic/private';
import { getSessionContext, SESSION_COOKIE_NAME } from '$lib/server/auth';
import { markRideAsRead, saveRideMessage } from '$lib/server/chat/repository';
import { notifyChatMessage } from '$lib/server/notifications/triggers';
import { loadRide } from '$lib/server/rideRepository';
import type { TypedSocketIOServer } from './hub';
import { wireRealtimeServer } from './socketServer';

const RAW_IO_KEY = Symbol.for('studentcarpool.rawSocketIo');
const g = globalThis as Record<symbol, unknown>;

let lastBoundIo: TypedSocketIOServer | null = null;

export function bindSocketServerIfReady(): void {
	const io = g[RAW_IO_KEY] as TypedSocketIOServer | undefined;
	if (!io || io === lastBoundIo) return;
	lastBoundIo = io;

	const allowedOrigins = [env.ORIGIN, env.APP_ORIGIN]
		.filter((v): v is string => Boolean(v && v.trim()))
		.map((v) => v.trim().replace(/\/$/, ''));

	wireRealtimeServer(io, {
		sessionCookieName: SESSION_COOKIE_NAME,
		...(allowedOrigins.length > 0 ? { allowedOrigins } : {}),
		resolveSessionUser: async (token) => {
			const ctx = await getSessionContext(token);
			return ctx
				? {
						id: ctx.user.id,
						name: ctx.user.name,
						email: ctx.user.email,
						sessionId: ctx.sessionId,
						expiresAtMs: ctx.expiresAtMs
					}
				: null;
		},
		loadRide,
		saveRideMessage,
		markRideAsRead,
		notifyChatMessage
	});
}
