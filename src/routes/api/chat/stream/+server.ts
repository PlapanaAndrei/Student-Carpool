import { error } from '@sveltejs/kit';
import { rideChatBroker } from '$lib/server/chat/broker';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) {
		throw error(401, 'Authentication required');
	}

	const stream = rideChatBroker.createUserStream(locals.user.id, request.signal);

	return new Response(stream, {
		status: 200,
		headers: {
			'Content-Type': 'text/event-stream',
			'Cache-Control': 'no-cache, no-transform',
			Connection: 'keep-alive',
			'X-Accel-Buffering': 'no'
		}
	});
};
