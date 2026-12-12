import type { BookingStatus, RideStatus } from './types';

export type AnalyticsRange = '7d' | '30d' | '90d' | 'all';
export type AnalyticsScope = 'platform' | 'mine';
export type ExportDataset = 'summary' | 'rides' | 'bookings';
export type PeakHourSlot = '06-10' | '10-14' | '14-18' | '18-22' | '22-06';

// Conservative urban university commute estimate: 12 km/trip * 0.17 kg CO2/km
export const AVG_COMMUTE_KM = 12;
export const CO2_KG_PER_KM = 0.17;

export interface RawRideRow {
	id: string;
	driverId: string;
	driverUniversity: string;
	origin: string;
	destination: string;
	departureAt: Date;
	totalSeats: number;
	pricePerSeat: number;
	status: RideStatus;
	createdAt: Date;
}

export interface RawBookingRow {
	id: string;
	rideId: string;
	passengerId: string;
	status: BookingStatus;
	createdAt: Date;
	pricePerSeat?: number;
}

export interface TimeSeriesPoint {
	date: string; // YYYY-MM-DD
	rides: number;
	bookings: number;
	accepted: number;
}

export interface UniversityStat {
	university: string;
	rides: number;
	acceptedSeats: number;
	occupancyPct: number;
}

export interface RouteStat {
	route: string;
	origin: string;
	destination: string;
	rides: number;
	acceptedSeats: number;
	avgPriceRon: number;
}

export interface PeakHourStat {
	slot: PeakHourSlot;
	rides: number;
	seats: number;
}

export interface AnalyticsDeltas {
	ridesPct: number | null;
	occupancyPts: number | null;
	approvalPts: number | null;
	co2Pct: number | null;
}

export interface AnalyticsSummary {
	range: AnalyticsRange;
	scope: AnalyticsScope;
	university: string | null;
	availableUniversities: string[];
	totalRides: number;
	openRides: number;
	completedRides: number;
	cancelledRides: number;
	totalSeatsOffered: number;
	totalBookings: number;
	acceptedBookings: number;
	pendingBookings: number;
	rejectedBookings: number;
	cancelledBookings: number;
	occupancyRatePct: number;
	approvalRatePct: number;
	estimatedCo2SavedKg: number;
	estimatedSharedCostRon: number;
	avgPricePerSeatRon: number;
	deltas: AnalyticsDeltas | null;
	timeSeries: TimeSeriesPoint[];
	peakHours: PeakHourStat[];
	topUniversities: UniversityStat[];
	topRoutes: RouteStat[];
}

export function parseAnalyticsRange(raw: string | null | undefined): AnalyticsRange {
	if (raw === '7d' || raw === '30d' || raw === '90d' || raw === 'all') return raw;
	return '30d';
}

export function parseAnalyticsScope(raw: string | null | undefined): AnalyticsScope {
	return raw === 'mine' ? 'mine' : 'platform';
}

export function getRangeStartDate(range: AnalyticsRange, now: Date = new Date()): Date | null {
	if (range === 'all') return null;
	const days = range === '7d' ? 7 : range === '30d' ? 30 : 90;
	const start = new Date(now);
	start.setHours(0, 0, 0, 0);
	start.setDate(start.getDate() - (days - 1));
	return start;
}

export function getPreviousRangeWindow(
	range: AnalyticsRange,
	now: Date = new Date()
): { start: Date; end: Date } | null {
	const currentStart = getRangeStartDate(range, now);
	if (!currentStart) return null;
	const days = range === '7d' ? 7 : range === '30d' ? 30 : 90;
	const prevStart = new Date(currentStart);
	prevStart.setDate(prevStart.getDate() - days);
	return { start: prevStart, end: currentStart };
}

function toIsoDay(date: Date): string {
	const y = date.getFullYear();
	const m = String(date.getMonth() + 1).padStart(2, '0');
	const d = String(date.getDate()).padStart(2, '0');
	return `${y}-${m}-${d}`;
}

function round1(value: number): number {
	return Math.round(value * 10) / 10;
}

export function computeDeltaPct(current: number, previous: number): number | null {
	if (previous === 0 && current === 0) return null;
	if (previous === 0) return 100;
	return round1(((current - previous) / previous) * 100);
}

export function getPeakHourSlot(date: Date): PeakHourSlot {
	const h = date.getHours();
	if (h >= 6 && h < 10) return '06-10';
	if (h >= 10 && h < 14) return '10-14';
	if (h >= 14 && h < 18) return '14-18';
	if (h >= 18 && h < 22) return '18-22';
	return '22-06';
}

const PEAK_SLOT_ORDER: PeakHourSlot[] = ['06-10', '10-14', '14-18', '18-22', '22-06'];

function computeCoreMetrics(rides: RawRideRow[], bookings: RawBookingRow[]) {
	let totalSeatsOffered = 0;
	for (const r of rides) {
		if (r.status !== 'cancelled') {
			totalSeatsOffered += r.totalSeats;
		}
	}

	let acceptedBookings = 0;
	let rejectedBookings = 0;
	for (const b of bookings) {
		if (b.status === 'accepted') acceptedBookings += 1;
		else if (b.status === 'rejected') rejectedBookings += 1;
	}

	const occupancyRatePct =
		totalSeatsOffered > 0
			? round1(Math.min(100, (acceptedBookings / totalSeatsOffered) * 100))
			: 0;
	const decided = acceptedBookings + rejectedBookings;
	const approvalRatePct = decided > 0 ? round1((acceptedBookings / decided) * 100) : 0;
	const estimatedCo2SavedKg = round1(acceptedBookings * AVG_COMMUTE_KM * CO2_KG_PER_KM);

	return {
		totalRides: rides.length,
		occupancyRatePct,
		approvalRatePct,
		estimatedCo2SavedKg
	};
}

export function computeAnalyticsSummary(params: {
	rides: RawRideRow[];
	bookings: RawBookingRow[];
	range: AnalyticsRange;
	scope: AnalyticsScope;
	university?: string | null;
	availableUniversities?: string[];
	previousRides?: RawRideRow[];
	previousBookings?: RawBookingRow[];
	now?: Date;
}): AnalyticsSummary {
	const now = params.now ?? new Date();
	const { rides, bookings, range, scope } = params;

	const rideMap = new Map<string, RawRideRow>();
	let openRides = 0;
	let completedRides = 0;
	let cancelledRides = 0;
	let totalSeatsOffered = 0;
	let totalPriceSum = 0;

	const peakMap = new Map<PeakHourSlot, { rides: number; seats: number }>(
		PEAK_SLOT_ORDER.map((slot) => [slot, { rides: 0, seats: 0 }])
	);

	let activeRidesCount = 0;

	for (const r of rides) {
		rideMap.set(r.id, r);
		if (r.status === 'open') openRides += 1;
		else if (r.status === 'completed') completedRides += 1;
		else if (r.status === 'cancelled') cancelledRides += 1;

		if (r.status !== 'cancelled') {
			activeRidesCount += 1;
			totalSeatsOffered += r.totalSeats;
			totalPriceSum += r.pricePerSeat;

			const slot = getPeakHourSlot(r.departureAt);
			const bucket = peakMap.get(slot)!;
			bucket.rides += 1;
			bucket.seats += r.totalSeats;
		}
	}

	let acceptedBookings = 0;
	let pendingBookings = 0;
	let rejectedBookings = 0;
	let cancelledBookings = 0;
	let estimatedSharedCostRon = 0;

	const acceptedByRide = new Map<string, number>();

	for (const b of bookings) {
		if (b.status === 'accepted') {
			acceptedBookings += 1;
			acceptedByRide.set(b.rideId, (acceptedByRide.get(b.rideId) ?? 0) + 1);
			const price = b.pricePerSeat ?? rideMap.get(b.rideId)?.pricePerSeat;
			if (typeof price === 'number') {
				estimatedSharedCostRon += price;
			}
		} else if (b.status === 'pending') {
			pendingBookings += 1;
		} else if (b.status === 'rejected') {
			rejectedBookings += 1;
		} else if (b.status === 'cancelled') {
			cancelledBookings += 1;
		}
	}

	const core = computeCoreMetrics(rides, bookings);
	const avgPricePerSeatRon = activeRidesCount > 0 ? round1(totalPriceSum / activeRidesCount) : 0;

	let deltas: AnalyticsDeltas | null = null;
	if (range !== 'all' && params.previousRides && params.previousBookings) {
		const prev = computeCoreMetrics(params.previousRides, params.previousBookings);
		deltas = {
			ridesPct: computeDeltaPct(core.totalRides, prev.totalRides),
			occupancyPts:
				core.totalRides === 0 && prev.totalRides === 0
					? null
					: round1(core.occupancyRatePct - prev.occupancyRatePct),
			approvalPts:
				core.approvalRatePct === 0 && prev.approvalRatePct === 0
					? null
					: round1(core.approvalRatePct - prev.approvalRatePct),
			co2Pct: computeDeltaPct(core.estimatedCo2SavedKg, prev.estimatedCo2SavedKg)
		};
	}

	// Build daily time-series
	const buckets = new Map<string, TimeSeriesPoint>();
	const daysToSeed = range === '7d' ? 7 : range === '30d' ? 14 : range === '90d' ? 30 : 0;

	if (daysToSeed > 0) {
		for (let i = daysToSeed - 1; i >= 0; i--) {
			const d = new Date(now);
			d.setDate(d.getDate() - i);
			const key = toIsoDay(d);
			buckets.set(key, { date: key, rides: 0, bookings: 0, accepted: 0 });
		}
	}

	for (const r of rides) {
		const key = toIsoDay(r.createdAt);
		const bucket = buckets.get(key) ?? { date: key, rides: 0, bookings: 0, accepted: 0 };
		bucket.rides += 1;
		buckets.set(key, bucket);
	}

	for (const b of bookings) {
		const key = toIsoDay(b.createdAt);
		const bucket = buckets.get(key) ?? { date: key, rides: 0, bookings: 0, accepted: 0 };
		bucket.bookings += 1;
		if (b.status === 'accepted') bucket.accepted += 1;
		buckets.set(key, bucket);
	}

	const timeSeries = Array.from(buckets.values())
		.sort((a, b) => a.date.localeCompare(b.date))
		.slice(-30);

	// Peak hours breakdown
	const peakHours: PeakHourStat[] = PEAK_SLOT_ORDER.map((slot) => ({
		slot,
		rides: peakMap.get(slot)!.rides,
		seats: peakMap.get(slot)!.seats
	}));

	// University breakdown
	const uniMap = new Map<string, { rides: number; seats: number; accepted: number }>();
	for (const r of rides) {
		if (r.status === 'cancelled') continue;
		const key = r.driverUniversity || 'Other';
		const entry = uniMap.get(key) ?? { rides: 0, seats: 0, accepted: 0 };
		entry.rides += 1;
		entry.seats += r.totalSeats;
		entry.accepted += acceptedByRide.get(r.id) ?? 0;
		uniMap.set(key, entry);
	}

	const topUniversities: UniversityStat[] = Array.from(uniMap.entries())
		.map(([university, stat]) => ({
			university,
			rides: stat.rides,
			acceptedSeats: stat.accepted,
			occupancyPct: stat.seats > 0 ? round1(Math.min(100, (stat.accepted / stat.seats) * 100)) : 0
		}))
		.sort((a, b) => b.rides - a.rides || b.acceptedSeats - a.acceptedSeats)
		.slice(0, 6);

	// Top routes breakdown
	const routeMap = new Map<
		string,
		{ origin: string; destination: string; rides: number; accepted: number; priceSum: number }
	>();
	for (const r of rides) {
		if (r.status === 'cancelled') continue;
		const key = `${r.origin.trim()} -> ${r.destination.trim()}`;
		const entry = routeMap.get(key) ?? {
			origin: r.origin.trim(),
			destination: r.destination.trim(),
			rides: 0,
			accepted: 0,
			priceSum: 0
		};
		entry.rides += 1;
		entry.accepted += acceptedByRide.get(r.id) ?? 0;
		entry.priceSum += r.pricePerSeat;
		routeMap.set(key, entry);
	}

	const topRoutes: RouteStat[] = Array.from(routeMap.entries())
		.map(([route, stat]) => ({
			route,
			origin: stat.origin,
			destination: stat.destination,
			rides: stat.rides,
			acceptedSeats: stat.accepted,
			avgPriceRon: stat.rides > 0 ? round1(stat.priceSum / stat.rides) : 0
		}))
		.sort((a, b) => b.rides - a.rides || b.acceptedSeats - a.acceptedSeats)
		.slice(0, 6);

	return {
		range,
		scope,
		university: params.university ?? null,
		availableUniversities: params.availableUniversities ?? Array.from(uniMap.keys()).sort(),
		totalRides: rides.length,
		openRides,
		completedRides,
		cancelledRides,
		totalSeatsOffered,
		totalBookings: bookings.length,
		acceptedBookings,
		pendingBookings,
		rejectedBookings,
		cancelledBookings,
		occupancyRatePct: core.occupancyRatePct,
		approvalRatePct: core.approvalRatePct,
		estimatedCo2SavedKg: core.estimatedCo2SavedKg,
		estimatedSharedCostRon,
		avgPricePerSeatRon,
		deltas,
		timeSeries,
		peakHours,
		topUniversities,
		topRoutes
	};
}

/**
 * Escapes a single CSV cell per RFC 4180 and neutralizes spreadsheet formula injection.
 */
export function escapeCsvCell(value: unknown): string {
	let str = value === null || value === undefined ? '' : String(value);
	if (/^[\t\r\n ]*[=+\-@]/.test(str)) {
		str = `'${str}`;
	}
	if (/[",\n\r]/.test(str)) {
		return `"${str.replace(/"/g, '""')}"`;
	}
	return str;
}

export function buildCsvDocument(headers: string[], rows: unknown[][]): string {
	const lines = [
		headers.map(escapeCsvCell).join(','),
		...rows.map((row) => row.map(escapeCsvCell).join(','))
	];
	// Prefix with UTF-8 BOM for clean Excel/LibreOffice diacritics support
	return `\uFEFF${lines.join('\r\n')}\r\n`;
}
