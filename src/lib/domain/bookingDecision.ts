import { DomainError, type Ride } from './types';

export type Decision = 'accept' | 'reject';

export function respondToBooking(
	ride: Ride,
	actingUserId: string,
	bookingOrPassengerId: string,
	decision: Decision,
	now: Date = new Date()
): Ride {
	if (actingUserId !== ride.driverId) {
		throw new DomainError('NOT_DRIVER', 'Only the assigned driver can respond to booking requests');
	}
	if (ride.status !== 'open') {
		throw new DomainError('RIDE_NOT_OPEN', 'Ride is not open for booking decisions');
	}
	if (ride.departureAt.getTime() <= now.getTime()) {
		throw new DomainError('RIDE_DEPARTED', 'Cannot respond to bookings after departure time');
	}

	const target = ride.bookings.find(
		(b) =>
			b.status === 'pending' &&
			(b.id === bookingOrPassengerId || b.passengerId === bookingOrPassengerId)
	);
	if (!target) {
		throw new DomainError('PENDING_BOOKING_NOT_FOUND', 'Pending booking request not found');
	}

	if (decision === 'accept') {
		const acceptedCount = ride.bookings.filter((b) => b.status === 'accepted').length;
		if (acceptedCount >= ride.totalSeats) {
			throw new DomainError('RIDE_FULL', 'No available seats remaining to accept this booking');
		}
	}

	const status = decision === 'accept' ? 'accepted' : 'rejected';
	return {
		...ride,
		bookings: ride.bookings.map((b) => (b === target ? { ...b, status } : b))
	};
}
