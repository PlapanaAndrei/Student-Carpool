import { and, asc, eq, inArray, or } from 'drizzle-orm';
import {
	canAccessRideChat,
	canSendRideMessage,
	getRideChatParticipantIds,
	resolveSenderRole,
	type ChatRole,
	type RideChatMessage
} from '$lib/domain/chat';
import type { Ride } from '$lib/domain/types';
import { db } from '$lib/server/db';
import { appUser, booking, ride } from '$lib/server/db/schema.carpool';
import { getLatestMessagesForRides, getUnreadChatCountsForRides } from './repository';

export interface ConversationSummary {
	rideId: string;
	origin: string;
	destination: string;
	meetingPoint: string;
	departureAt: string;
	driverName: string;
	role: ChatRole;
	canSend: boolean;
	participantCount: number;
	lastMessage: RideChatMessage | null;
	unreadCount: number;
}

export async function getUserConversations(userId: string): Promise<{
	conversations: ConversationSummary[];
	totalUnread: number;
}> {
	// Scope rides to ONLY those where the user is the driver or has an active (pending/accepted) booking
	const myActiveBookings = await db
		.select({ rideId: booking.rideId })
		.from(booking)
		.where(
			and(eq(booking.passengerId, userId), inArray(booking.status, ['pending', 'accepted']))
		);

	const passengerRideIds = Array.from(new Set(myActiveBookings.map((b) => b.rideId)));

	const rideWhere =
		passengerRideIds.length > 0
			? or(eq(ride.driverId, userId), inArray(ride.id, passengerRideIds))
			: eq(ride.driverId, userId);

	const rideRows = await db
		.select({
			ride,
			driverName: appUser.name
		})
		.from(ride)
		.innerJoin(appUser, eq(ride.driverId, appUser.id))
		.where(rideWhere)
		.orderBy(asc(ride.departureAt));

	if (rideRows.length === 0) {
		return { conversations: [], totalUnread: 0 };
	}

	const rideIds = rideRows.map((r) => r.ride.id);

	const [allBookings, unreadCounts, latestMessages] = await Promise.all([
		db
			.select({
				id: booking.id,
				rideId: booking.rideId,
				passengerId: booking.passengerId,
				status: booking.status
			})
			.from(booking)
			.where(inArray(booking.rideId, rideIds)),
		getUnreadChatCountsForRides(userId, rideIds),
		getLatestMessagesForRides(rideIds)
	]);

	const bookingsByRide = new Map<
		string,
		{ id: string; passengerId: string; status: Ride['bookings'][number]['status'] }[]
	>();
	for (const b of allBookings) {
		const list = bookingsByRide.get(b.rideId) ?? [];
		list.push({ id: b.id, passengerId: b.passengerId, status: b.status });
		bookingsByRide.set(b.rideId, list);
	}

	const conversations: ConversationSummary[] = [];

	for (const row of rideRows) {
		const domainRide: Ride = {
			id: row.ride.id,
			driverId: row.ride.driverId,
			origin: row.ride.origin,
			destination: row.ride.destination,
			departureAt: row.ride.departureAt,
			totalSeats: row.ride.totalSeats,
			pricePerSeat: row.ride.pricePerSeat,
			status: row.ride.status,
			bookings: bookingsByRide.get(row.ride.id) ?? []
		};

		if (!canAccessRideChat(domainRide, userId)) continue;

		conversations.push({
			rideId: domainRide.id,
			origin: domainRide.origin,
			destination: domainRide.destination,
			meetingPoint: row.ride.meetingPoint,
			departureAt: domainRide.departureAt.toISOString(),
			driverName: row.driverName,
			role: resolveSenderRole(domainRide, userId),
			canSend: canSendRideMessage(domainRide, userId),
			participantCount: getRideChatParticipantIds(domainRide).length,
			lastMessage: latestMessages.get(domainRide.id) ?? null,
			unreadCount: unreadCounts.get(domainRide.id) ?? 0
		});
	}

	conversations.sort((a, b) => {
		const timeA = a.lastMessage ? new Date(a.lastMessage.createdAt).getTime() : 0;
		const timeB = b.lastMessage ? new Date(b.lastMessage.createdAt).getTime() : 0;
		if (timeB !== timeA) return timeB - timeA;
		return new Date(a.departureAt).getTime() - new Date(b.departureAt).getTime();
	});

	const totalUnread = conversations.reduce((sum, c) => sum + c.unreadCount, 0);

	return { conversations, totalUnread };
}
