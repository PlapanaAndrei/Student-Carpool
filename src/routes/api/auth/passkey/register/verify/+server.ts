import { json, error } from '@sveltejs/kit';
import type { RegistrationResponseJSON } from '@simplewebauthn/server';
import { DomainError } from '$lib/domain/types';
import { finishPasskeyRegistration } from '$lib/server/passkeys';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals, request, url }) => {
	if (!locals.user) {
		throw error(401, 'Authentication required');
	}

	const body = await request.json().catch(() => null);
	if (!body || typeof body !== 'object' || !('response' in body)) {
		return json({ error: 'INVALID_PAYLOAD', message: 'Invalid WebAuthn response.' }, { status: 400 });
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
		const code = err instanceof DomainError ? err.code : 'PASSKEY_REG_FAILED';
		return json(
			{ error: code, message: 'Passkey registration failed.' },
			{ status: 400 }
		);
	}
};
