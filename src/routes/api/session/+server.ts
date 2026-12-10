import { json } from '@sveltejs/kit';
import { invalidateSession, SESSION_COOKIE_NAME } from '$lib/server/auth';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, cookies }) => {
	const body = await request.json().catch(() => null);
	const action = body && typeof body === 'object' ? (body as { action?: unknown }).action : null;

	if (action === 'logout') {
		const token = cookies.get(SESSION_COOKIE_NAME);
		await invalidateSession(token, cookies);
		return json({ authenticated: false, user: null }, { status: 200 });
	}

	return json({ error: 'INVALID_ACTION', message: "Action must be 'logout'" }, { status: 400 });
};
