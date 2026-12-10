import { json, error } from '@sveltejs/kit';
import { parseAnalyticsRange, parseAnalyticsScope } from '$lib/domain/analytics';
import { loadAnalyticsDataset } from '$lib/server/analytics/repository';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, url }) => {
	if (!locals.user) {
		throw error(401, 'Authentication required');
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

	return json({ summary });
};
