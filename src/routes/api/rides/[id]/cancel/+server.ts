import { json, error } from '@sveltejs/kit';
import { db } from '$lib/server/db';
import { booking } from '$lib/server/db/schema.carpool';
import { cancelBooking } from '$lib/domain/booking';
import { DomainError } from '$lib/domain/types';
import { loadRide } from '$lib/server/rideRepository';
import { realtimeHub } from '$lib/server/realtime/hub';
import { notifyBookingCancelled } from '$lib/server/notifications/triggers';
import { markBookingNotificationActioned } from '$lib/server/notifications/repository';
import { eq, and, inArray } from 'drizzle-orm';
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
		cancelBooking(current, locals.user.id);
	} catch (e) {
		if (e instanceof DomainError) {
			return json({ error: e.code, message: e.message }, { status: 409 });
		}
		throw e;
	}

	const [updated] = await db
		.update(booking)
		.set({ status: 'cancelled' })
		.where(
			and(
				eq(booking.rideId, params.id),
				eq(booking.passengerId, locals.user.id),
				inArray(booking.status, ['pending', 'accepted'])
			)
		)
		.returning();

	if (!updated) {
		throw error(404, 'Booking not found');
	}

	realtimeHub.disconnectUserFromRide(params.id, locals.user.id);
	realtimeHub.publishBookingUpdated(
		{
			rideId: params.id,
			bookingId: updated.id,
			action: 'cancelled',
			passengerId: locals.user.id
		},
		[current.driverId, locals.user.id]
	);

	await Promise.all([
		notifyBookingCancelled({
			driverId: current.driverId,
			passengerName: locals.user.name,
			rideId: params.id,
			origin: current.origin,
			destination: current.destination
		}),
		markBookingNotificationActioned(current.driverId, updated.id, 'cancelled', params.id)
	]);

	return json(updated, { status: 200 });
};
