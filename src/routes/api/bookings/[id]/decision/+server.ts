import { json, error } from '@sveltejs/kit';
import { db } from '$lib/server/db';
import { booking } from '$lib/server/db/schema.carpool';
import { respondToBooking, type Decision } from '$lib/domain/bookingDecision';
import { DomainError } from '$lib/domain/types';
import { loadRide } from '$lib/server/rideRepository';
import { rideChatBroker } from '$lib/server/chat/broker';
import { notifyBookingDecision } from '$lib/server/notifications/triggers';
import { markBookingNotificationActioned } from '$lib/server/notifications/repository';
import { eq } from 'drizzle-orm';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, request, locals }) => {
	if (!locals.user) {
		throw error(401, 'Authentication required');
	}

	const body = await request.json().catch(() => null);
	if (!body || (body.decision !== 'accept' && body.decision !== 'reject')) {
		throw error(400, "Field 'decision' is required and must be either 'accept' or 'reject'");
	}

	const bookingId = params.id;
	const [targetBooking] = await db.select().from(booking).where(eq(booking.id, bookingId));
	if (!targetBooking) {
		throw error(404, 'Booking not found');
	}

	const currentRide = await loadRide(targetBooking.rideId);
	if (!currentRide) {
		throw error(404, 'Associated ride not found');
	}

	try {
		respondToBooking(
			currentRide,
			locals.user.id,
			targetBooking.passengerId,
			body.decision as Decision
		);
	} catch (e) {
		if (e instanceof DomainError) {
			return json({ error: e.code, message: e.message }, { status: 409 });
		}
		throw e;
	}

	const newStatus = body.decision === 'accept' ? 'accepted' : 'rejected';
	const [updated] = await db
		.update(booking)
		.set({ status: newStatus })
		.where(eq(booking.id, bookingId))
		.returning();

	if (!updated) {
		throw error(404, 'Booking could not be updated');
	}

	if (newStatus === 'rejected') {
		rideChatBroker.disconnectUserFromRide(targetBooking.rideId, targetBooking.passengerId);
	}

	rideChatBroker.publishBookingUpdated(
		{
			rideId: targetBooking.rideId,
			bookingId: updated.id,
			action: newStatus,
			passengerId: targetBooking.passengerId
		},
		[currentRide.driverId, targetBooking.passengerId]
	);

	await Promise.all([
		notifyBookingDecision({
			passengerId: targetBooking.passengerId,
			driverName: locals.user.name,
			rideId: targetBooking.rideId,
			origin: currentRide.origin,
			destination: currentRide.destination,
			decision: newStatus
		}),
		markBookingNotificationActioned(locals.user.id, updated.id, newStatus)
	]);

	return json(updated, { status: 200 });
};
