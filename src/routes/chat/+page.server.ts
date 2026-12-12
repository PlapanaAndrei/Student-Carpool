import { canSendRideMessage } from '$lib/domain/chat';
import { getUserConversations } from '$lib/server/chat/conversations';
import { getOtherParticipantsMaxReadAt, listRideMessages } from '$lib/server/chat/repository';
import { loadRide } from '$lib/server/rideRepository';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	if (!locals.user) {
		return {
			currentUser: null,
			conversations: [],
			totalUnread: 0,
			initialRideId: null,
			requestedRideUnavailable: false,
			initialMessages: [],
			initialCanSend: true,
			initialOtherReadAt: null as string | null
		};
	}

	const { conversations, totalUnread } = await getUserConversations(locals.user.id);
	const requestedRideId = url.searchParams.get('ride');
	const requestedFound = Boolean(
		requestedRideId && conversations.some((c) => c.rideId === requestedRideId)
	);
	const requestedRideUnavailable = Boolean(requestedRideId && !requestedFound);
	const validInitial = requestedFound
		? requestedRideId
		: (conversations[0]?.rideId ?? null);

	let initialMessages: Awaited<ReturnType<typeof listRideMessages>> = [];
	let initialCanSend = true;
	let initialOtherReadAt: string | null = null;

	if (validInitial) {
		const [msgs, otherReadAt, ride] = await Promise.all([
			listRideMessages(validInitial),
			getOtherParticipantsMaxReadAt(validInitial, locals.user.id),
			loadRide(validInitial)
		]);
		initialMessages = msgs;
		initialOtherReadAt = otherReadAt;
		if (ride) {
			initialCanSend = canSendRideMessage(ride, locals.user.id);
		}
	}

	return {
		currentUser: locals.user,
		conversations,
		totalUnread,
		initialRideId: validInitial,
		requestedRideUnavailable,
		initialMessages,
		initialCanSend,
		initialOtherReadAt
	};
};
