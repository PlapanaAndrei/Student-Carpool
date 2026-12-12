import { json, error } from '@sveltejs/kit';
import { isValidClockTime, type NotificationPreferences } from '$lib/domain/notifications';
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
	if (!body || typeof body !== 'object' || Array.isArray(body)) {
		throw error(400, 'Invalid JSON payload');
	}

	const raw = body as Record<string, unknown>;
	const patch: Partial<NotificationPreferences> = {};

	const boolFields = [
		'bookingRequests',
		'bookingUpdates',
		'chatMessages',
		'rideReminders',
		'emailAlerts',
		'pushEnabled',
		'quietHoursEnabled'
	] as const;

	for (const field of boolFields) {
		if (field in raw) {
			if (typeof raw[field] !== 'boolean') {
				throw error(400, `Field '${field}' must be a boolean`);
			}
			patch[field] = raw[field];
		}
	}

	if ('quietHoursStart' in raw) {
		if (typeof raw.quietHoursStart !== 'string' || !isValidClockTime(raw.quietHoursStart)) {
			throw error(400, 'Invalid quietHoursStart (expected HH:MM)');
		}
		patch.quietHoursStart = raw.quietHoursStart;
	}

	if ('quietHoursEnd' in raw) {
		if (typeof raw.quietHoursEnd !== 'string' || !isValidClockTime(raw.quietHoursEnd)) {
			throw error(400, 'Invalid quietHoursEnd (expected HH:MM)');
		}
		patch.quietHoursEnd = raw.quietHoursEnd;
	}

	const preferences = await updateNotificationPreferences(locals.user.id, patch);
	return json({ preferences });
};
