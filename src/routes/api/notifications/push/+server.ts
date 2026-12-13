import { json, error } from '@sveltejs/kit';
import { isValidWebPushEndpoint } from '$lib/domain/notifications';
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

	if (
		!isValidWebPushEndpoint(endpoint) ||
		!p256dh ||
		p256dh.length > 256 ||
		!auth ||
		auth.length > 256
	) {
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
	const endpoint = typeof body?.endpoint === 'string' && body.endpoint.trim()
		? body.endpoint.trim()
		: undefined;
	const disableAll = body?.disableAll === true || !endpoint;

	const hasRemaining = await removePushSubscription(
		locals.user.id,
		disableAll ? undefined : endpoint
	);
	const preferences = disableAll || !hasRemaining
		? await updateNotificationPreferences(locals.user.id, { pushEnabled: false })
		: undefined;

	return json({ subscribed: hasRemaining && !disableAll, preferences });
};
