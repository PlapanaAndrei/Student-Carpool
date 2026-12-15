import { json } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { DomainError } from '$lib/domain/types';
import {
	assertCanReviewRide,
	computeAverageRating,
	validateReviewInput
} from '$lib/domain/review';
import { db } from '$lib/server/db';
import { appUser, booking, ride, rideReview } from '$lib/server/db/schema.carpool';
import { consumeRateLimit } from '$lib/server/rateLimit';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, request, locals }) => {
	if (!locals.user) {
		return json({ error: 'AUTH_REQUIRED' }, { status: 401 });
	}

	const rl = consumeRateLimit(`ride:review:${locals.user.id}`, 20, 60_000);
	if (!rl.allowed) {
		return json(
			{ error: 'RATE_LIMITED', retryAfterSeconds: rl.retryAfterSeconds },
			{ status: 429 }
		);
	}

	const body = await request.json().catch(() => null);
	if (!body || typeof body !== 'object') {
		return json({ error: 'INVALID_BODY' }, { status: 400 });
	}

	try {
		const validated = validateReviewInput({
			rating: Number((body as { rating?: unknown }).rating),
			comment:
				typeof (body as { comment?: unknown }).comment === 'string'
					? (body as { comment: string }).comment
					: ''
		});

		const result = await db.transaction(async (tx) => {
			const [rideRow] = await tx
				.select()
				.from(ride)
				.where(eq(ride.id, params.id))
				.for('update');

			if (!rideRow) {
				throw new DomainError('RIDE_NOT_FOUND', 'Ride does not exist.');
			}

			const [acceptedBooking] = await tx
				.select({ id: booking.id })
				.from(booking)
				.where(
					and(
						eq(booking.rideId, rideRow.id),
						eq(booking.passengerId, locals.user!.id),
						eq(booking.status, 'accepted')
					)
				)
				.limit(1);

			const [existingReview] = await tx
				.select({ id: rideReview.id })
				.from(rideReview)
				.where(
					and(eq(rideReview.rideId, rideRow.id), eq(rideReview.reviewerId, locals.user!.id))
				)
				.limit(1);

			assertCanReviewRide({
				driverId: rideRow.driverId,
				reviewerId: locals.user!.id,
				rideStatus: rideRow.status,
				departureAt: rideRow.departureAt,
				hasAcceptedBooking: Boolean(acceptedBooking),
				alreadyReviewed: Boolean(existingReview)
			});

			const [created] = await tx
				.insert(rideReview)
				.values({
					rideId: rideRow.id,
					driverId: rideRow.driverId,
					reviewerId: locals.user!.id,
					rating: validated.rating,
					comment: validated.comment
				})
				.returning();

			const driverRatings = await tx
				.select({ rating: rideReview.rating })
				.from(rideReview)
				.where(eq(rideReview.driverId, rideRow.driverId));

			const { average, count } = computeAverageRating(driverRatings.map((r) => r.rating));

			await tx
				.update(appUser)
				.set({ rating: average })
				.where(eq(appUser.id, rideRow.driverId));

			return {
				review: {
					id: created.id,
					rating: created.rating,
					comment: created.comment,
					createdAt: created.createdAt.toISOString()
				},
				driverRating: average,
				reviewCount: count
			};
		});

		return json(result, { status: 201 });
	} catch (err) {
		if (err instanceof DomainError) {
			const status =
				err.code === 'RIDE_NOT_FOUND'
					? 404
					: err.code === 'ALREADY_REVIEWED' || err.code === 'RIDE_NOT_COMPLETED'
						? 409
						: err.code === 'REVIEW_NOT_ELIGIBLE' || err.code === 'CANNOT_REVIEW_OWN_RIDE'
							? 403
							: 400;
			return json({ error: err.code, message: err.message }, { status });
		}
		const pgCode = (err as { code?: string; cause?: { code?: string } })?.code ??
			(err as { cause?: { code?: string } })?.cause?.code;
		if (pgCode === '23505') {
			return json({ error: 'ALREADY_REVIEWED' }, { status: 409 });
		}
		throw err;
	}
};
