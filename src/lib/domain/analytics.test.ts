import { describe, expect, it } from 'vitest';
import {
	buildCsvDocument,
	computeAnalyticsSummary,
	computeDeltaPct,
	escapeCsvCell,
	getPeakHourSlot,
	getPreviousRangeWindow,
	getRangeStartDate,
	parseAnalyticsRange,
	parseAnalyticsScope,
	type RawBookingRow,
	type RawRideRow
} from './analytics';

const NOW = new Date('2026-06-10T12:00:00.000Z');

const ridesFixture: RawRideRow[] = [
	{
		id: 'r1',
		driverId: 'u1',
		driverUniversity: 'Universitatea din București',
		origin: 'Piața Unirii',
		destination: 'Facultatea de Matematică și Informatică',
		departureAt: new Date(2026, 5, 10, 8, 0),
		totalSeats: 3,
		pricePerSeat: 10,
		status: 'open',
		createdAt: new Date('2026-06-09T10:00:00.000Z')
	},
	{
		id: 'r2',
		driverId: 'u2',
		driverUniversity: 'UPB',
		origin: 'Grozăvești',
		destination: 'Rectorat',
		departureAt: new Date(2026, 5, 8, 16, 30),
		totalSeats: 2,
		pricePerSeat: 15,
		status: 'completed',
		createdAt: new Date('2026-06-08T07:00:00.000Z')
	}
];

const bookingsFixture: RawBookingRow[] = [
	{
		id: 'b1',
		rideId: 'r1',
		passengerId: 'u3',
		status: 'accepted',
		createdAt: new Date('2026-06-09T11:00:00.000Z')
	},
	{
		id: 'b2',
		rideId: 'r1',
		passengerId: 'u4',
		status: 'accepted',
		createdAt: new Date('2026-06-09T12:00:00.000Z')
	},
	{
		id: 'b3',
		rideId: 'r2',
		passengerId: 'u3',
		status: 'rejected',
		createdAt: new Date('2026-06-08T08:00:00.000Z')
	},
	{
		id: 'b4',
		rideId: 'r1',
		passengerId: 'u5',
		status: 'pending',
		createdAt: new Date('2026-06-10T07:00:00.000Z')
	}
];

describe('analytics domain', () => {
	it('parses range and scope safely with defaults', () => {
		expect(parseAnalyticsRange('7d')).toBe('7d');
		expect(parseAnalyticsRange('invalid')).toBe('30d');
		expect(parseAnalyticsScope('mine')).toBe('mine');
		expect(parseAnalyticsScope('other')).toBe('platform');
		expect(getRangeStartDate('all', NOW)).toBeNull();
		expect(getRangeStartDate('7d', NOW)).toBeInstanceOf(Date);
		expect(getPreviousRangeWindow('all', NOW)).toBeNull();
		const prev = getPreviousRangeWindow('7d', NOW);
		expect(prev).not.toBeNull();
		expect(prev!.start.getTime()).toBeLessThan(prev!.end.getTime());
	});

	it('computes KPIs, peak hours, period deltas, and breakdowns accurately', () => {
		const summary = computeAnalyticsSummary({
			rides: ridesFixture,
			bookings: bookingsFixture,
			previousRides: [ridesFixture[0]],
			previousBookings: [bookingsFixture[0]],
			range: '7d',
			scope: 'platform',
			now: NOW
		});

		expect(summary.totalRides).toBe(2);
		expect(summary.occupancyRatePct).toBe(40);
		expect(summary.approvalRatePct).toBe(66.7);
		expect(summary.estimatedCo2SavedKg).toBe(4.1);
		expect(summary.estimatedSharedCostRon).toBe(20);
		expect(summary.avgPricePerSeatRon).toBe(12.5);
		expect(summary.deltas?.ridesPct).toBe(100);
		expect(summary.deltas?.co2Pct).toBe(105);
		expect(summary.peakHours.find((p) => p.slot === '06-10')?.rides).toBe(1);
		expect(summary.peakHours.find((p) => p.slot === '14-18')?.rides).toBe(1);
	});

	it('classifies peak departure hours and delta edge cases cleanly', () => {
		expect(getPeakHourSlot(new Date(2026, 5, 1, 7, 30))).toBe('06-10');
		expect(getPeakHourSlot(new Date(2026, 5, 1, 12, 0))).toBe('10-14');
		expect(getPeakHourSlot(new Date(2026, 5, 1, 15, 0))).toBe('14-18');
		expect(getPeakHourSlot(new Date(2026, 5, 1, 20, 0))).toBe('18-22');
		expect(getPeakHourSlot(new Date(2026, 5, 1, 23, 30))).toBe('22-06');

		expect(computeDeltaPct(0, 0)).toBeNull();
		expect(computeDeltaPct(5, 0)).toBe(100);
		expect(computeDeltaPct(3, 6)).toBe(-50);
	});

	it('handles empty datasets cleanly without NaN', () => {
		const summary = computeAnalyticsSummary({
			rides: [],
			bookings: [],
			range: '30d',
			scope: 'mine',
			now: NOW
		});
		expect(summary.totalRides).toBe(0);
		expect(summary.occupancyRatePct).toBe(0);
		expect(summary.approvalRatePct).toBe(0);
		expect(summary.estimatedCo2SavedKg).toBe(0);
		expect(summary.deltas).toBeNull();
	});

	it('escapes CSV cells and prevents spreadsheet formula injection', () => {
		expect(escapeCsvCell('normal')).toBe('normal');
		expect(escapeCsvCell('a, "b"')).toBe('"a, ""b"""');
		expect(escapeCsvCell('=CMD()')).toBe("'=CMD()");
		expect(escapeCsvCell('+1+1')).toBe("'+1+1");
		expect(escapeCsvCell('-2+3')).toBe("'-2+3");
		expect(escapeCsvCell('@SUM(A1)')).toBe("'@SUM(A1)");
		expect(escapeCsvCell('  =1+1')).toBe("'  =1+1");

		const doc = buildCsvDocument(['Name', 'Value'], [['Ana', 10]]);
		expect(doc.startsWith('\uFEFF')).toBe(true);
		expect(doc).toContain('Name,Value\r\nAna,10\r\n');
	});
});
