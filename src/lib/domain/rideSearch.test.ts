import { describe, expect, test } from 'vitest';
import {
	distanceFromRide,
	matchesFilters,
	parseSearchParams,
	sortRides,
	type SearchableRideRecord
} from './rideSearch';

const makeDate = (year: number, month: number, day: number, hour: number, min = 0) =>
	new Date(year, month - 1, day, hour, min, 0);

const rides: SearchableRideRecord[] = [
	{
		origin: 'Ploiești Nord',
		destination: 'Universitatea din București',
		departureAt: makeDate(2026, 12, 20, 8, 30),
		pricePerSeat: 20,
		availableSeats: 2,
		meetingLat: 44.4355,
		meetingLng: 26.1025
	},
	{
		origin: 'Pitești Centru',
		destination: 'Politehnica București',
		departureAt: makeDate(2026, 12, 20, 15, 0),
		pricePerSeat: 35,
		availableSeats: 3,
		meetingLat: 44.438,
		meetingLng: 26.05
	}
];

describe('rideSearch domain (US-04 & US-14)', () => {
	test('matches origin, destination, date, timeFrom/timeTo, and maxPrice without diacritics', () => {
		expect(
			matchesFilters(rides[0], {
				origin: 'ploiesti',
				destination: 'bucuresti',
				date: '2026-12-20',
				timeFrom: '08:00',
				timeTo: '10:00',
				maxPrice: 25
			})
		).toBe(true);

		expect(
			matchesFilters(rides[0], {
				timeFrom: '09:00'
			})
		).toBe(false);
	});

	test('filters and sorts by geographic distance', () => {
		const near = { lat: 44.4355, lng: 26.1025 };
		expect(distanceFromRide(rides[0], near)).toBe(0);
		expect(matchesFilters(rides[0], { near, radiusKm: 1 })).toBe(true);
		expect(matchesFilters(rides[1], { near, radiusKm: 1 })).toBe(false);

		const sorted = sortRides([rides[1], rides[0]], 'distance', near);
		expect(sorted[0].origin).toBe('Ploiești Nord');
	});

	test('parses query string parameters safely', () => {
		const params = new URLSearchParams('origin=Ploiesti&maxPrice=30&sort=price');
		expect(parseSearchParams(params)).toMatchObject({
			origin: 'Ploiesti',
			maxPrice: 30,
			sort: 'price'
		});
	});
});
