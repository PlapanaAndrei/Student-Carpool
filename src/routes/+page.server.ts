import { listRides } from '$lib/server/rideRepository';
import { freeSeats } from '$lib/domain/seats';
import { canAccessRideChat, countUnreadMessages } from '$lib/domain/chat';
import { SUPPORTED_UNIVERSITIES } from '$lib/domain/university';
import { getLastReadAt, listRideMessages } from '$lib/server/chat/repository';
import { resolveUserNames } from '$lib/server/users';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const rides = await listRides();
	const userId = locals.user?.id ?? null;

	const allPassengerIds = rides.flatMap((r) => r.bookings.map((b) => b.passengerId));
	const passengerNames = await resolveUserNames(allPassengerIds);

	const enrichedRides = await Promise.all(
		rides.map(async (r) => {
			let unreadChatCount = 0;
			if (userId && canAccessRideChat(r, userId)) {
				const [messages, lastReadAt] = await Promise.all([
					listRideMessages(r.id),
					getLastReadAt(userId, r.id)
				]);
				unreadChatCount = countUnreadMessages(messages, userId, lastReadAt);
			}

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
				departureAt: r.departureAt.toISOString(),
				totalSeats: r.totalSeats,
				pricePerSeat: r.pricePerSeat,
				status: r.status,
				bookings: r.bookings.map((b) => ({
					...b,
					passengerName: passengerNames.get(b.passengerId) ?? b.passengerId
				})),
				availableSeats: freeSeats(r),
				unreadChatCount
			};
		})
	);

	return {
		currentUser: locals.user ?? null,
		universities: SUPPORTED_UNIVERSITIES,
		rides: enrichedRides
	};
};
