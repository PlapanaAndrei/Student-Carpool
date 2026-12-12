import { error, json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { assertDriverCanManageRide, validateUpdateRideInput } from '$lib/domain/ride';
import { DomainError } from '$lib/domain/types';
import { db } from '$lib/server/db';
import { ride } from '$lib/server/db/schema.carpool';
import { notifyRideCancelled, notifyRideUpdated } from '$lib/server/notifications/triggers';
import { realtimeHub } from '$lib/server/realtime/hub';
import { loadRide } from '$lib/server/rideRepository';
import type { RequestHandler } from './$types';

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
	if (!locals.user) {
		throw error(401, 'Authentication required');
	}

	const current = await loadRide(params.id);
	if (!current) {
		throw error(404, 'Ride not found');
	}

	try {
		assertDriverCanManageRide(current, locals.user.id);
	} catch (e) {
		if (e instanceof DomainError) {
			return json({ error: e.code, message: e.message }, { status: 403 });
		}
		throw e;
	}

	const body = await request.json().catch(() => null);
	if (!body || typeof body !== 'object') {
		return json({ error: 'INVALID_PAYLOAD', message: 'Invalid JSON payload' }, { status: 400 });
	}

	const acceptedSeats = current.bookings.filter((b) => b.status === 'accepted').length;

	let validated;
	try {
		validated = validateUpdateRideInput(body as Record<string, unknown> as never, acceptedSeats);
	} catch (e) {
		if (e instanceof DomainError) {
			const status = e.code === 'SEATS_BELOW_ACCEPTED' ? 409 : 400;
			return json({ error: e.code, message: e.message }, { status });
		}
		throw e;
	}

	const [updated] = await db
		.update(ride)
		.set({
			origin: validated.origin,
			destination: validated.destination,
			meetingPoint: validated.meetingPoint,
			departureAt: validated.departureAt,
			totalSeats: validated.totalSeats,
			pricePerSeat: validated.pricePerSeat,
			carModel: validated.carModel,
			carColor: validated.carColor
		})
		.where(eq(ride.id, params.id))
		.returning();

	if (!updated) {
		throw error(404, 'Ride not found');
	}

	const activePassengerIds = Array.from(
		new Set(
			current.bookings
				.filter((b) => b.status === 'pending' || b.status === 'accepted')
				.map((b) => b.passengerId)
		)
	);

	realtimeHub.publishBookingUpdated(
		{ rideId: params.id, action: 'ride_updated' },
		[current.driverId, ...activePassengerIds]
	);

	await notifyRideUpdated({
		recipientIds: activePassengerIds,
		driverName: current.driverName,
		rideId: params.id,
		origin: validated.origin,
		destination: validated.destination
	});

	return json({ ride: updated });
};

export const DELETE: RequestHandler = async ({ locals, params }) => {
	if (!locals.user) {
		throw error(401, 'Authentication required');
	}

	const current = await loadRide(params.id);
	if (!current) {
		throw error(404, 'Ride not found');
	}

	try {
		assertDriverCanManageRide(current, locals.user.id);
	} catch (e) {
		if (e instanceof DomainError) {
			return json({ error: e.code, message: e.message }, { status: 403 });
		}
		throw e;
	}

	const activePassengerIds = Array.from(
		new Set(
			current.bookings
				.filter((b) => b.status === 'pending' || b.status === 'accepted')
				.map((b) => b.passengerId)
		)
	);
	const participantIds = Array.from(new Set([current.driverId, ...activePassengerIds]));

	for (const uid of participantIds) {
		realtimeHub.disconnectUserFromRide(params.id, uid);
	}

	await db.delete(ride).where(eq(ride.id, params.id));

	realtimeHub.publishBookingUpdated({ rideId: params.id, action: 'ride_deleted' }, participantIds);

	await notifyRideCancelled({
		recipientIds: activePassengerIds,
		driverName: current.driverName,
		origin: current.origin,
		destination: current.destination
	});

	return json({ deleted: true, rideId: params.id });
};
