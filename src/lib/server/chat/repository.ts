import { and, asc, desc, eq, gt, inArray, ne, or, sql } from 'drizzle-orm';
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
	if (afterId) {
		const [cursor] = await db
			.select({ id: rideMessage.id, createdAt: rideMessage.createdAt })
			.from(rideMessage)
			.where(and(eq(rideMessage.rideId, rideId), eq(rideMessage.id, afterId)))
			.limit(1);

		if (cursor) {
			const rows = await db
				.select()
				.from(rideMessage)
				.where(
					and(
						eq(rideMessage.rideId, rideId),
						or(
							gt(rideMessage.createdAt, cursor.createdAt),
							and(eq(rideMessage.createdAt, cursor.createdAt), gt(rideMessage.id, cursor.id))
						)
					)
				)
				.orderBy(asc(rideMessage.createdAt), asc(rideMessage.id));
			return rows.map(toDomainMessage);
		}
	}

	const rows = await db
		.select()
		.from(rideMessage)
		.where(eq(rideMessage.rideId, rideId))
		.orderBy(asc(rideMessage.createdAt), asc(rideMessage.id));

	return rows.map(toDomainMessage);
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

	let inserted: typeof rideMessage.$inferSelect;
	try {
		const [row] = await db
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
		inserted = row;
	} catch (e) {
		const pgCode = (e as { code?: string; cause?: { code?: string } })?.code ??
			(e as { cause?: { code?: string } })?.cause?.code;
		if (pgCode === '23505' && input.clientId) {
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
		throw e;
	}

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

export async function markRideAsRead(
	userId: string,
	rideId: string,
	at?: Date
): Promise<string> {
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

	void markChatNotificationsReadForRide(userId, rideId).catch(() => {});

	return readAtIso;
}

export async function getUnreadChatCountsForRides(
	userId: string,
	rideIds: string[]
): Promise<Map<string, number>> {
	const counts = new Map<string, number>();
	if (rideIds.length === 0) return counts;

	const rows = await db
		.select({
			rideId: rideMessage.rideId,
			unreadCount: sql<number>`count(*)::int`
		})
		.from(rideMessage)
		.leftJoin(
			chatReadCursor,
			and(eq(chatReadCursor.rideId, rideMessage.rideId), eq(chatReadCursor.userId, userId))
		)
		.where(
			and(
				inArray(rideMessage.rideId, rideIds),
				ne(rideMessage.senderId, userId),
				or(isNullCursor(), gt(rideMessage.createdAt, chatReadCursor.readAt))
			)
		)
		.groupBy(rideMessage.rideId);

	for (const r of rows) {
		counts.set(r.rideId, Number(r.unreadCount ?? 0));
	}
	return counts;
}

function isNullCursor() {
	return sql`${chatReadCursor.readAt} IS NULL`;
}

export async function getLatestMessagesForRides(
	rideIds: string[]
): Promise<Map<string, RideChatMessage>> {
	const latest = new Map<string, RideChatMessage>();
	if (rideIds.length === 0) return latest;

	// Fetch ordered by (ride_id, created_at DESC, id DESC) using DISTINCT ON for a single fast SQL pass
	const rows = await db
		.selectDistinctOn([rideMessage.rideId])
		.from(rideMessage)
		.where(inArray(rideMessage.rideId, rideIds))
		.orderBy(rideMessage.rideId, desc(rideMessage.createdAt), desc(rideMessage.id));

	for (const row of rows) {
		latest.set(row.rideId, toDomainMessage(row));
	}
	return latest;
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
