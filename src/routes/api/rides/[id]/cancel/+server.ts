import { json, error } from '@sveltejs/kit';
import { eq, and, inArray } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { booking, ride } from '$lib/server/db/schema.carpool';
import { cancelBooking } from '$lib/domain/booking';
import { DomainError, type Ride } from '$lib/domain/types';
import { realtimeHub } from '$lib/server/realtime/hub';
import { notifyBookingCancelled } from '$lib/server/notifications/triggers';
import { markBookingNotificationActioned } from '$lib/server/notifications/repository';
import { consumeRateLimit } from '$lib/server/rateLimit';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, locals }) => {
	if (!locals.user) {
		throw error(401, 'Authentication required');
	}

	const rl = consumeRateLimit(`cancel:user:${locals.user.id}`, 20, 10 * 60_000);
	if (!rl.allowed) {
		return json(
			{
				error: 'RATE_LIMITED',
				message: 'Too many cancellation requests. Please try again shortly.',
				retryAfterSeconds: rl.retryAfterSeconds
			},
			{ status: 429 }
		);
	}

	const userId = locals.user.id;
	const userName = locals.user.name;

	let result: {
		updated: typeof booking.$inferSelect;
		driverId: string;
		origin: string;
		destination: string;
	};

	try {
		result = await db.transaction(async (tx) => {
			const [lockedRide] = await tx
				.select()
				.from(ride)
				.where(eq(ride.id, params.id))
				.for('update');

			if (!lockedRide) {
				throw new DomainError('RIDE_NOT_FOUND', 'Ride not found');
			}

			const existingBookings = await tx
				.select({
					id: booking.id,
					passengerId: booking.passengerId,
					status: booking.status
				})
				.from(booking)
				.where(eq(booking.rideId, params.id));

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

			cancelBooking(domainRide, userId);

			const [updated] = await tx
				.update(booking)
				.set({ status: 'cancelled' })
				.where(
					and(
						eq(booking.rideId, params.id),
						eq(booking.passengerId, userId),
						inArray(booking.status, ['pending', 'accepted'])
					)
				)
				.returning();

			if (!updated) {
				throw new DomainError('BOOKING_NOT_FOUND', 'Active booking not found');
			}

			return {
				updated,
				driverId: lockedRide.driverId,
				origin: lockedRide.origin,
				destination: lockedRide.destination
			};
		});
	} catch (e) {
		if (e instanceof DomainError) {
			if (e.code === 'RIDE_NOT_FOUND') {
				throw error(404, 'Ride not found');
			}
			return json({ error: e.code, message: e.message }, { status: 409 });
		}
		throw e;
	}

	realtimeHub.disconnectUserFromRide(params.id, userId);

	await Promise.all([
		notifyBookingCancelled({
			driverId: result.driverId,
			passengerName: userName,
			rideId: params.id,
			origin: result.origin,
			destination: result.destination
		}),
		markBookingNotificationActioned(result.driverId, result.updated.id, 'cancelled', params.id)
	]);

	realtimeHub.publishBookingUpdated(
		{
			rideId: params.id,
			bookingId: result.updated.id,
			action: 'cancelled',
			passengerId: userId
		},
		[result.driverId, userId]
	);

	return json(result.updated, { status: 200 });
};
