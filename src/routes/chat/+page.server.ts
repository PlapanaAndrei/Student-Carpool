import { getUserConversations } from '$lib/server/chat/conversations';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	if (!locals.user) {
		return {
			currentUser: null,
			conversations: [],
			totalUnread: 0,
			initialRideId: null
		};
	}

	const { conversations, totalUnread } = await getUserConversations(locals.user.id);
	const requestedRideId = url.searchParams.get('ride');
	const validInitial =
		requestedRideId && conversations.some((c) => c.rideId === requestedRideId)
			? requestedRideId
			: (conversations[0]?.rideId ?? null);

	return {
		currentUser: locals.user,
		conversations,
		totalUnread,
		initialRideId: validInitial
	};
};
