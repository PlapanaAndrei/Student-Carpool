import { normalizeForSearch } from '../utils/format';
import { distanceKm, parseCoordinates, type Coordinates } from './geo';
import { DomainError } from './types';

export const RIDE_SORTS = ['soonest', 'price', 'seats', 'distance'] as const;
export type RideSort = (typeof RIDE_SORTS)[number];

export interface RideSearchFilters {
	origin?: string;
	destination?: string;
	date?: string;
	timeFrom?: string;
	timeTo?: string;
	maxPrice?: number;
	near?: Coordinates;
	radiusKm?: number;
	sort?: RideSort;
}

export interface SearchableRide {
	origin: string;
	destination: string;
	departureAt: Date | string;
	pricePerSeat: number;
	availableSeats: number;
	meetingLat: number | null;
	meetingLng: number | null;
}

export const DEFAULT_RADIUS_KM = 5;

const localFormatter = new Intl.DateTimeFormat('en-CA', {
	timeZone: 'Europe/Bucharest',
	year: 'numeric',
	month: '2-digit',
	day: '2-digit',
	hour: '2-digit',
	minute: '2-digit',
	hourCycle: 'h23'
});

function toLocalParts(value: Date | string): { date: string; time: string } {
	const parts = Object.fromEntries(
		localFormatter.formatToParts(new Date(value)).map((p) => [p.type, p.value])
	);
	return {
		date: `${parts.year}-${parts.month}-${parts.day}`,
		time: `${parts.hour}:${parts.minute}`
	};
}

function matchesText(value: string, query?: string): boolean {
	return !query || normalizeForSearch(value).includes(normalizeForSearch(query));
}

export function distanceFromRide(ride: SearchableRide, point?: Coordinates): number | null {
	if (!point || ride.meetingLat === null || ride.meetingLng === null) return null;
	return distanceKm(point, { lat: ride.meetingLat, lng: ride.meetingLng });
}

export function matchesFilters(ride: SearchableRide, filters: RideSearchFilters): boolean {
	const { date, time } = toLocalParts(ride.departureAt);

	if (!matchesText(ride.origin, filters.origin)) return false;
	if (!matchesText(ride.destination, filters.destination)) return false;
	if (filters.date && date !== filters.date) return false;
	if (filters.timeFrom && time < filters.timeFrom) return false;
	if (filters.timeTo && time > filters.timeTo) return false;
	if (filters.maxPrice !== undefined && ride.pricePerSeat > filters.maxPrice) return false;

	if (filters.near) {
		const distance = distanceFromRide(ride, filters.near);
		if (distance === null || distance > (filters.radiusKm ?? DEFAULT_RADIUS_KM)) return false;
	}
	return true;
}

export function sortRides<T extends SearchableRide>(
	rides: T[],
	sort: RideSort = 'soonest',
	near?: Coordinates
): T[] {
	const byDeparture = (a: T, b: T) =>
		new Date(a.departureAt).getTime() - new Date(b.departureAt).getTime();
	const distanceOf = (r: T) => distanceFromRide(r, near) ?? Number.MAX_SAFE_INTEGER;

	const comparators: Record<RideSort, (a: T, b: T) => number> = {
		soonest: byDeparture,
		price: (a, b) => a.pricePerSeat - b.pricePerSeat,
		seats: (a, b) => b.availableSeats - a.availableSeats,
		distance: (a, b) => distanceOf(a) - distanceOf(b)
	};

	return [...rides].sort((a, b) => comparators[sort](a, b) || byDeparture(a, b));
}

function invalidFilter(name: string): DomainError {
	return new DomainError('INVALID_FILTER', `Invalid search filter: ${name}.`);
}

export function parseSearchParams(params: URLSearchParams): RideSearchFilters {
	const text = (name: string) => params.get(name)?.trim() || undefined;

	const matching = (name: string, pattern: RegExp) => {
		const value = text(name);
		if (value && !pattern.test(value)) throw invalidFilter(name);
		return value;
	};

	const positiveNumber = (name: string) => {
		const value = text(name);
		if (value === undefined) return undefined;
		const parsed = Number(value);
		if (!Number.isFinite(parsed) || parsed < 0) throw invalidFilter(name);
		return parsed;
	};

	const sort = text('sort');
	if (sort && !RIDE_SORTS.includes(sort as RideSort)) throw invalidFilter('sort');

	const time = /^([01]\d|2[0-3]):[0-5]\d$/;

	return {
		origin: text('origin'),
		destination: text('destination'),
		date: matching('date', /^\d{4}-\d{2}-\d{2}$/),
		timeFrom: matching('timeFrom', time),
		timeTo: matching('timeTo', time),
		maxPrice: positiveNumber('maxPrice'),
		near: parseCoordinates(params.get('lat'), params.get('lng')) ?? undefined,
		radiusKm: positiveNumber('radiusKm'),
		sort: sort as RideSort | undefined
	};
}