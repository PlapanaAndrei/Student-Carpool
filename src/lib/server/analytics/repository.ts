import { and, desc, eq, gte, inArray, lt, or } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { appUser, booking, ride } from '$lib/server/db/schema.carpool';
import {
	computeAnalyticsSummary,
	getPreviousRangeWindow,
	getRangeStartDate,
	type AnalyticsRange,
	type AnalyticsScope,
	type AnalyticsSummary,
	type RawBookingRow,
	type RawRideRow
} from '$lib/domain/analytics';

export interface AnalyticsDataset {
	summary: AnalyticsSummary;
	rides: Array<RawRideRow & { driverName: string }>;
	bookings: Array<
		RawBookingRow & {
			passengerName: string;
			origin: string;
			destination: string;
			pricePerSeat: number;
		}
	>;
}

async function queryWindow(params: {
	userId: string;
	scope: AnalyticsScope;
	university: string | null;
	start: Date | null;
	end: Date | null;
	rideIdsFromUserBookings: string[];
	allDrivenRideIds: string[];
}) {
	const { userId, scope, university, start, end, rideIdsFromUserBookings, allDrivenRideIds } =
		params;

	const rideConditions = [];
	if (start) rideConditions.push(gte(ride.createdAt, start));
	if (end) rideConditions.push(lt(ride.createdAt, end));
	if (university) rideConditions.push(eq(ride.driverUniversity, university));
	if (scope === 'mine') {
		if (rideIdsFromUserBookings.length > 0) {
			rideConditions.push(
				or(eq(ride.driverId, userId), inArray(ride.id, rideIdsFromUserBookings))
			);
		} else {
			rideConditions.push(eq(ride.driverId, userId));
		}
	}

	const rideRows = await db
		.select({
			id: ride.id,
			driverId: ride.driverId,
			driverName: appUser.name,
			driverUniversity: ride.driverUniversity,
			origin: ride.origin,
			destination: ride.destination,
			departureAt: ride.departureAt,
			totalSeats: ride.totalSeats,
			pricePerSeat: ride.pricePerSeat,
			status: ride.status,
			createdAt: ride.createdAt
		})
		.from(ride)
		.innerJoin(appUser, eq(ride.driverId, appUser.id))
		.where(rideConditions.length > 0 ? and(...rideConditions) : undefined)
		.orderBy(desc(ride.createdAt));

	const bookingConditions = [];
	if (start) bookingConditions.push(gte(booking.createdAt, start));
	if (end) bookingConditions.push(lt(booking.createdAt, end));
	if (university) bookingConditions.push(eq(ride.driverUniversity, university));
	if (scope === 'mine') {
		if (allDrivenRideIds.length > 0) {
			bookingConditions.push(
				or(eq(booking.passengerId, userId), inArray(booking.rideId, allDrivenRideIds))
			);
		} else {
			bookingConditions.push(eq(booking.passengerId, userId));
		}
	}

	const bookingRows = await db
		.select({
			id: booking.id,
			rideId: booking.rideId,
			passengerId: booking.passengerId,
			passengerName: appUser.name,
			status: booking.status,
			createdAt: booking.createdAt,
			origin: ride.origin,
			destination: ride.destination,
			pricePerSeat: ride.pricePerSeat
		})
		.from(booking)
		.innerJoin(appUser, eq(booking.passengerId, appUser.id))
		.innerJoin(ride, eq(booking.rideId, ride.id))
		.where(bookingConditions.length > 0 ? and(...bookingConditions) : undefined)
		.orderBy(desc(booking.createdAt));

	return { rideRows, bookingRows };
}

export async function loadAnalyticsDataset(params: {
	userId: string;
	range: AnalyticsRange;
	scope: AnalyticsScope;
	university?: string | null;
}): Promise<AnalyticsDataset> {
	const { userId, range, scope } = params;
	const university = params.university?.trim() ? params.university.trim() : null;
	const now = new Date();
	const startDate = getRangeStartDate(range, now);
	const prevWindow = getPreviousRangeWindow(range, now);

	let rideIdsFromUserBookings: string[] = [];
	let allDrivenRideIds: string[] = [];
	if (scope === 'mine') {
		const [myBookings, myDriven] = await Promise.all([
			db
				.select({ rideId: booking.rideId })
				.from(booking)
				.where(and(eq(booking.passengerId, userId), inArray(booking.status, ['pending', 'accepted']))),
			db.select({ id: ride.id }).from(ride).where(eq(ride.driverId, userId))
		]);
		rideIdsFromUserBookings = Array.from(new Set(myBookings.map((b) => b.rideId)));
		allDrivenRideIds = myDriven.map((r) => r.id);
	}

	const [current, previous, uniRows] = await Promise.all([
		queryWindow({
			userId,
			scope,
			university,
			start: startDate,
			end: null,
			rideIdsFromUserBookings,
			allDrivenRideIds
		}),
		prevWindow
			? queryWindow({
					userId,
					scope,
					university,
					start: prevWindow.start,
					end: prevWindow.end,
					rideIdsFromUserBookings,
					allDrivenRideIds
				})
			: Promise.resolve(null),
		db.selectDistinct({ university: ride.driverUniversity }).from(ride)
	]);

	const availableUniversities = uniRows
		.map((r) => r.university)
		.filter(Boolean)
		.sort((a, b) => a.localeCompare(b));

	const summary = computeAnalyticsSummary({
		rides: current.rideRows,
		bookings: current.bookingRows,
		previousRides: previous?.rideRows,
		previousBookings: previous?.bookingRows,
		range,
		scope,
		university,
		availableUniversities,
		now
	});

	return {
		summary,
		rides: current.rideRows,
		bookings: current.bookingRows
	};
}
