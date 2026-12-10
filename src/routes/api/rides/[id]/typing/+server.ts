import { json, error } from '@sveltejs/kit';
import { assertCanSendRideMessage, getRideChatParticipantIds } from '$lib/domain/chat';
import { DomainError } from '$lib/domain/types';
import { loadRide } from '$lib/server/rideRepository';
import { rideChatBroker } from '$lib/server/chat/broker';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, request, locals }) => {
	if (!locals.user) {
		throw error(401, 'Authentication required');
	}

	const ride = await loadRide(params.id);
	if (!ride) {
		throw error(404, 'Ride not found');
	}

	try {
		assertCanSendRideMessage(ride, locals.user.id);
	} catch (e) {
		if (e instanceof DomainError) {
			return json({ error: e.code, message: e.message }, { status: 403 });
		}
		throw e;
	}

	const body = await request.json().catch(() => null);
	const isTyping =
		body && typeof body === 'object' && typeof (body as { isTyping?: unknown }).isTyping === 'boolean'
			? (body as { isTyping: boolean }).isTyping
			: true;

	const participants = getRideChatParticipantIds(ride);
	rideChatBroker.publishTyping(
		params.id,
		{
			rideId: params.id,
			userId: locals.user.id,
			userName: locals.user.name,
			isTyping
		},
		participants
	);

	return json({ ok: true }, { status: 200 });
};
