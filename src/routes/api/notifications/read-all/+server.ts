import { json, error } from '@sveltejs/kit';
import { markAllNotificationsRead } from '$lib/server/notifications/repository';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals }) => {
	if (!locals.user) {
		throw error(401, 'Authentication required');
	}

	const result = await markAllNotificationsRead(locals.user.id);
	return json(result);
};
