import type { Handle } from '@sveltejs/kit';
import { findUserById } from '$lib/server/users';

export const handle: Handle = async ({ event, resolve }) => {
	const sessionUid = event.cookies.get('sc_session_uid');
	event.locals.user = sessionUid ? ((await findUserById(sessionUid)) ?? undefined) : undefined;
	return resolve(event);
};
