import { json, error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { appUser, booking, ride } from '$lib/server/db/schema.carpool';
import { bookSeat } from '$lib/domain/booking';
import { DomainError, type Ride } from '$lib/domain/types';
import { realtimeHub } from '$lib/server/realtime/hub';
import { notifyBookingRequested } from '$lib/server/notifications/triggers';
import { consumeRateLimit } from '$lib/server/rateLimit';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, locals }) => {
	if (!locals.user) {
		throw error(401, 'Authentication required');
	}

	const rl = consumeRateLimit(`book:user:${locals.user.id}`, 20, 10 * 60_000);
	if (!rl.allowed) {
		return json(
			{
				error: 'RATE_LIMITED',
				message: 'Too many booking requests. Please try again shortly.',
				retryAfterSeconds: rl.retryAfterSeconds
			},
			{ status: 429 }
		);
	}

	const userId = locals.user.id;
	const userName = locals.user.name;

	let result: {
		created: typeof booking.$inferSelect;
		driverId: string;
		origin: string;
		destination: string;
	};

	try {
		result = await db.transaction(async (tx) => {
			// Acquire exclusive row lock on the ride so concurrent bookings cannot overbook seats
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

			bookSeat(domainRide, userId);

			const [created] = await tx
				.insert(booking)
				.values({ rideId: params.id, passengerId: userId, status: 'pending' })
				.returning();

			// Touch driver lookup to ensure consistent metadata if needed
			await tx
				.select({ id: appUser.id })
				.from(appUser)
				.where(eq(appUser.id, lockedRide.driverId))
				.limit(1);

			return {
				created,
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
		const pgCode = (e as { code?: string; cause?: { code?: string } })?.code ??
			(e as { cause?: { code?: string } })?.cause?.code;
		if (pgCode === '23505') {
			return json(
				{ error: 'ALREADY_BOOKED', message: 'Passenger already has an active booking for this ride' },
				{ status: 409 }
			);
		}
		if (pgCode === '23503') {
			throw error(404, 'Ride not found');
		}
		throw e;
	}

	// Persist notification BEFORE publishing booking:updated so invalidateAll() sees fresh state
	await notifyBookingRequested({
		driverId: result.driverId,
		passengerName: userName,
		rideId: params.id,
		bookingId: result.created.id,
		origin: result.origin,
		destination: result.destination
	});

	realtimeHub.publishBookingUpdated(
		{
			rideId: params.id,
			bookingId: result.created.id,
			action: 'booked',
			passengerId: userId
		},
		[result.driverId, userId]
	);

	return json(result.created, { status: 201 });
};
