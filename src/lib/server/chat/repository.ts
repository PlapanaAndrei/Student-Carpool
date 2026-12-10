import { and, asc, desc, eq, ne } from 'drizzle-orm';
import type { RideChatMessage } from '$lib/domain/chat';
import { db } from '$lib/server/db';
import { chatReadCursor, rideMessage } from '$lib/server/db/schema.carpool';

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
		.orderBy(asc(rideMessage.createdAt));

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
): Promise<RideChatMessage> {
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

export async function markRideAsRead(
	userId: string,
	rideId: string,
	at: Date = new Date()
): Promise<string> {
	await db
		.insert(chatReadCursor)
		.values({ userId, rideId, readAt: at })
		.onConflictDoUpdate({
			target: [chatReadCursor.userId, chatReadCursor.rideId],
			set: { readAt: at }
		});

	return at.toISOString();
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
