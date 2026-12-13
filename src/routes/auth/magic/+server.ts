import { redirect } from '@sveltejs/kit';
import { eq, isNull, and } from 'drizzle-orm';
import { consumeAuthToken, createSession } from '$lib/server/auth';
import { db } from '$lib/server/db';
import { appUser } from '$lib/server/db/schema.carpool';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, cookies, request, getClientAddress, setHeaders }) => {
	setHeaders({ 'Referrer-Policy': 'no-referrer' });

	const token = url.searchParams.get('token');
	if (!token) {
		throw redirect(303, '/login?error=invalid_magic_link');
	}

	const consumed = await consumeAuthToken(token, 'magic_link');
	if (!consumed) {
		throw redirect(303, '/login?error=expired_magic_link');
	}

	// Clicking a magic link sent to the institutional email also confirms email ownership
	await db
		.update(appUser)
		.set({ emailVerifiedAt: new Date() })
		.where(and(eq(appUser.id, consumed.userId), isNull(appUser.emailVerifiedAt)));

	await createSession(consumed.userId, cookies, {
		userAgent: request.headers.get('user-agent') ?? '',
		ipAddress: getClientAddress()
	});

	throw redirect(303, '/');
};
