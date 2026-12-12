import { truncatePreview } from '$lib/domain/notifications';
import { createNotification } from './repository';

export async function notifyBookingRequested(params: {
	driverId: string;
	passengerName: string;
	rideId: string;
	bookingId: string;
	origin: string;
	destination: string;
}): Promise<void> {
	try {
		await createNotification({
			userId: params.driverId,
			type: 'booking_requested',
			title: 'New seat request',
			body: `${params.passengerName} requested a seat on ${params.origin} -> ${params.destination}.`,
			link: '/',
			rideId: params.rideId,
			actorName: params.passengerName,
			metadata: {
				actorName: params.passengerName,
				origin: params.origin,
				destination: params.destination,
				bookingId: params.bookingId
			}
		});
	} catch (err) {
		console.error('[notifications] notifyBookingRequested failed:', err);
	}
}

export async function notifyBookingDecision(params: {
	passengerId: string;
	driverName: string;
	rideId: string;
	origin: string;
	destination: string;
	decision: 'accepted' | 'rejected';
}): Promise<void> {
	try {
		const isAccepted = params.decision === 'accepted';
		await createNotification({
			userId: params.passengerId,
			type: isAccepted ? 'booking_accepted' : 'booking_rejected',
			title: isAccepted ? 'Booking accepted' : 'Booking declined',
			body: isAccepted
				? `${params.driverName} accepted your seat on ${params.origin} -> ${params.destination}.`
				: `${params.driverName} declined your request for ${params.origin} -> ${params.destination}.`,
			link: isAccepted ? `/chat?ride=${encodeURIComponent(params.rideId)}` : '/',
			rideId: params.rideId,
			actorName: params.driverName,
			metadata: {
				actorName: params.driverName,
				origin: params.origin,
				destination: params.destination
			}
		});
	} catch (err) {
		console.error('[notifications] notifyBookingDecision failed:', err);
	}
}

export async function notifyBookingCancelled(params: {
	driverId: string;
	passengerName: string;
	rideId: string;
	origin: string;
	destination: string;
}): Promise<void> {
	try {
		await createNotification({
			userId: params.driverId,
			type: 'booking_cancelled',
			title: 'Booking cancelled',
			body: `${params.passengerName} cancelled their seat on ${params.origin} -> ${params.destination}.`,
			link: '/',
			rideId: params.rideId,
			actorName: params.passengerName,
			metadata: {
				actorName: params.passengerName,
				origin: params.origin,
				destination: params.destination
			}
		});
	} catch (err) {
		console.error('[notifications] notifyBookingCancelled failed:', err);
	}
}

export async function notifyChatMessage(params: {
	recipientIds: string[];
	senderName: string;
	rideId: string;
	origin: string;
	destination: string;
	content: string;
}): Promise<void> {
	if (params.recipientIds.length === 0) return;
	const preview = truncatePreview(params.content, 90);

	await Promise.allSettled(
		params.recipientIds.map((userId) =>
			createNotification({
				userId,
				type: 'chat_message',
				title: `New message from ${params.senderName}`,
				body: preview,
				link: `/chat?ride=${encodeURIComponent(params.rideId)}`,
				rideId: params.rideId,
				actorName: params.senderName,
				metadata: {
					actorName: params.senderName,
					origin: params.origin,
					destination: params.destination,
					preview,
					messageCount: 1
				}
			})
		)
	);
}

export async function notifyRideReminder(params: {
	userId: string;
	rideId: string;
	origin: string;
	destination: string;
	minutesBefore: number;
	windowTag?: string;
}): Promise<'sent' | 'skipped' | 'error'> {
	try {
		const tag = params.windowTag ?? `${params.minutesBefore}m`;
		const created = await createNotification({
			userId: params.userId,
			type: 'ride_reminder',
			title: `Ride departs in ${params.minutesBefore} min`,
			body: `Your ride ${params.origin} -> ${params.destination} departs in about ${params.minutesBefore} minutes.`,
			link: `/chat?ride=${encodeURIComponent(params.rideId)}`,
			rideId: params.rideId,
			dedupeKey: `ride_reminder:${params.rideId}:${tag}`,
			metadata: {
				origin: params.origin,
				destination: params.destination,
				minutesBefore: params.minutesBefore
			}
		});
		return created !== null ? 'sent' : 'skipped';
	} catch (err) {
		console.error('[notifications] notifyRideReminder failed:', err);
		return 'error';
	}
}

export async function notifyRideUpdated(params: {
	recipientIds: string[];
	driverName: string;
	rideId: string;
	origin: string;
	destination: string;
}): Promise<void> {
	if (params.recipientIds.length === 0) return;

	await Promise.allSettled(
		params.recipientIds.map((userId) =>
			createNotification({
				userId,
				type: 'ride_updated',
				title: 'Ride details updated',
				body: `${params.driverName} updated the ride ${params.origin} -> ${params.destination}.`,
				link: '/',
				rideId: params.rideId,
				actorName: params.driverName,
				metadata: {
					actorName: params.driverName,
					origin: params.origin,
					destination: params.destination
				}
			})
		)
	);
}

export async function notifyRideCancelled(params: {
	recipientIds: string[];
	driverName: string;
	origin: string;
	destination: string;
}): Promise<void> {
	if (params.recipientIds.length === 0) return;

	await Promise.allSettled(
		params.recipientIds.map((userId) =>
			createNotification({
				userId,
				type: 'ride_cancelled',
				title: 'Ride cancelled by driver',
				body: `${params.driverName} cancelled the ride ${params.origin} -> ${params.destination}.`,
				link: '/',
				rideId: null,
				actorName: params.driverName,
				metadata: {
					actorName: params.driverName,
					origin: params.origin,
					destination: params.destination
				}
			})
		)
	);
}
