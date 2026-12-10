import { json, error } from '@sveltejs/kit';
import { deleteNotification } from '$lib/server/notifications/repository';
import type { RequestHandler } from './$types';

export const DELETE: RequestHandler = async ({ locals, params }) => {
	if (!locals.user) {
		throw error(401, 'Authentication required');
	}

	const result = await deleteNotification(locals.user.id, params.id);
	return json(result);
};
