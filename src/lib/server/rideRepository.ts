import { asc, eq, inArray } from 'drizzle-orm';
import type { Ride } from '$lib/domain/types';
import { db } from '$lib/server/db';
import { appUser, booking, ride } from '$lib/server/db/schema.carpool';

export interface RideWithDriverMeta extends Ride {
	driverName: string;
	driverUniversity: string;
	driverUniversityId: string;
	driverFaculty: string;
	driverRating: number;
	carModel: string;
	carColor: string;
	meetingPoint: string;
	meetingLat: number | null;
	meetingLng: number | null;
}

export async function loadRide(id: string): Promise<RideWithDriverMeta | null> {
	const [row] = await db
		.select({
			ride,
			driverName: appUser.name,
			driverRating: appUser.rating
		})
		.from(ride)
		.innerJoin(appUser, eq(ride.driverId, appUser.id))
		.where(eq(ride.id, id))
		.limit(1);

	if (!row) return null;

	const bookingRows = await db
		.select({
			id: booking.id,
			passengerId: booking.passengerId,
			status: booking.status
		})
		.from(booking)
		.where(eq(booking.rideId, id));

	return {
		id: row.ride.id,
		driverId: row.ride.driverId,
		driverName: row.driverName,
		driverUniversity: row.ride.driverUniversity,
		driverUniversityId: row.ride.driverUniversityId,
		driverFaculty: row.ride.driverFaculty,
		driverRating: row.driverRating,
		carModel: row.ride.carModel,
		carColor: row.ride.carColor,
		origin: row.ride.origin,
		destination: row.ride.destination,
		meetingPoint: row.ride.meetingPoint,
		meetingLat: row.ride.meetingLat,
		meetingLng: row.ride.meetingLng,
		departureAt: row.ride.departureAt,
		totalSeats: row.ride.totalSeats,
		pricePerSeat: row.ride.pricePerSeat,
		status: row.ride.status,
		bookings: bookingRows
	};
}

export async function listRides(): Promise<RideWithDriverMeta[]> {
	const rows = await db
		.select({
			ride,
			driverName: appUser.name,
			driverRating: appUser.rating
		})
		.from(ride)
		.innerJoin(appUser, eq(ride.driverId, appUser.id))
		.orderBy(asc(ride.departureAt));

	if (rows.length === 0) return [];

	const rideIds = rows.map((r) => r.ride.id);
	const allBookings = await db
		.select({
			id: booking.id,
			rideId: booking.rideId,
			passengerId: booking.passengerId,
			status: booking.status
		})
		.from(booking)
		.where(inArray(booking.rideId, rideIds));

	const bookingsByRide = new Map<string, { id: string; passengerId: string; status: Ride['bookings'][number]['status'] }[]>();
	for (const b of allBookings) {
		const list = bookingsByRide.get(b.rideId) ?? [];
		list.push({ id: b.id, passengerId: b.passengerId, status: b.status });
		bookingsByRide.set(b.rideId, list);
	}

	return rows.map((row) => ({
		id: row.ride.id,
		driverId: row.ride.driverId,
		driverName: row.driverName,
		driverUniversity: row.ride.driverUniversity,
		driverUniversityId: row.ride.driverUniversityId,
		driverFaculty: row.ride.driverFaculty,
		driverRating: row.driverRating,
		carModel: row.ride.carModel,
		carColor: row.ride.carColor,
		origin: row.ride.origin,
		destination: row.ride.destination,
		meetingPoint: row.ride.meetingPoint,
		meetingLat: row.ride.meetingLat,
		meetingLng: row.ride.meetingLng,
		departureAt: row.ride.departureAt,
		totalSeats: row.ride.totalSeats,
		pricePerSeat: row.ride.pricePerSeat,
		status: row.ride.status,
		bookings: bookingsByRide.get(row.ride.id) ?? []
	}));
}
