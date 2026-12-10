import type { Handle } from '@sveltejs/kit';
import { getSessionContext, SESSION_COOKIE_NAME } from '$lib/server/auth';

export const handle: Handle = async ({ event, resolve }) => {
	const token = event.cookies.get(SESSION_COOKIE_NAME);
	if (token) {
		const ctx = await getSessionContext(token);
		event.locals.user = ctx?.user;
		event.locals.sessionId = ctx?.sessionId;
	} else {
		event.locals.user = undefined;
		event.locals.sessionId = undefined;
	}
	return resolve(event);
};
