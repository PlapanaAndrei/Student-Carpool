import { describe, expect, test } from 'vitest';
import { estimateCostPerPassenger } from './costEstimator';

describe('estimateCostPerPassenger (US-11)', () => {
	test('computes fuel cost and fair per-seat split', () => {
		const est = estimateCostPerPassenger({
			distanceKm: 60,
			fuelLPer100Km: 7,
			fuelPriceRon: 7.5,
			seats: 3
		});
		expect(est).toEqual({
			totalFuelCostRon: 32,
			suggestedPerSeatRon: 8,
			passengersOnlyPerSeatRon: 11
		});
	});

	test('returns null on invalid or non-positive numbers', () => {
		expect(
			estimateCostPerPassenger({ distanceKm: 0, fuelLPer100Km: 7, fuelPriceRon: 7.5, seats: 3 })
		).toBeNull();
		expect(
			estimateCostPerPassenger({ distanceKm: 50, fuelLPer100Km: -1, fuelPriceRon: 7.5, seats: 2 })
		).toBeNull();
	});
});
