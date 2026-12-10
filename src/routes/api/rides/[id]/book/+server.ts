import { json, error } from '@sveltejs/kit';
import { db } from '$lib/server/db';
import { booking } from '$lib/server/db/schema.carpool';
import { bookSeat } from '$lib/domain/booking';
import { DomainError } from '$lib/domain/types';
import { loadRide } from '$lib/server/rideRepository';
import { rideChatBroker } from '$lib/server/chat/broker';
import { notifyBookingRequested } from '$lib/server/notifications/triggers';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, locals }) => {
	if (!locals.user) {
		throw error(401, 'Authentication required');
	}

	const current = await loadRide(params.id);
	if (!current) {
		throw error(404, 'Ride not found');
	}

	try {
		bookSeat(current, locals.user.id);
	} catch (e) {
		if (e instanceof DomainError) {
			return json({ error: e.code, message: e.message }, { status: 409 });
		}
		throw e;
	}

	const [created] = await db
		.insert(booking)
		.values({ rideId: params.id, passengerId: locals.user.id, status: 'pending' })
		.returning();

	rideChatBroker.publishBookingUpdated(
		{
			rideId: params.id,
			bookingId: created.id,
			action: 'booked',
			passengerId: locals.user.id
		},
		[current.driverId, locals.user.id]
	);

	await notifyBookingRequested({
		driverId: current.driverId,
		passengerName: locals.user.name,
		rideId: params.id,
		bookingId: created.id,
		origin: current.origin,
		destination: current.destination
	});

	return json(created, { status: 201 });
};
