import { describe, expect, test } from 'vitest';
import {
	assertCanReviewRide,
	computeAverageRating,
	normalizeAndValidatePhone,
	validateReviewInput
} from './review';

function expectDomainCode(fn: () => unknown, code: string) {
	try {
		fn();
		expect.fail(`Expected DomainError(${code}) to be thrown`);
	} catch (err: unknown) {
		expect((err as { code?: string }).code).toBe(code);
	}
}

describe('review domain (US-12 & US-13)', () => {
	test('validates rating 1..5 and trims comment', () => {
		expect(validateReviewInput({ rating: 5, comment: '  Super punctual!  ' })).toEqual({
			rating: 5,
			comment: 'Super punctual!'
		});
		expectDomainCode(() => validateReviewInput({ rating: 0 }), 'INVALID_RATING');
		expectDomainCode(() => validateReviewInput({ rating: 6 }), 'INVALID_RATING');
		expectDomainCode(() => validateReviewInput({ rating: 4.5 }), 'INVALID_RATING');
		expectDomainCode(
			() => validateReviewInput({ rating: 5, comment: 'a'.repeat(301) }),
			'REVIEW_COMMENT_TOO_LONG'
		);
	});

	test('enforces review eligibility rules', () => {
		const future = new Date('2026-12-25T10:00:00Z');
		const past = new Date('2026-12-10T10:00:00Z');
		const now = new Date('2026-12-15T10:00:00Z');

		expectDomainCode(
			() =>
				assertCanReviewRide({
					driverId: 'u1',
					reviewerId: 'u1',
					rideStatus: 'completed',
					departureAt: past,
					hasAcceptedBooking: true,
					alreadyReviewed: false,
					now
				}),
			'CANNOT_REVIEW_OWN_RIDE'
		);

		expectDomainCode(
			() =>
				assertCanReviewRide({
					driverId: 'u1',
					reviewerId: 'u2',
					rideStatus: 'completed',
					departureAt: past,
					hasAcceptedBooking: false,
					alreadyReviewed: false,
					now
				}),
			'REVIEW_NOT_ELIGIBLE'
		);

		expectDomainCode(
			() =>
				assertCanReviewRide({
					driverId: 'u1',
					reviewerId: 'u2',
					rideStatus: 'open',
					departureAt: future,
					hasAcceptedBooking: true,
					alreadyReviewed: false,
					now
				}),
			'RIDE_NOT_COMPLETED'
		);

		// Completed ride CAN be reviewed even if departureAt was in future
		expect(() =>
			assertCanReviewRide({
				driverId: 'u1',
				reviewerId: 'u2',
				rideStatus: 'completed',
				departureAt: future,
				hasAcceptedBooking: true,
				alreadyReviewed: false,
				now
			})
		).not.toThrow();

		expectDomainCode(
			() =>
				assertCanReviewRide({
					driverId: 'u1',
					reviewerId: 'u2',
					rideStatus: 'completed',
					departureAt: past,
					hasAcceptedBooking: true,
					alreadyReviewed: true,
					now
				}),
			'ALREADY_REVIEWED'
		);
	});

	test('computes rounded average rating', () => {
		expect(computeAverageRating([])).toEqual({ average: 5.0, count: 0 });
		expect(computeAverageRating([5, 4, 5])).toEqual({ average: 4.7, count: 3 });
		expect(computeAverageRating([3, 4])).toEqual({ average: 3.5, count: 2 });
	});
});

describe('phone validation (US-10)', () => {
	test('accepts empty or valid Romanian/international phone numbers', () => {
		expect(normalizeAndValidatePhone('')).toBe('');
		expect(normalizeAndValidatePhone('0722 123 456')).toBe('0722 123 456');
		expect(normalizeAndValidatePhone('+40 722-123-456')).toBe('+40 722-123-456');
		expectDomainCode(() => normalizeAndValidatePhone('12345'), 'INVALID_PHONE');
		expectDomainCode(() => normalizeAndValidatePhone('abc1234567'), 'INVALID_PHONE');
	});
});
