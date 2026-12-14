import { DomainError } from './types';
import {parseCoordinates} from './geo';

export interface CreateRideInput {
	origin: unknown;
	destination: unknown;
	meetingPoint: unknown;
	departureAt: unknown;
	totalSeats: unknown;
	pricePerSeat: unknown;
	carModel?: unknown;
	carColor?: unknown;
	meetingLat?: unknown;
	meetingLng?: unknown;
}

export interface ValidatedRideInput {
	origin: string;
	destination: string;
	meetingPoint: string;
	departureAt: Date;
	totalSeats: number;
	pricePerSeat: number;
	carModel: string;
	carColor: string;
	meetingLat: number | null;
	meetingLng: number | null;
}

export function validateCreateRideInput(
	input: CreateRideInput,
	now: Date = new Date()
): ValidatedRideInput {
	const origin = typeof input.origin === 'string' ? input.origin.trim() : '';
	const destination = typeof input.destination === 'string' ? input.destination.trim() : '';
	const meetingPoint = typeof input.meetingPoint === 'string' ? input.meetingPoint.trim() : '';
	const carModel = typeof input.carModel === 'string' ? input.carModel.trim().slice(0, 80) : '';
	const carColor = typeof input.carColor === 'string' ? input.carColor.trim().slice(0, 40) : '';

	if (origin.length < 2 || origin.length > 120) {
		throw new DomainError('INVALID_ORIGIN', 'Origin must be between 2 and 120 characters.');
	}
	if (destination.length < 2 || destination.length > 120) {
		throw new DomainError('INVALID_DESTINATION', 'Destination must be between 2 and 120 characters.');
	}
	if (origin.toLowerCase() === destination.toLowerCase()) {
		throw new DomainError('SAME_ORIGIN_DESTINATION', 'Origin and destination must be different.');
	}
	if (meetingPoint.length < 2 || meetingPoint.length > 160) {
		throw new DomainError('INVALID_MEETING_POINT', 'Meeting point must be between 2 and 160 characters.');
	}

	const rawDate =
		input.departureAt instanceof Date
			? input.departureAt
			: typeof input.departureAt === 'string' && input.departureAt.trim()
				? new Date(input.departureAt)
				: null;

	if (!rawDate || Number.isNaN(rawDate.getTime())) {
		throw new DomainError('INVALID_DEPARTURE', 'Departure date and time is invalid.');
	}
	if (rawDate.getTime() < now.getTime() + 5 * 60_000) {
		throw new DomainError('DEPARTURE_IN_PAST', 'Departure must be at least 5 minutes in the future.');
	}

	const totalSeats = Number(input.totalSeats);
	if (!Number.isInteger(totalSeats) || totalSeats < 1 || totalSeats > 8) {
		throw new DomainError('INVALID_SEATS', 'Available seats must be a whole number between 1 and 8.');
	}

	const pricePerSeat = Number(input.pricePerSeat);
	if (!Number.isInteger(pricePerSeat) || pricePerSeat < 0 || pricePerSeat > 500) {
		throw new DomainError('INVALID_PRICE', 'Price per seat must be a whole number between 0 and 500 RON.');
	}

	const location = parseCoordinates(input.meetingLat, input.meetingLng);

	return {
		origin,
		destination,
		meetingPoint,
		meetingLat: location?.lat ?? null,
		meetingLng: location?.lng ?? null,
		departureAt: rawDate,
		totalSeats,
		pricePerSeat,
		carModel,
		carColor
	};
}

export function assertDriverCanManageRide(ride: { driverId: string }, userId: string): void {
	if (ride.driverId !== userId) {
		throw new DomainError('FORBIDDEN', 'Only the driver who created this ride can modify or delete it.');
	}
}

export function assertRideIsOpenAndUpcoming(
	ride: { status: string; departureAt: Date },
	now: Date = new Date()
): void {
	if (ride.status !== 'open') {
		throw new DomainError('RIDE_NOT_OPEN', 'This ride is no longer open.');
	}
	if (ride.departureAt.getTime() <= now.getTime()) {
		throw new DomainError('RIDE_DEPARTED', 'Cannot modify or delete a ride that has already departed.');
	}
}

export function validateUpdateRideInput(
	input: CreateRideInput,
	occupiedSeatsCount: number,
	now: Date = new Date()
): ValidatedRideInput {
	const validated = validateCreateRideInput(input, now);
	if (validated.totalSeats < occupiedSeatsCount) {
		throw new DomainError(
			'SEATS_BELOW_ACCEPTED',
			`Total seats cannot be lower than the ${occupiedSeatsCount} currently reserved seat(s).`
		);
	}
	return validated;
}
