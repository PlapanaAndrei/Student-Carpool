import { json, error } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { booking, ride } from '$lib/server/db/schema.carpool';
import { respondToBooking, type Decision } from '$lib/domain/bookingDecision';
import { DomainError, type Ride } from '$lib/domain/types';
import { realtimeHub } from '$lib/server/realtime/hub';
import { notifyBookingDecision } from '$lib/server/notifications/triggers';
import { markBookingNotificationActioned } from '$lib/server/notifications/repository';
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
	const driverId = locals.user.id;
	const driverName = locals.user.name;
	const decision = body.decision as Decision;
	const newStatus = decision === 'accept' ? 'accepted' : 'rejected';

	let result: {
		updated: typeof booking.$inferSelect;
		rideId: string;
		driverId: string;
		passengerId: string;
		origin: string;
		destination: string;
	};

	try {
		result = await db.transaction(async (tx) => {
			const [targetBooking] = await tx
				.select()
				.from(booking)
				.where(eq(booking.id, bookingId))
				.limit(1);

			if (!targetBooking) {
				throw new DomainError('BOOKING_NOT_FOUND', 'Booking not found');
			}

			// Lock the ride row so concurrent accept/edit calls cannot exceed totalSeats
			const [lockedRide] = await tx
				.select()
				.from(ride)
				.where(eq(ride.id, targetBooking.rideId))
				.for('update');

			if (!lockedRide) {
				throw new DomainError('RIDE_NOT_FOUND', 'Associated ride not found');
			}

			const existingBookings = await tx
				.select({
					id: booking.id,
					passengerId: booking.passengerId,
					status: booking.status
				})
				.from(booking)
				.where(eq(booking.rideId, lockedRide.id));

			const domainRide: Ride = {
				id: lockedRide.id,
				driverId: lockedRide.driverId,
				origin: lockedRide.origin,
				destination: lockedRide.destination,
				departureAt: lockedRide.departureAt,
				totalSeats: lockedRide.totalSeats,
				pricePerSeat: lockedRide.pricePerSeat,
				status: lockedRide.status,
				bookings: existingBookings
			};

			respondToBooking(domainRide, driverId, targetBooking.id, decision);

			const [updated] = await tx
				.update(booking)
				.set({ status: newStatus })
				.where(and(eq(booking.id, bookingId), eq(booking.status, 'pending')))
				.returning();

			if (!updated) {
				throw new DomainError('BOOKING_ALREADY_PROCESSED', 'Booking has already been processed.');
			}

			return {
				updated,
				rideId: lockedRide.id,
				driverId: lockedRide.driverId,
				passengerId: targetBooking.passengerId,
				origin: lockedRide.origin,
				destination: lockedRide.destination
			};
		});
	} catch (e) {
		if (e instanceof DomainError) {
			if (e.code === 'BOOKING_NOT_FOUND' || e.code === 'RIDE_NOT_FOUND') {
				throw error(404, e.message);
			}
			const status = e.code === 'NOT_DRIVER' ? 403 : 409;
			return json({ error: e.code, message: e.message }, { status });
		}
		throw e;
	}

	if (newStatus === 'rejected') {
		realtimeHub.disconnectUserFromRide(result.rideId, result.passengerId);
	}

	await Promise.all([
		notifyBookingDecision({
			passengerId: result.passengerId,
			driverName,
			rideId: result.rideId,
			origin: result.origin,
			destination: result.destination,
			decision: newStatus
		}),
		markBookingNotificationActioned(driverId, result.updated.id, newStatus, result.rideId)
	]);

	realtimeHub.publishBookingUpdated(
		{
			rideId: result.rideId,
			bookingId: result.updated.id,
			action: newStatus,
			passengerId: result.passengerId
		},
		[result.driverId, result.passengerId]
	);

	return json(result.updated, { status: 200 });
};
