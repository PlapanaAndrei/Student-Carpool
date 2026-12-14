import { error, json } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import {
	assertDriverCanManageRide,
	assertRideIsOpenAndUpcoming,
	validateUpdateRideInput
} from '$lib/domain/ride';
import { DomainError } from '$lib/domain/types';
import { db } from '$lib/server/db';
import { booking, ride } from '$lib/server/db/schema.carpool';
import { markRidePendingBookingNotificationsActioned } from '$lib/server/notifications/repository';
import { notifyRideCancelled, notifyRideUpdated } from '$lib/server/notifications/triggers';
import { realtimeHub } from '$lib/server/realtime/hub';
import type { RequestHandler } from './$types';

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
	if (!locals.user) {
		throw error(401, 'Authentication required');
	}

	const body = await request.json().catch(() => null);
	if (!body || typeof body !== 'object') {
		return json({ error: 'INVALID_PAYLOAD', message: 'Invalid JSON payload' }, { status: 400 });
	}

	const userId = locals.user.id;
	const driverName = locals.user.name;

	let result: {
		updated: typeof ride.$inferSelect;
		activePassengerIds: string[];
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

			assertDriverCanManageRide(lockedRide, userId);
			assertRideIsOpenAndUpcoming(lockedRide);

			const existingBookings = await tx
				.select({
					passengerId: booking.passengerId,
					status: booking.status
				})
				.from(booking)
				.where(eq(booking.rideId, params.id));

			// Count both pending and accepted bookings so freeSeats() can never drop below 0
			const occupiedBookings = existingBookings.filter(
				(b) => b.status === 'pending' || b.status === 'accepted'
			);
			const validated = validateUpdateRideInput(
				body as Record<string, unknown> as never,
				occupiedBookings.length
			);

			const [updated] = await tx
				.update(ride)
				.set({
					origin: validated.origin,
					destination: validated.destination,
					meetingPoint: validated.meetingPoint,
					// Clients that omit the location keep the sorted one; null removes it
					...('meetingLat' in body && {
						meetingLat: validated.meetingLat,
						meetingLng: validated.meetingLng
					}),
					departureAt: validated.departureAt,
					totalSeats: validated.totalSeats,
					pricePerSeat: validated.pricePerSeat,
					carModel: validated.carModel,
					carColor: validated.carColor
				})
				.where(and(eq(ride.id, params.id), eq(ride.driverId, userId)))
				.returning();

			if (!updated) {
				throw new DomainError('RIDE_NOT_FOUND', 'Ride not found');
			}

			const activePassengerIds = Array.from(
				new Set(occupiedBookings.map((b) => b.passengerId))
			);

			return { updated, activePassengerIds };
		});
	} catch (e) {
		if (e instanceof DomainError) {
			if (e.code === 'RIDE_NOT_FOUND') throw error(404, 'Ride not found');
			const status =
				e.code === 'FORBIDDEN'
					? 403
					: e.code === 'SEATS_BELOW_ACCEPTED' ||
						  e.code === 'RIDE_NOT_OPEN' ||
						  e.code === 'RIDE_DEPARTED'
						? 409
						: 400;
			return json({ error: e.code, message: e.message }, { status });
		}
		throw e;
	}

	await notifyRideUpdated({
		recipientIds: result.activePassengerIds,
		driverName,
		rideId: params.id,
		origin: result.updated.origin,
		destination: result.updated.destination
	});

	realtimeHub.publishBookingUpdated(
		{ rideId: params.id, action: 'ride_updated' },
		[userId, ...result.activePassengerIds]
	);

	return json({ ride: result.updated });
};

export const DELETE: RequestHandler = async ({ locals, params }) => {
	if (!locals.user) {
		throw error(401, 'Authentication required');
	}

	const userId = locals.user.id;
	const driverName = locals.user.name;

	let result: {
		origin: string;
		destination: string;
		activePassengerIds: string[];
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

			assertDriverCanManageRide(lockedRide, userId);
			assertRideIsOpenAndUpcoming(lockedRide);

			const existingBookings = await tx
				.select({
					passengerId: booking.passengerId,
					status: booking.status
				})
				.from(booking)
				.where(eq(booking.rideId, params.id));

			const activePassengerIds = Array.from(
				new Set(
					existingBookings
						.filter((b) => b.status === 'pending' || b.status === 'accepted')
						.map((b) => b.passengerId)
				)
			);

			// Mark pending booking_requested notifications actioned BEFORE deleting the ride (which nulls ride_id)
			await markRidePendingBookingNotificationsActioned(userId, params.id, 'cancelled');

			const deleted = await tx
				.delete(ride)
				.where(and(eq(ride.id, params.id), eq(ride.driverId, userId)))
				.returning({ id: ride.id });

			if (deleted.length === 0) {
				throw new DomainError('RIDE_NOT_FOUND', 'Ride not found');
			}

			return {
				origin: lockedRide.origin,
				destination: lockedRide.destination,
				activePassengerIds
			};
		});
	} catch (e) {
		if (e instanceof DomainError) {
			if (e.code === 'RIDE_NOT_FOUND') throw error(404, 'Ride not found');
			const status = e.code === 'FORBIDDEN' ? 403 : 409;
			return json({ error: e.code, message: e.message }, { status });
		}
		throw e;
	}

	const participantIds = Array.from(new Set([userId, ...result.activePassengerIds]));
	for (const uid of participantIds) {
		realtimeHub.disconnectUserFromRide(params.id, uid);
	}

	await notifyRideCancelled({
		recipientIds: result.activePassengerIds,
		driverName,
		origin: result.origin,
		destination: result.destination
	});

	realtimeHub.publishBookingUpdated({ rideId: params.id, action: 'ride_deleted' }, participantIds);

	return json({ deleted: true, rideId: params.id });
};
