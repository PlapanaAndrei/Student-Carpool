import { json, error } from '@sveltejs/kit';
import {
	assertCanAccessRideChat,
	assertCanSendRideMessage,
	canSendRideMessage,
	getRideChatParticipantIds,
	resolveSenderRole,
	validateMessageContent
} from '$lib/domain/chat';
import { DomainError } from '$lib/domain/types';
import { loadRide } from '$lib/server/rideRepository';
import {
	getOtherParticipantsMaxReadAt,
	listRideMessages,
	saveRideMessage
} from '$lib/server/chat/repository';
import { realtimeHub } from '$lib/server/realtime/hub';
import { notifyChatMessage } from '$lib/server/notifications/triggers';
import { consumeRateLimit } from '$lib/server/rateLimit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, url, locals }) => {
	if (!locals.user) {
		throw error(401, 'Authentication required');
	}

	const ride = await loadRide(params.id);
	if (!ride) {
		throw error(404, 'Ride not found');
	}

	try {
		assertCanAccessRideChat(ride, locals.user.id);
	} catch (e) {
		if (e instanceof DomainError) {
			return json({ error: e.code, message: e.message }, { status: 403 });
		}
		throw e;
	}

	const afterId = url.searchParams.get('after');
	const [messages, otherReadAt] = await Promise.all([
		listRideMessages(params.id, afterId),
		getOtherParticipantsMaxReadAt(params.id, locals.user.id)
	]);

	return json(
		{
			messages,
			canSend: canSendRideMessage(ride, locals.user.id),
			otherReadAt
		},
		{ status: 200 }
	);
};

export const POST: RequestHandler = async ({ params, request, locals }) => {
	if (!locals.user) {
		throw error(401, 'Authentication required');
	}

	const rl = consumeRateLimit(`chat:msg:${locals.user.id}`, 60, 60_000);
	if (!rl.allowed) {
		return json(
			{
				error: 'RATE_LIMITED',
				message: 'Too many messages sent. Please wait a moment.',
				retryAfterSeconds: rl.retryAfterSeconds
			},
			{ status: 429 }
		);
	}

	const ride = await loadRide(params.id);
	if (!ride) {
		throw error(404, 'Ride not found');
	}

	try {
		assertCanSendRideMessage(ride, locals.user.id);
	} catch (e) {
		if (e instanceof DomainError) {
			return json({ error: e.code, message: e.message }, { status: 403 });
		}
		throw e;
	}

	const body = await request.json().catch(() => null);
	if (!body || typeof body !== 'object') {
		return json({ error: 'INVALID_PAYLOAD', message: 'Invalid JSON payload' }, { status: 400 });
	}

	let content: string;
	try {
		content = validateMessageContent((body as { content?: unknown }).content);
	} catch (e) {
		if (e instanceof DomainError) {
			return json({ error: e.code, message: e.message }, { status: 400 });
		}
		throw e;
	}

	const rawClientId = (body as { clientId?: unknown }).clientId;
	const clientId =
		typeof rawClientId === 'string' && rawClientId.trim().length > 0 && rawClientId.length <= 64
			? rawClientId.trim()
			: undefined;

	let savedResult: Awaited<ReturnType<typeof saveRideMessage>>;
	try {
		savedResult = await saveRideMessage({
			rideId: params.id,
			senderId: locals.user.id,
			senderName: locals.user.name,
			senderRole: resolveSenderRole(ride, locals.user.id),
			content,
			...(clientId ? { clientId } : {})
		});
	} catch (e) {
		const pgCode = (e as { code?: string; cause?: { code?: string } })?.code ??
			(e as { cause?: { code?: string } })?.cause?.code;
		if (pgCode === '23503') {
			throw error(404, 'Ride not found');
		}
		throw e;
	}
	const { _deduplicated, ...saved } = savedResult;

	if (!_deduplicated) {
		const participants = getRideChatParticipantIds(ride);
		realtimeHub.publishMessage(params.id, saved, participants);
		realtimeHub.publishRead(
			params.id,
			{ rideId: params.id, userId: locals.user.id, readAt: saved.createdAt },
			participants
		);

		const offlineRecipients = participants.filter(
			(uid) => uid !== locals.user!.id && !realtimeHub.isUserOnlineInRide(params.id, uid)
		);
		if (offlineRecipients.length > 0) {
			await notifyChatMessage({
				recipientIds: offlineRecipients,
				senderName: locals.user.name,
				rideId: params.id,
				origin: ride.origin,
				destination: ride.destination,
				content
			});
		}
	}

	return json({ message: saved }, { status: _deduplicated ? 200 : 201 });
};
