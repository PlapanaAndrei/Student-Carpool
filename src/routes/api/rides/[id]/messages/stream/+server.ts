import { json, error } from '@sveltejs/kit';
import { assertCanAccessRideChat } from '$lib/domain/chat';
import { DomainError } from '$lib/domain/types';
import { loadRide } from '$lib/server/rideRepository';
import { listRideMessages } from '$lib/server/chat/repository';
import { rideChatBroker } from '$lib/server/chat/broker';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, url, request, locals }) => {
	if (!locals.user) {
		throw error(401, 'Authentication required');
	}

	const ride = await loadRide(params.id);
	if (!ride) {
		throw error(404, 'Ride not found');
	}

	try {
		assertCanAccessRideChat(ride, locals.user.id);
	} catch (e) {
		if (e instanceof DomainError) {
			return json({ error: e.code, message: e.message }, { status: 403 });
		}
		throw e;
	}

	const afterId = request.headers.get('last-event-id') || url.searchParams.get('after');
	const catchUp = afterId ? await listRideMessages(params.id, afterId) : [];

	const stream = rideChatBroker.createRideStream(params.id, locals.user.id, request.signal, catchUp);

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
