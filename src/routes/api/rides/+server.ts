import { json, error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { appUser, ride } from '$lib/server/db/schema.carpool';
import { validateCreateRideInput } from '$lib/domain/ride';
import { DomainError } from '$lib/domain/types';
import { resolveUniversityByEmail } from '$lib/domain/university';
import { consumeRateLimit } from '$lib/server/rateLimit';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) {
		throw error(401, 'Authentication required');
	}

	const rl = consumeRateLimit(`ride:create:${locals.user.id}`, 15, 15 * 60_000);
	if (!rl.allowed) {
		return json(
			{
				error: 'RATE_LIMITED',
				message: 'Too many rides published recently. Please try again shortly.',
				retryAfterSeconds: rl.retryAfterSeconds
			},
			{ status: 429 }
		);
	}

	const body = await request.json().catch(() => null);
	if (!body || typeof body !== 'object') {
		return json({ error: 'INVALID_PAYLOAD', message: 'Invalid JSON payload' }, { status: 400 });
	}

	let validated;
	try {
		validated = validateCreateRideInput(body as Record<string, unknown> as never);
	} catch (e) {
		if (e instanceof DomainError) {
			return json({ error: e.code, message: e.message }, { status: 400 });
		}
		throw e;
	}

	const [driver] = await db
		.select({
			id: appUser.id,
			email: appUser.email,
			universityName: appUser.universityName,
			universityShortName: appUser.universityShortName,
			faculty: appUser.faculty
		})
		.from(appUser)
		.where(eq(appUser.id, locals.user.id))
		.limit(1);

	if (!driver) {
		throw error(401, 'User account not found');
	}

	const resolvedUni = resolveUniversityByEmail(driver.email);
	const driverUniversityId = resolvedUni?.id ?? driver.universityShortName.toLowerCase();
	const driverUniversity = driver.universityName || resolvedUni?.name || driver.universityShortName;

	const [created] = await db
		.insert(ride)
		.values({
			driverId: driver.id,
			driverUniversityId,
			driverUniversity,
			driverFaculty: driver.faculty,
			carModel: validated.carModel,
			carColor: validated.carColor,
			origin: validated.origin,
			destination: validated.destination,
			meetingPoint: validated.meetingPoint,
			departureAt: validated.departureAt,
			totalSeats: validated.totalSeats,
			pricePerSeat: validated.pricePerSeat,
			status: 'open'
		})
		.returning();

	return json({ ride: created }, { status: 201 });
};
