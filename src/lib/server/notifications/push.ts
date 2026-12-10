import * as webpush from 'web-push';
import { env } from '$env/dynamic/private';
import { and, eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { pushSubscription } from '$lib/server/db/schema.carpool';

let vapidInitialized = false;

export function isWebPushConfigured(): boolean {
	return Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY);
}

export function getVapidPublicKey(): string | null {
	return env.VAPID_PUBLIC_KEY || null;
}

function ensureVapid(): boolean {
	if (!isWebPushConfigured()) return false;
	if (!vapidInitialized) {
		webpush.setVapidDetails(
			env.VAPID_SUBJECT || 'mailto:no-reply@studentcarpool.ro',
			env.VAPID_PUBLIC_KEY!,
			env.VAPID_PRIVATE_KEY!
		);
		vapidInitialized = true;
	}
	return true;
}

export async function savePushSubscription(params: {
	userId: string;
	endpoint: string;
	p256dh: string;
	auth: string;
	userAgent?: string;
}): Promise<void> {
	await db
		.insert(pushSubscription)
		.values({
			userId: params.userId,
			endpoint: params.endpoint,
			p256dh: params.p256dh,
			auth: params.auth,
			userAgent: (params.userAgent ?? '').slice(0, 255)
		})
		.onConflictDoUpdate({
			target: pushSubscription.endpoint,
			set: {
				userId: params.userId,
				p256dh: params.p256dh,
				auth: params.auth,
				userAgent: (params.userAgent ?? '').slice(0, 255)
			}
		});
}

export async function removePushSubscription(userId: string, endpoint?: string): Promise<void> {
	if (endpoint) {
		await db
			.delete(pushSubscription)
			.where(and(eq(pushSubscription.userId, userId), eq(pushSubscription.endpoint, endpoint)));
	} else {
		await db.delete(pushSubscription).where(eq(pushSubscription.userId, userId));
	}
}

export async function sendWebPushToUser(
	userId: string,
	payload: {
		id: string;
		title: string;
		body: string;
		url: string;
		tag?: string;
		bookingId?: string;
	}
): Promise<void> {
	if (!ensureVapid()) return;

	const subs = await db
		.select()
		.from(pushSubscription)
		.where(eq(pushSubscription.userId, userId));

	if (subs.length === 0) return;

	const serialized = JSON.stringify(payload);

	await Promise.allSettled(
		subs.map(async (sub) => {
			try {
				await webpush.sendNotification(
					{
						endpoint: sub.endpoint,
						keys: { p256dh: sub.p256dh, auth: sub.auth }
					},
					serialized,
					{ TTL: 3600 }
				);
			} catch (err) {
				const statusCode = (err as { statusCode?: number })?.statusCode;
				if (statusCode === 404 || statusCode === 410) {
					await db
						.delete(pushSubscription)
						.where(eq(pushSubscription.id, sub.id))
						.catch(() => {});
				}
			}
		})
	);
}
