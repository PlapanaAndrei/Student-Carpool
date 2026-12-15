import { normalizeForSearch } from '$lib/utils/format';
import { distanceKm, parseCoordinates, type Coordinates } from './geo';
import { DomainError } from './types';

export const DEFAULT_RADIUS_KM = 10;

export type RideSort = 'soonest' | 'price' | 'seats' | 'distance';

export interface RideSearchFilters {
	origin?: string;
	destination?: string;
	date?: string; // YYYY-MM-DD
	timeFrom?: string; // HH:MM
	timeTo?: string; // HH:MM
	maxPrice?: number;
	near?: Coordinates;
	radiusKm?: number;
}

export interface ParsedRideSearchParams extends RideSearchFilters {
	sort: RideSort;
}

export interface SearchableRideRecord {
	origin: string;
	destination: string;
	departureAt: string | Date;
	pricePerSeat: number;
	availableSeats: number;
	meetingLat: number | null;
	meetingLng: number | null;
}

function getLocalIsoDate(d: Date): string {
	const yyyy = d.getFullYear();
	const mm = String(d.getMonth() + 1).padStart(2, '0');
	const dd = String(d.getDate()).padStart(2, '0');
	return `${yyyy}-${mm}-${dd}`;
}

function getLocalTimeHHMM(d: Date): string {
	const hh = String(d.getHours()).padStart(2, '0');
	const mm = String(d.getMinutes()).padStart(2, '0');
	return `${hh}:${mm}`;
}

export function distanceFromRide(
	ride: Pick<SearchableRideRecord, 'meetingLat' | 'meetingLng'>,
	near?: Coordinates
): number | null {
	if (!near || ride.meetingLat === null || ride.meetingLng === null) return null;
	return distanceKm(near, { lat: ride.meetingLat, lng: ride.meetingLng });
}

export function parseSearchParams(searchParams: URLSearchParams): ParsedRideSearchParams {
	const origin = searchParams.get('origin')?.trim() || undefined;
	const destination = searchParams.get('destination')?.trim() || undefined;
	const date = searchParams.get('date')?.trim() || undefined;
	if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
		throw new DomainError('INVALID_FILTER', 'Date must be in YYYY-MM-DD format.');
	}
	const timeFrom = searchParams.get('timeFrom')?.trim() || undefined;
	if (timeFrom && !/^\d{2}:\d{2}$/.test(timeFrom)) {
		throw new DomainError('INVALID_FILTER', 'timeFrom must be in HH:MM format.');
	}
	const timeTo = searchParams.get('timeTo')?.trim() || undefined;
	if (timeTo && !/^\d{2}:\d{2}$/.test(timeTo)) {
		throw new DomainError('INVALID_FILTER', 'timeTo must be in HH:MM format.');
	}

	const rawMaxPrice = searchParams.get('maxPrice');
	let maxPrice: number | undefined;
	if (rawMaxPrice !== null && rawMaxPrice.trim() !== '') {
		const parsed = Number(rawMaxPrice);
		if (!Number.isFinite(parsed) || parsed < 0) {
			throw new DomainError('INVALID_PRICE', 'Max price must be a non-negative number.');
		}
		maxPrice = parsed;
	}

	const near = parseCoordinates(searchParams.get('lat'), searchParams.get('lng')) ?? undefined;

	const rawRadius = searchParams.get('radiusKm');
	let radiusKm: number | undefined;
	if (rawRadius !== null && rawRadius.trim() !== '') {
		const parsed = Number(rawRadius);
		if (!Number.isFinite(parsed) || parsed <= 0) {
			throw new DomainError('INVALID_RADIUS', 'Radius must be a positive number.');
		}
		radiusKm = parsed;
	} else if (near) {
		radiusKm = DEFAULT_RADIUS_KM;
	}

	const rawSort = searchParams.get('sort')?.trim();
	const sort: RideSort =
		rawSort === 'price' || rawSort === 'seats' || rawSort === 'distance' ? rawSort : 'soonest';

	return {
		origin,
		destination,
		date,
		timeFrom,
		timeTo,
		maxPrice,
		near,
		radiusKm,
		sort
	};
}

export function matchesFilters(ride: SearchableRideRecord, filters: RideSearchFilters): boolean {
	if (filters.origin?.trim()) {
		if (!normalizeForSearch(ride.origin).includes(normalizeForSearch(filters.origin))) {
			return false;
		}
	}

	if (filters.destination?.trim()) {
		if (!normalizeForSearch(ride.destination).includes(normalizeForSearch(filters.destination))) {
			return false;
		}
	}

	const departure = ride.departureAt instanceof Date ? ride.departureAt : new Date(ride.departureAt);
	if (Number.isNaN(departure.getTime())) return false;

	if (filters.date?.trim()) {
		if (getLocalIsoDate(departure) !== filters.date.trim()) return false;
	}

	const hhmm = getLocalTimeHHMM(departure);
	if (filters.timeFrom?.trim() && hhmm < filters.timeFrom.trim()) return false;
	if (filters.timeTo?.trim() && hhmm > filters.timeTo.trim()) return false;

	if (
		typeof filters.maxPrice === 'number' &&
		Number.isFinite(filters.maxPrice) &&
		ride.pricePerSeat > filters.maxPrice
	) {
		return false;
	}

	if (filters.near) {
		const dist = distanceFromRide(ride, filters.near);
		const limit = filters.radiusKm ?? DEFAULT_RADIUS_KM;
		if (dist === null || dist > limit) return false;
	}

	return true;
}

export function sortRides<T extends SearchableRideRecord>(
	rides: T[],
	sortBy: RideSort,
	near?: Coordinates
): T[] {
	return [...rides].sort((a, b) => {
		const aTime = (a.departureAt instanceof Date ? a.departureAt : new Date(a.departureAt)).getTime();
		const bTime = (b.departureAt instanceof Date ? b.departureAt : new Date(b.departureAt)).getTime();

		if (sortBy === 'price') {
			return a.pricePerSeat - b.pricePerSeat || aTime - bTime;
		}
		if (sortBy === 'seats') {
			return b.availableSeats - a.availableSeats || aTime - bTime;
		}
		if (sortBy === 'distance' && near) {
			const da = distanceFromRide(a, near) ?? Number.POSITIVE_INFINITY;
			const db = distanceFromRide(b, near) ?? Number.POSITIVE_INFINITY;
			return da - db || aTime - bTime;
		}
		return aTime - bTime;
	});
}
