import { getUserConversations } from '$lib/server/chat/conversations';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals }) => {
	if (!locals.user) {
		return {
			currentUser: null,
			initialUnreadCount: 0
		};
	}

	const { totalUnread } = await getUserConversations(locals.user.id);

	return {
		currentUser: locals.user,
		initialUnreadCount: totalUnread
	};
};
