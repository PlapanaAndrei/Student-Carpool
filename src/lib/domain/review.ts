import { DomainError, type RideStatus } from './types';

export const MAX_REVIEW_COMMENT_LENGTH = 300;

export interface ReviewInput {
	rating: number;
	comment?: string;
}

export interface ValidatedReviewInput {
	rating: number;
	comment: string;
}

export function validateReviewInput(input: ReviewInput): ValidatedReviewInput {
	const rating = Number(input.rating);
	if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
		throw new DomainError('INVALID_RATING', 'Rating must be an integer between 1 and 5.');
	}

	const comment = (input.comment ?? '').trim();
	if (comment.length > MAX_REVIEW_COMMENT_LENGTH) {
		throw new DomainError(
			'REVIEW_COMMENT_TOO_LONG',
			`Review comment cannot exceed ${MAX_REVIEW_COMMENT_LENGTH} characters.`
		);
	}

	return { rating, comment };
}

export function assertCanReviewRide(params: {
	driverId: string;
	reviewerId: string;
	rideStatus: RideStatus;
	departureAt: Date;
	hasAcceptedBooking: boolean;
	alreadyReviewed: boolean;
	now?: Date;
}): void {
	const now = params.now ?? new Date();
	if (params.driverId === params.reviewerId) {
		throw new DomainError('CANNOT_REVIEW_OWN_RIDE', 'Drivers cannot rate their own ride.');
	}
	if (!params.hasAcceptedBooking) {
		throw new DomainError(
			'REVIEW_NOT_ELIGIBLE',
			'Only accepted passengers can leave a rating for this ride.'
		);
	}
	if (params.rideStatus !== 'completed' && params.departureAt.getTime() > now.getTime()) {
		throw new DomainError(
			'RIDE_NOT_COMPLETED',
			'You can leave a rating after the ride is completed or has departed.'
		);
	}
	if (params.alreadyReviewed) {
		throw new DomainError('ALREADY_REVIEWED', 'You have already rated this ride.');
	}
}

export function computeAverageRating(ratings: number[]): { average: number; count: number } {
	const valid = ratings.filter((r) => Number.isFinite(r) && r >= 1 && r <= 5);
	if (valid.length === 0) {
		return { average: 5.0, count: 0 };
	}
	const sum = valid.reduce((acc, r) => acc + r, 0);
	return {
		average: Math.round((sum / valid.length) * 10) / 10,
		count: valid.length
	};
}

export function normalizeAndValidatePhone(raw: string): string {
	const trimmed = raw.trim();
	if (!trimmed) return '';
	const compact = trimmed.replace(/[\s().-]+/g, '');
	if (!/^\+?[0-9]{9,15}$/.test(compact)) {
		throw new DomainError('INVALID_PHONE', 'Phone number must contain 9 to 15 digits.');
	}
	return trimmed.slice(0, 24);
}
