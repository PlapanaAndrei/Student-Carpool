import { json } from '@sveltejs/kit';
import { beginPasskeyAuthentication } from '$lib/server/passkeys';
import { consumeRateLimit } from '$lib/server/rateLimit';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, url, getClientAddress }) => {
	const ip = getClientAddress();
	const rl = consumeRateLimit(`passkey:opts:${ip}`, 20, 15 * 60 * 1000);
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

	const body = await request.json().catch(() => ({}));
	const email =
		body && typeof body === 'object' && typeof (body as { email?: unknown }).email === 'string'
			? (body as { email: string }).email
			: undefined;

	const result = await beginPasskeyAuthentication(email, url);
	return json(result, { status: 200 });
};
