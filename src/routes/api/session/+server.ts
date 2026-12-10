import { json } from '@sveltejs/kit';
import { authenticateByInstitutionalEmail } from '$lib/server/users';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, cookies }) => {
	const body = await request.json().catch(() => null);
	if (!body || typeof body !== 'object') {
		return json({ error: 'INVALID_PAYLOAD', message: 'Invalid JSON payload' }, { status: 400 });
	}

	const action = (body as { action?: unknown }).action;

	if (action === 'logout') {
		cookies.delete('sc_session_uid', { path: '/' });
		return json({ authenticated: false, user: null }, { status: 200 });
	}

	if (action === 'login') {
		const rawEmail = (body as { email?: unknown }).email;
		const rawName = (body as { name?: unknown }).name;

		if (typeof rawEmail !== 'string' || !rawEmail.trim()) {
			return json(
				{ error: 'INVALID_EMAIL', message: 'Introdu o adresă de e-mail instituțională.' },
				{ status: 400 }
			);
		}

		const user = await authenticateByInstitutionalEmail(
			rawEmail,
			typeof rawName === 'string' ? rawName : undefined
		);

		if (!user) {
			return json(
				{
					error: 'UNAUTHORIZED_DOMAIN',
					message: 'Sunt acceptate exclusiv adrese de e-mail instituționale universitare (ex: @s.unibuc.ro, @stud.ubbcluj.ro, @stud.acs.upb.ro).'
				},
				{ status: 403 }
			);
		}

		cookies.set('sc_session_uid', user.id, {
			path: '/',
			httpOnly: true,
			sameSite: 'lax',
			maxAge: 60 * 60 * 24 * 7
		});

		return json({ authenticated: true, user }, { status: 200 });
	}

	return json(
		{ error: 'INVALID_ACTION', message: "Action must be 'login' or 'logout'" },
		{ status: 400 }
	);
};
