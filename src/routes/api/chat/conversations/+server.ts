import { json, error } from '@sveltejs/kit';
import { getUserConversations } from '$lib/server/chat/conversations';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user) {
		throw error(401, 'Authentication required');
	}

	const data = await getUserConversations(locals.user.id);
	return json(data, { status: 200 });
};
