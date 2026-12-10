import { json, error } from '@sveltejs/kit';
import { beginPasskeyRegistration } from '$lib/server/passkeys';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals, url }) => {
	if (!locals.user) {
		throw error(401, 'Authentication required');
	}

	const options = await beginPasskeyRegistration(locals.user, url);
	return json(options, { status: 200 });
};
