import {
	canAccessRideChat,
	canSendRideMessage,
	countUnreadMessages,
	getRideChatParticipantIds,
	resolveSenderRole,
	type ChatRole,
	type RideChatMessage
} from '$lib/domain/chat';
import { listRides } from '$lib/server/rideRepository';
import { getLastReadAt, listRideMessages } from './repository';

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
	const rides = await listRides();
	const accessibleRides = rides.filter((ride) => canAccessRideChat(ride, userId));

	const conversations = await Promise.all(
		accessibleRides.map(async (ride) => {
			const [messages, lastReadAt] = await Promise.all([
				listRideMessages(ride.id),
				getLastReadAt(userId, ride.id)
			]);
			const unreadCount = countUnreadMessages(messages, userId, lastReadAt);
			const lastMessage = messages.length > 0 ? messages[messages.length - 1] : null;

			return {
				rideId: ride.id,
				origin: ride.origin,
				destination: ride.destination,
				meetingPoint: ride.meetingPoint,
				departureAt: ride.departureAt.toISOString(),
				driverName: ride.driverName,
				role: resolveSenderRole(ride, userId),
				canSend: canSendRideMessage(ride, userId),
				participantCount: getRideChatParticipantIds(ride).length,
				lastMessage,
				unreadCount
			} satisfies ConversationSummary;
		})
	);

	conversations.sort((a, b) => {
		const timeA = a.lastMessage ? new Date(a.lastMessage.createdAt).getTime() : 0;
		const timeB = b.lastMessage ? new Date(b.lastMessage.createdAt).getTime() : 0;
		if (timeB !== timeA) return timeB - timeA;
		return new Date(a.departureAt).getTime() - new Date(b.departureAt).getTime();
	});

	const totalUnread = conversations.reduce((sum, c) => sum + c.unreadCount, 0);

	return { conversations, totalUnread };
}
