import { json, error } from '@sveltejs/kit';
import { assertCanAccessRideChat, getRideChatParticipantIds } from '$lib/domain/chat';
import { DomainError } from '$lib/domain/types';
import { loadRide } from '$lib/server/rideRepository';
import { markRideAsRead } from '$lib/server/chat/repository';
import { rideChatBroker } from '$lib/server/chat/broker';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, locals }) => {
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

	const readAt = await markRideAsRead(locals.user.id, params.id);
	const participants = getRideChatParticipantIds(ride);

	rideChatBroker.publishRead(
		params.id,
		{ rideId: params.id, userId: locals.user.id, readAt },
		participants
	);

	return json({ ok: true, readAt }, { status: 200 });
};
