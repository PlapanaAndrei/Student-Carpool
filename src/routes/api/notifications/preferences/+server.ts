import { json, error } from '@sveltejs/kit';
import {
	getNotificationPreferences,
	updateNotificationPreferences
} from '$lib/server/notifications/repository';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user) {
		throw error(401, 'Authentication required');
	}

	const preferences = await getNotificationPreferences(locals.user.id);
	return json({ preferences });
};

export const PATCH: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) {
		throw error(401, 'Authentication required');
	}

	const body = await request.json().catch(() => null);
	if (!body || typeof body !== 'object') {
		throw error(400, 'Invalid JSON payload');
	}

	const patch: {
		bookingRequests?: boolean;
		bookingUpdates?: boolean;
		chatMessages?: boolean;
	} = {};

	if (typeof (body as Record<string, unknown>).bookingRequests === 'boolean') {
		patch.bookingRequests = (body as { bookingRequests: boolean }).bookingRequests;
	}
	if (typeof (body as Record<string, unknown>).bookingUpdates === 'boolean') {
		patch.bookingUpdates = (body as { bookingUpdates: boolean }).bookingUpdates;
	}
	if (typeof (body as Record<string, unknown>).chatMessages === 'boolean') {
		patch.chatMessages = (body as { chatMessages: boolean }).chatMessages;
	}

	const preferences = await updateNotificationPreferences(locals.user.id, patch);
	return json({ preferences });
};
