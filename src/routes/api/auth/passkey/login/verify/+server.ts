import { json } from '@sveltejs/kit';
import type { AuthenticationResponseJSON } from '@simplewebauthn/server';
import { createSession } from '$lib/server/auth';
import { finishPasskeyAuthentication } from '$lib/server/passkeys';
import { consumeRateLimit } from '$lib/server/rateLimit';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, cookies, url, getClientAddress }) => {
	const ip = getClientAddress();
	const rl = consumeRateLimit(`passkey:verify:${ip}`, 15, 15 * 60 * 1000);
	if (!rl.allowed) {
		return json(
			{ error: 'RATE_LIMITED', message: `Prea multe încercări. Încearcă din nou în ${rl.retryAfterSeconds}s.` },
			{ status: 429 }
		);
	}

	const body = await request.json().catch(() => null);
	if (
		!body ||
		typeof body !== 'object' ||
		typeof (body as { challengeId?: unknown }).challengeId !== 'string' ||
		!('response' in body)
	) {
		return json({ error: 'INVALID_PAYLOAD', message: 'Date Passkey invalide.' }, { status: 400 });
	}

	try {
		const { userId } = await finishPasskeyAuthentication(
			(body as { challengeId: string }).challengeId,
			(body as { response: AuthenticationResponseJSON }).response,
			url
		);

		await createSession(userId, cookies, {
			userAgent: request.headers.get('user-agent') ?? '',
			ipAddress: ip
		});

		return json({ verified: true }, { status: 200 });
	} catch (err) {
		return json(
			{ error: 'PASSKEY_AUTH_FAILED', message: (err as Error).message || 'Autentificare Passkey eșuată.' },
			{ status: 401 }
		);
	}
};
