import { describe, expect, it } from 'vitest';
import { validateCreateRideInput } from './ride';
import { DomainError } from './types';

const NOW = new Date('2026-06-10T10:00:00.000Z');
const FUTURE = '2026-06-10T12:00:00.000Z';

describe('validateCreateRideInput', () => {
	it('accepts valid ride creation input and trims fields', () => {
		const res = validateCreateRideInput(
			{
				origin: '  Grozăvești  ',
				destination: '  Facultatea de Matematică și Informatică  ',
				meetingPoint: '  Metrou Grozăvești  ',
				departureAt: FUTURE,
				totalSeats: 3,
				pricePerSeat: 10,
				carModel: '  Dacia Logan ',
				carColor: ' Alb '
			},
			NOW
		);

		expect(res.origin).toBe('Grozăvești');
		expect(res.destination).toBe('Facultatea de Matematică și Informatică');
		expect(res.meetingPoint).toBe('Metrou Grozăvești');
		expect(res.totalSeats).toBe(3);
		expect(res.pricePerSeat).toBe(10);
		expect(res.carModel).toBe('Dacia Logan');
		expect(res.carColor).toBe('Alb');
	});

	it('rejects same origin and destination', () => {
		expect(() =>
			validateCreateRideInput(
				{
					origin: 'Unirii',
					destination: 'unirii',
					meetingPoint: 'Metrou',
					departureAt: FUTURE,
					totalSeats: 2,
					pricePerSeat: 5
				},
				NOW
			)
		).toThrow(DomainError);
	});

	it('rejects past departures and out-of-range seats/prices', () => {
		expect(() =>
			validateCreateRideInput(
				{
					origin: 'Unirii',
					destination: 'FMI',
					meetingPoint: 'Metrou',
					departureAt: '2026-06-10T10:02:00.000Z',
					totalSeats: 2,
					pricePerSeat: 5
				},
				NOW
			)
		).toThrow(DomainError);

		expect(() =>
			validateCreateRideInput(
				{
					origin: 'Unirii',
					destination: 'FMI',
					meetingPoint: 'Metrou',
					departureAt: FUTURE,
					totalSeats: 0,
					pricePerSeat: 5
				},
				NOW
			)
		).toThrow(DomainError);

		expect(() =>
			validateCreateRideInput(
				{
					origin: 'Unirii',
					destination: 'FMI',
					meetingPoint: 'Metrou',
					departureAt: FUTURE,
					totalSeats: 2,
					pricePerSeat: -5
				},
				NOW
			)
		).toThrow(DomainError);
	});
});
