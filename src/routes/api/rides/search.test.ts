import { beforeEach, describe, expect, it, vi } from 'vitest';
import { listRides } from '$lib/server/rideRepository';
import { GET } from './+server';

vi.mock('$lib/server/db', () => ({ db: {} }));
vi.mock('$lib/server/rideRepository', () => ({ listRides: vi.fn() }));

const ride = (id: string, overrides = {}) => ({
	id,
	origin: 'București',
	destination: 'Pitești',
	departureAt: new Date(Date.now() + 86_400_000),
	totalSeats: 1,
	pricePerSeat: 30,
	status: 'open',
	meetingLat: null,
	meetingLng: null,
	bookings: [],
	...overrides
});

async function search(query = '') {
	const url = new URL(`http://localhost/api/rides${query}`);
	const response = await GET({ url } as Parameters<typeof GET>[0]);
	return { status: response.status, body: await response.json() };
}

describe('GET /api/rides', () => {
	beforeEach(() => {
		vi.mocked(listRides).mockResolvedValue([
			ride('open'),
			ride('full', { bookings: [{ passengerId: 'p1', status: 'accepted' }] }),
			ride('past', { departureAt: new Date(Date.now() - 1000) }),
			ride('expensive', { pricePerSeat: 90 })
		] as unknown as Awaited<ReturnType<typeof listRides>>);
	});

	it('returns only bookable rides that match, without passenger data', async () => {
		const { status, body } = await search('?destination=pitesti&maxPrice=50');
		expect(status).toBe(200);
		expect(body.rides.map((r: { id: string }) => r.id)).toEqual(['open']);
		expect(body.rides[0]).not.toHaveProperty('bookings');
	});

	it('answers 400 for an invalid filter', async () => {
		const { status, body } = await search('?date=tomorrow');
		expect(status).toBe(400);
		expect(body.error).toBe('INVALID_FILTER');
	});
});