import { fail, redirect } from '@sveltejs/kit';
import { listActiveUserSessions } from '$lib/server/auth';
import { deleteUserPasskey, listUserPasskeys } from '$lib/server/passkeys';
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
			return fail(401, { error: 'Autentificare necesară.' });
		}

		const formData = await request.formData();
		const passkeyId = formData.get('passkeyId');
		if (typeof passkeyId !== 'string' || !passkeyId.trim()) {
			return fail(400, { error: 'Passkey invalid.' });
		}

		const ok = await deleteUserPasskey(locals.user.id, passkeyId.trim());
		if (!ok) {
			return fail(404, { error: 'Passkey-ul nu a fost găsit.' });
		}

		return { deleted: true };
	}
};
