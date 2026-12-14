import { listRides } from '$lib/server/rideRepository';
import { freeSeats } from '$lib/domain/seats';
import { canAccessRideChat } from '$lib/domain/chat';
import { SUPPORTED_UNIVERSITIES } from '$lib/domain/university';
import { getUnreadChatCountsForRides } from '$lib/server/chat/repository';
import { resolveUserNames } from '$lib/server/users';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const rides = await listRides();
	const userId = locals.user?.id ?? null;

	// Only resolve passenger names for authenticated users' relevant bookings (prevents guest PII exposure)
	const visiblePassengerIds = userId
		? rides.flatMap((r) =>
				r.driverId === userId
					? r.bookings.map((b) => b.passengerId)
					: r.bookings.filter((b) => b.passengerId === userId).map((b) => b.passengerId)
			)
		: [];

	const accessibleRideIds = userId
		? rides.filter((r) => canAccessRideChat(r, userId)).map((r) => r.id)
		: [];

	const [passengerNames, unreadCounts] = await Promise.all([
		visiblePassengerIds.length > 0 ? resolveUserNames(visiblePassengerIds) : Promise.resolve(new Map<string, string>()),
		userId && accessibleRideIds.length > 0
			? getUnreadChatCountsForRides(userId, accessibleRideIds)
			: Promise.resolve(new Map<string, number>())
	]);

	const enrichedRides = rides.map((r) => {
		const isDriver = Boolean(userId && r.driverId === userId);
		// Drivers see all bookings on their rides; passengers see only their own bookings; guests see none
		const scopedBookings = !userId
			? []
			: isDriver
				? r.bookings
				: r.bookings.filter((b) => b.passengerId === userId);

		return {
			id: r.id,
			driverId: r.driverId,
			driverName: r.driverName,
			driverUniversity: r.driverUniversity,
			driverUniversityId: r.driverUniversityId,
			driverFaculty: r.driverFaculty,
			driverRating: r.driverRating,
			carModel: r.carModel,
			carColor: r.carColor,
			origin: r.origin,
			destination: r.destination,
			meetingPoint: r.meetingPoint,
			meetingLat: r.meetingLat,
			meetingLng: r.meetingLng,
			departureAt: r.departureAt.toISOString(),
			totalSeats: r.totalSeats,
			pricePerSeat: r.pricePerSeat,
			status: r.status,
			bookings: scopedBookings.map((b) => ({
				...b,
				passengerName: passengerNames.get(b.passengerId) ?? b.passengerId
			})),
			availableSeats: freeSeats(r),
			unreadChatCount: unreadCounts.get(r.id) ?? 0
		};
	});

	return {
		currentUser: locals.user ?? null,
		universities: SUPPORTED_UNIVERSITIES,
		rides: enrichedRides
	};
};
