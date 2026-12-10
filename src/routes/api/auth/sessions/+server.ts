import { json, error } from '@sveltejs/kit';
import {
	listActiveUserSessions,
	revokeAllUserSessions,
	revokeUserSessionById,
	SESSION_COOKIE_NAME
} from '$lib/server/auth';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user) {
		throw error(401, 'Authentication required');
	}

	const sessions = await listActiveUserSessions(locals.user.id, locals.sessionId);
	return json({ sessions }, { status: 200 });
};

export const DELETE: RequestHandler = async ({ locals, request, cookies }) => {
	if (!locals.user) {
		throw error(401, 'Authentication required');
	}

	const body = await request.json().catch(() => ({}));
	const scope = body && typeof body === 'object' ? (body as { scope?: unknown }).scope : undefined;
	const sessionId =
		body && typeof body === 'object' ? (body as { sessionId?: unknown }).sessionId : undefined;

	if (scope === 'others') {
		const revoked = await revokeAllUserSessions(locals.user.id, locals.sessionId);
		return json({ ok: true, revoked }, { status: 200 });
	}

	if (typeof sessionId === 'string' && sessionId.trim()) {
		const ok = await revokeUserSessionById(locals.user.id, sessionId.trim());
		if (!ok) {
			return json({ error: 'NOT_FOUND', message: 'Sesiunea nu a fost găsită.' }, { status: 404 });
		}
		if (sessionId.trim() === locals.sessionId) {
			cookies.delete(SESSION_COOKIE_NAME, { path: '/' });
		}
		return json({ ok: true }, { status: 200 });
	}

	return json(
		{ error: 'INVALID_PAYLOAD', message: "Specify 'sessionId' or scope: 'others'" },
		{ status: 400 }
	);
};
