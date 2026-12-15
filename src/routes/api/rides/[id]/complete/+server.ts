import { json } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { DomainError } from '$lib/domain/types';
import { assertDriverCanManageRide } from '$lib/domain/ride';
import { db } from '$lib/server/db';
import { booking, ride } from '$lib/server/db/schema.carpool';
import { markRidePendingBookingNotificationsActioned } from '$lib/server/notifications/repository';
import { consumeRateLimit } from '$lib/server/rateLimit';
import { realtimeHub } from '$lib/server/realtime/hub';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, locals }) => {
	if (!locals.user) {
		return json({ error: 'AUTH_REQUIRED' }, { status: 401 });
	}

	const rl = consumeRateLimit(`ride:complete:${locals.user.id}`, 20, 60_000);
	if (!rl.allowed) {
		return json(
			{ error: 'RATE_LIMITED', retryAfterSeconds: rl.retryAfterSeconds },
			{ status: 429 }
		);
	}

	try {
		const participantIds = await db.transaction(async (tx) => {
			const [rideRow] = await tx
				.select()
				.from(ride)
				.where(eq(ride.id, params.id))
				.for('update');

			if (!rideRow) {
				throw new DomainError('RIDE_NOT_FOUND', 'Ride does not exist.');
			}

			assertDriverCanManageRide(rideRow, locals.user!.id);

			if (rideRow.status === 'completed') {
				throw new DomainError('RIDE_ALREADY_COMPLETED', 'Ride is already completed.');
			}
			if (rideRow.status !== 'open') {
				throw new DomainError('RIDE_NOT_OPEN', 'Only open rides can be marked completed.');
			}

			await tx
				.update(ride)
				.set({ status: 'completed' })
				.where(eq(ride.id, rideRow.id));

			// Auto-decline any remaining pending requests on completion
			await tx
				.update(booking)
				.set({ status: 'rejected' })
				.where(and(eq(booking.rideId, rideRow.id), eq(booking.status, 'pending')));

			const allBookings = await tx
				.select({ passengerId: booking.passengerId })
				.from(booking)
				.where(eq(booking.rideId, rideRow.id));

			return Array.from(new Set([rideRow.driverId, ...allBookings.map((b) => b.passengerId)]));
		});

		await markRidePendingBookingNotificationsActioned(params.id, 'cancelled');

		realtimeHub.publishBookingUpdated(
			{
				rideId: params.id,
				action: 'ride_updated'
			},
			participantIds
		);

		return json({ completed: true, rideId: params.id }, { status: 200 });
	} catch (err) {
		if (err instanceof DomainError) {
			const status =
				err.code === 'RIDE_NOT_FOUND' ? 404 : err.code === 'FORBIDDEN' ? 403 : 409;
			return json({ error: err.code, message: err.message }, { status });
		}
		throw err;
	}
};
