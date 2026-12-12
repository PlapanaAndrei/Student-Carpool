import { and, asc, desc, eq, ne, sql } from 'drizzle-orm';
import type { RideChatMessage } from '$lib/domain/chat';
import { db } from '$lib/server/db';
import { chatReadCursor, rideMessage } from '$lib/server/db/schema.carpool';
import { markChatNotificationsReadForRide } from '$lib/server/notifications/repository';

function toDomainMessage(row: typeof rideMessage.$inferSelect): RideChatMessage {
	return {
		id: row.id,
		rideId: row.rideId,
		senderId: row.senderId,
		senderName: row.senderName,
		senderRole: row.senderRole,
		content: row.content,
		createdAt: row.createdAt.toISOString(),
		...(row.clientId ? { clientId: row.clientId } : {})
	};
}

export async function listRideMessages(
	rideId: string,
	afterId?: string | null
): Promise<RideChatMessage[]> {
	const rows = await db
		.select()
		.from(rideMessage)
		.where(eq(rideMessage.rideId, rideId))
		.orderBy(asc(rideMessage.createdAt), asc(rideMessage.id));

	const all = rows.map(toDomainMessage);

	if (!afterId) {
		return all;
	}

	const idx = all.findIndex((m) => m.id === afterId);
	if (idx === -1) {
		return all;
	}

	return all.slice(idx + 1);
}

export async function saveRideMessage(
	input: Omit<RideChatMessage, 'id' | 'createdAt'>
): Promise<RideChatMessage & { _deduplicated?: boolean }> {
	// Idempotency: if a retry arrives with the same (rideId, senderId, clientId), return the existing message
	if (input.clientId) {
		const [existing] = await db
			.select()
			.from(rideMessage)
			.where(
				and(
					eq(rideMessage.rideId, input.rideId),
					eq(rideMessage.senderId, input.senderId),
					eq(rideMessage.clientId, input.clientId)
				)
			)
			.limit(1);

		if (existing) {
			return { ...toDomainMessage(existing), _deduplicated: true };
		}
	}

	const [inserted] = await db
		.insert(rideMessage)
		.values({
			rideId: input.rideId,
			senderId: input.senderId,
			senderName: input.senderName,
			senderRole: input.senderRole,
			content: input.content,
			clientId: input.clientId ?? null
		})
		.returning();

	await markRideAsRead(inserted.senderId, inserted.rideId, inserted.createdAt);

	return toDomainMessage(inserted);
}

export async function getLastReadAt(userId: string, rideId: string): Promise<string | null> {
	const [row] = await db
		.select({ readAt: chatReadCursor.readAt })
		.from(chatReadCursor)
		.where(and(eq(chatReadCursor.userId, userId), eq(chatReadCursor.rideId, rideId)))
		.limit(1);

	return row ? row.readAt.toISOString() : null;
}

const recentReadCache = new Map<string, { ts: number; readAt: string }>();

export async function markRideAsRead(
	userId: string,
	rideId: string,
	at?: Date
): Promise<string> {
	const cacheKey = `${userId}:${rideId}`;
	if (!at) {
		const cached = recentReadCache.get(cacheKey);
		if (cached && Date.now() - cached.ts < 500) {
			return cached.readAt;
		}
	}

	const targetExpr = at ? sql`${at.toISOString()}::timestamptz` : sql`now()`;

	const [row] = await db
		.insert(chatReadCursor)
		.values({ userId, rideId, ...(at ? { readAt: at } : {}) })
		.onConflictDoUpdate({
			target: [chatReadCursor.userId, chatReadCursor.rideId],
			set: { readAt: sql`GREATEST(${chatReadCursor.readAt}, ${targetExpr})` }
		})
		.returning({ readAt: chatReadCursor.readAt });

	const readAtIso = (row?.readAt ?? at ?? new Date()).toISOString();
	if (recentReadCache.size > 500) {
		const cutoff = Date.now() - 5000;
		for (const [k, v] of recentReadCache.entries()) {
			if (v.ts < cutoff) recentReadCache.delete(k);
		}
	}
	recentReadCache.set(cacheKey, { ts: Date.now(), readAt: readAtIso });

	void markChatNotificationsReadForRide(userId, rideId).catch(() => {});

	return readAtIso;
}

export async function getOtherParticipantsMaxReadAt(
	rideId: string,
	excludeUserId: string
): Promise<string | null> {
	const [row] = await db
		.select({ readAt: chatReadCursor.readAt })
		.from(chatReadCursor)
		.where(and(eq(chatReadCursor.rideId, rideId), ne(chatReadCursor.userId, excludeUserId)))
		.orderBy(desc(chatReadCursor.readAt))
		.limit(1);

	return row ? row.readAt.toISOString() : null;
}
