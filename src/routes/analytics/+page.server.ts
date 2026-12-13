import { redirect } from '@sveltejs/kit';
import { parseAnalyticsRange, parseAnalyticsScope } from '$lib/domain/analytics';
import { loadAnalyticsDataset } from '$lib/server/analytics/repository';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	if (!locals.user) {
		throw redirect(303, '/login?redirectTo=/analytics');
	}

	const range = parseAnalyticsRange(url.searchParams.get('range'));
	const scope = parseAnalyticsScope(url.searchParams.get('scope'));
	const university = url.searchParams.get('university');

	const { summary } = await loadAnalyticsDataset({
		userId: locals.user.id,
		range,
		scope,
		university
	});

	return { summary };
};
