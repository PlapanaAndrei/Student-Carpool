import { describe, expect, it } from 'vitest';
import { distanceKm, parseCoordinates } from './geo';
import { validateCreateRideInput } from './ride';
import { matchesFilters, parseSearchParams, sortRides, type SearchableRide } from './rideSearch';

const grozavesti = { lat: 44.4437, lng: 26.0605 };
const universitate = { lat: 44.4355, lng: 26.1006 };

const ride = (overrides: Partial<SearchableRide> = {}): SearchableRide => ({
	origin: 'București',
	destination: 'Pitești',
	departureAt: '2026-12-18T14:00:00Z',
	pricePerSeat: 30,
	availableSeats: 2,
	meetingLat: grozavesti.lat,
	meetingLng: grozavesti.lng,
	...overrides
});

describe('geo', () => {
	it('computes the distance between two points in Bucharest', () => {
		expect(distanceKm(grozavesti, universitate)).toBeCloseTo(3.3, 1);
	});

	it('treats a missing location as optional', () => {
		expect(parseCoordinates(undefined, null)).toBeNull();
	});

	it.each([
		[44, undefined],
		[91, 26],
		[44, 181],
		['abc', 26]
	])('rejects invalid coordinates (%s, %s)', (lat, lng) => {
		expect(() => parseCoordinates(lat, lng)).toThrow('Latitude and longitude are invalid.');
	});
});

describe('matchesFilters (US-04, US-14)', () => {
	it('matches cities ignoring diacritics and case', () => {
		expect(matchesFilters(ride(), { origin: 'bucuresti', destination: 'PITESTI' })).toBe(true);
		expect(matchesFilters(ride(), { destination: 'Brașov' })).toBe(false);
	});

	it('uses the Romanian calendar day, not the UTC one', () => {
		const lateNight = ride({ departureAt: '2026-12-18T22:30:00Z' });
		expect(matchesFilters(lateNight, { date: '2026-12-19' })).toBe(true);
		expect(matchesFilters(lateNight, { date: '2026-12-18' })).toBe(false);
	});

	it('filters by departure time interval and maximum price', () => {
		expect(matchesFilters(ride(), { timeFrom: '15:00', timeTo: '17:00', maxPrice: 30 })).toBe(true);
		expect(matchesFilters(ride(), { timeFrom: '16:01' })).toBe(false);
		expect(matchesFilters(ride(), { maxPrice: 29 })).toBe(false);
	});

	it('keeps only rides inside the search radius', () => {
		expect(matchesFilters(ride(), { near: universitate, radiusKm: 5 })).toBe(true);
		expect(matchesFilters(ride(), { near: universitate, radiusKm: 1 })).toBe(false);
	});

	it('excludes rides without a location from nearby searches', () => {
		const unplaced = ride({ meetingLat: null, meetingLng: null });
		expect(matchesFilters(unplaced, { near: universitate })).toBe(false);
		expect(matchesFilters(unplaced, {})).toBe(true);
	});
});

describe('sortRides', () => {
	it('sorts by distance from the chosen point', () => {
		const far = ride({ origin: 'far', meetingLat: 44.3, meetingLng: 26.0 });
		const close = ride({ origin: 'close' });
		expect(sortRides([far, close], 'distance', universitate).map((r) => r.origin)).toEqual([
			'close',
			'far'
		]);
	});
});

describe('parseSearchParams', () => {
	it('reads all supported filters', () => {
		const params = new URLSearchParams(
			'destination=Pitesti&date=2026-12-18&maxPrice=40&lat=44.4&lng=26.1&radiusKm=3&sort=price'
		);
		expect(parseSearchParams(params)).toMatchObject({
			destination: 'Pitesti',
			date: '2026-12-18',
			maxPrice: 40,
			near: { lat: 44.4, lng: 26.1 },
			radiusKm: 3,
			sort: 'price'
		});
	});

	it.each(['date=18.12.2026', 'timeFrom=25:00', 'maxPrice=-1', 'sort=random'])(
		'rejects %s',
		(query) => {
			expect(() => parseSearchParams(new URLSearchParams(query))).toThrow('Invalid search filter');
		}
	);
});

describe('ride location on publish (US-03)', () => {
	const input = {
		origin: 'București',
		destination: 'Pitești',
		meetingPoint: 'Metrou Grozăvești',
		departureAt: new Date(Date.now() + 3_600_000),
		totalSeats: 3,
		pricePerSeat: 30
	};

	it('stores the picked point, or nothing when the driver skips it', () => {
		expect(validateCreateRideInput(input)).toMatchObject({ meetingLat: null, meetingLng: null });
		expect(
			validateCreateRideInput({ ...input, meetingLat: 44.4, meetingLng: 26.1 })
		).toMatchObject({ meetingLat: 44.4, meetingLng: 26.1 });
	});
});