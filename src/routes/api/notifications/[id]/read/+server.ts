import { json, error } from '@sveltejs/kit';
import { markNotificationRead } from '$lib/server/notifications/repository';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals, params }) => {
	if (!locals.user) {
		throw error(401, 'Authentication required');
	}

	const result = await markNotificationRead(locals.user.id, params.id);
	return json(result);
};
