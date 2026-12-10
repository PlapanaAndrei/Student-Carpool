import { fail, redirect } from '@sveltejs/kit';
import { listActiveUserSessions } from '$lib/server/auth';
import { deleteUserPasskey, listUserPasskeys } from '$lib/server/passkeys';
import * as m from '$lib/paraglide/messages';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) {
		throw redirect(303, '/login?redirectTo=/settings/security');
	}

	const [sessions, passkeys] = await Promise.all([
		listActiveUserSessions(locals.user.id, locals.sessionId),
		listUserPasskeys(locals.user.id)
	]);

	return {
		user: locals.user,
		sessions,
		passkeys
	};
};

export const actions: Actions = {
	deletePasskey: async ({ locals, request }) => {
		if (!locals.user) {
			return fail(401, { error: m.auth_err_auth_required() });
		}

		const formData = await request.formData();
		const passkeyId = formData.get('passkeyId');
		if (typeof passkeyId !== 'string' || !passkeyId.trim()) {
			return fail(400, { error: m.security_passkey_invalid() });
		}

		const ok = await deleteUserPasskey(locals.user.id, passkeyId.trim());
		if (!ok) {
			return fail(404, { error: m.security_passkey_not_found() });
		}

		return { deleted: true };
	}
};
