import { json, error } from '@sveltejs/kit';
import type { RegistrationResponseJSON } from '@simplewebauthn/server';
import { finishPasskeyRegistration } from '$lib/server/passkeys';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals, request, url }) => {
	if (!locals.user) {
		throw error(401, 'Authentication required');
	}

	const body = await request.json().catch(() => null);
	if (!body || typeof body !== 'object' || !('response' in body)) {
		return json({ error: 'INVALID_PAYLOAD', message: 'Răspuns WebAuthn invalid.' }, { status: 400 });
	}

	try {
		const created = await finishPasskeyRegistration(
			locals.user.id,
			(body as { response: RegistrationResponseJSON }).response,
			typeof (body as { name?: unknown }).name === 'string'
				? (body as { name: string }).name
				: undefined,
			url
		);
		return json({ verified: true, passkey: created }, { status: 201 });
	} catch (err) {
		return json(
			{ error: 'PASSKEY_REG_FAILED', message: (err as Error).message || 'Eroare Passkey.' },
			{ status: 400 }
		);
	}
};
