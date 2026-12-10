import { json, error } from '@sveltejs/kit';
import {
	getVapidPublicKey,
	isWebPushConfigured,
	removePushSubscription,
	savePushSubscription
} from '$lib/server/notifications/push';
import { updateNotificationPreferences } from '$lib/server/notifications/repository';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user) {
		throw error(401, 'Authentication required');
	}

	return json({
		configured: isWebPushConfigured(),
		publicKey: getVapidPublicKey()
	});
};

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) {
		throw error(401, 'Authentication required');
	}

	const body = await request.json().catch(() => null);
	const endpoint = typeof body?.endpoint === 'string' ? body.endpoint.trim() : '';
	const p256dh = typeof body?.keys?.p256dh === 'string' ? body.keys.p256dh.trim() : '';
	const auth = typeof body?.keys?.auth === 'string' ? body.keys.auth.trim() : '';

	if (!endpoint || !p256dh || !auth) {
		throw error(400, 'Invalid push subscription payload');
	}

	await savePushSubscription({
		userId: locals.user.id,
		endpoint,
		p256dh,
		auth,
		userAgent: request.headers.get('user-agent') ?? ''
	});

	const preferences = await updateNotificationPreferences(locals.user.id, { pushEnabled: true });
	return json({ subscribed: true, preferences }, { status: 201 });
};

export const DELETE: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) {
		throw error(401, 'Authentication required');
	}

	const body = await request.json().catch(() => ({}));
	const endpoint = typeof body?.endpoint === 'string' ? body.endpoint.trim() : undefined;

	await removePushSubscription(locals.user.id, endpoint);
	const preferences = await updateNotificationPreferences(locals.user.id, { pushEnabled: false });
	return json({ subscribed: false, preferences });
};
