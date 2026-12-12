import { error } from '@sveltejs/kit';
import {
	buildCsvDocument,
	parseAnalyticsRange,
	parseAnalyticsScope,
	type ExportDataset
} from '$lib/domain/analytics';
import { loadAnalyticsDataset } from '$lib/server/analytics/repository';
import type { RequestHandler } from './$types';

function parseDataset(raw: string | null): ExportDataset {
	if (raw === 'rides' || raw === 'bookings') return raw;
	return 'summary';
}

function maskNameForPlatformScope(name: string, ownerId: string, viewerId: string, scope: string): string {
	if (scope === 'mine' || ownerId === viewerId) return name;
	const parts = name.trim().split(/\s+/).filter(Boolean);
	if (parts.length === 0) return 'Student';
	return parts.map((p) => `${p[0]?.toUpperCase() ?? ''}.`).join(' ');
}

export const GET: RequestHandler = async ({ locals, url }) => {
	if (!locals.user) {
		throw error(401, 'Authentication required');
	}

	const viewerId = locals.user.id;
	const range = parseAnalyticsRange(url.searchParams.get('range'));
	const scope = parseAnalyticsScope(url.searchParams.get('scope'));
	const dataset = parseDataset(url.searchParams.get('dataset'));
	const university = url.searchParams.get('university');

	const data = await loadAnalyticsDataset({
		userId: viewerId,
		range,
		scope,
		university
	});

	let csv = '';
	if (dataset === 'rides') {
		csv = buildCsvDocument(
			[
				'Ride ID',
				'Driver',
				'University',
				'Origin',
				'Destination',
				'Departure',
				'Total Seats',
				'Price (RON)',
				'Status',
				'Created At'
			],
			data.rides.map((r) => [
				r.id,
				maskNameForPlatformScope(r.driverName, r.driverId, viewerId, scope),
				r.driverUniversity,
				r.origin,
				r.destination,
				r.departureAt.toISOString(),
				r.totalSeats,
				r.pricePerSeat,
				r.status,
				r.createdAt.toISOString()
			])
		);
	} else if (dataset === 'bookings') {
		csv = buildCsvDocument(
			[
				'Booking ID',
				'Ride ID',
				'Passenger',
				'Origin',
				'Destination',
				'Price (RON)',
				'Status',
				'Created At'
			],
			data.bookings.map((b) => [
				b.id,
				b.rideId,
				maskNameForPlatformScope(b.passengerName, b.passengerId, viewerId, scope),
				b.origin,
				b.destination,
				b.pricePerSeat,
				b.status,
				b.createdAt.toISOString()
			])
		);
	} else {
		const s = data.summary;
		csv = buildCsvDocument(
			['Metric', 'Value'],
			[
				['Range', s.range],
				['Scope', s.scope],
				['University Filter', s.university ?? 'All'],
				['Total Rides', s.totalRides],
				['Open Rides', s.openRides],
				['Completed Rides', s.completedRides],
				['Cancelled Rides', s.cancelledRides],
				['Total Seats Offered', s.totalSeatsOffered],
				['Total Bookings', s.totalBookings],
				['Accepted Bookings', s.acceptedBookings],
				['Pending Bookings', s.pendingBookings],
				['Rejected Bookings', s.rejectedBookings],
				['Cancelled Bookings', s.cancelledBookings],
				['Seat Occupancy Rate (%)', s.occupancyRatePct],
				['Booking Approval Rate (%)', s.approvalRatePct],
				['Average Price Per Seat (RON)', s.avgPricePerSeatRon],
				['Estimated Shared Cost (RON)', s.estimatedSharedCostRon],
				['Estimated CO2 Saved (kg)', s.estimatedCo2SavedKg]
			]
		);
	}

	const stamp = new Date().toISOString().slice(0, 10);
	const filename = `studentcarpool-${dataset}-${scope}-${range}-${stamp}.csv`;

	return new Response(csv, {
		status: 200,
		headers: {
			'Content-Type': 'text/csv; charset=utf-8',
			'Content-Disposition': `attachment; filename="${filename}"`,
			'Cache-Control': 'no-store'
		}
	});
};
