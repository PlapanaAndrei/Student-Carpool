import { building } from '$app/environment';
import type { Handle } from '@sveltejs/kit';
import { sequence } from '@sveltejs/kit/hooks';
import { paraglideMiddleware } from '$lib/paraglide/server';
import { getSessionContext, SESSION_COOKIE_NAME } from '$lib/server/auth';
import { startReminderScheduler } from '$lib/server/notifications/reminders';
import { bindSocketServerIfReady } from '$lib/server/realtime/bindSocketServer';

if (!building) {
	startReminderScheduler();
	bindSocketServerIfReady();
}

const handleParaglide: Handle = ({ event, resolve }) => {
	if (event.url.pathname.startsWith('/socket.io')) {
		return resolve(event);
	}
	return paraglideMiddleware(event.request, ({ locale }) => {
		return resolve(event, {
			transformPageChunk: ({ html }) => html.replace('%lang%', locale)
		});
	});
};

const handleSession: Handle = async ({ event, resolve }) => {
	bindSocketServerIfReady();

	const token = event.cookies.get(SESSION_COOKIE_NAME);
	if (token) {
		const ctx = await getSessionContext(token);
		if (ctx) {
			event.locals.user = ctx.user;
			event.locals.sessionId = ctx.sessionId;
		} else {
			event.cookies.delete(SESSION_COOKIE_NAME, { path: '/' });
			event.locals.user = undefined;
			event.locals.sessionId = undefined;
		}
	} else {
		event.locals.user = undefined;
		event.locals.sessionId = undefined;
	}
	return resolve(event);
};

export const handle = sequence(handleParaglide, handleSession);
