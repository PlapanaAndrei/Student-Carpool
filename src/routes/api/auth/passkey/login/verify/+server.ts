import { json } from '@sveltejs/kit';
import type { AuthenticationResponseJSON } from '@simplewebauthn/server';
import { DomainError } from '$lib/domain/types';
import { createSession } from '$lib/server/auth';
import { finishPasskeyAuthentication } from '$lib/server/passkeys';
import { consumeRateLimit } from '$lib/server/rateLimit';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, cookies, url, getClientAddress }) => {
	const ip = getClientAddress();
	const rl = consumeRateLimit(`passkey:verify:${ip}`, 15, 15 * 60 * 1000);
	if (!rl.allowed) {
		return json(
			{
				error: 'RATE_LIMITED',
				retryAfterSeconds: rl.retryAfterSeconds,
				message: `Too many attempts. Try again in ${rl.retryAfterSeconds}s.`
			},
			{ status: 429 }
		);
	}

	const body = await request.json().catch(() => null);
	const responseObj =
		body && typeof body === 'object' ? (body as { response?: unknown }).response : null;
	if (
		!body ||
		typeof body !== 'object' ||
		typeof (body as { challengeId?: unknown }).challengeId !== 'string' ||
		!responseObj ||
		typeof responseObj !== 'object' ||
		typeof (responseObj as { id?: unknown }).id !== 'string'
	) {
		return json({ error: 'INVALID_PAYLOAD', message: 'Invalid passkey payload.' }, { status: 400 });
	}

	try {
		const { userId } = await finishPasskeyAuthentication(
			(body as { challengeId: string }).challengeId,
			responseObj as AuthenticationResponseJSON,
			url
		);

		await createSession(userId, cookies, {
			userAgent: request.headers.get('user-agent') ?? '',
			ipAddress: ip
		});

		return json({ verified: true }, { status: 200 });
	} catch (err) {
		const code = err instanceof DomainError ? err.code : 'PASSKEY_AUTH_FAILED';
		return json(
			{ error: code, message: 'Passkey authentication failed.' },
			{ status: 401 }
		);
	}
};
