import { and, eq, gt, lte } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { booking, ride } from '$lib/server/db/schema.carpool';
import { notifyRideReminder } from './triggers';

const REMINDER_WINDOWS_MINUTES = [60, 15] as const;
const POLL_INTERVAL_MS = 60_000;

export async function runRideDepartureReminders(now: Date = new Date()): Promise<number> {
	let sent = 0;

	for (const minutesBefore of REMINDER_WINDOWS_MINUTES) {
		const horizon = new Date(now.getTime() + minutesBefore * 60_000);

		const upcomingRides = await db
			.select({
				id: ride.id,
				driverId: ride.driverId,
				origin: ride.origin,
				destination: ride.destination,
				departureAt: ride.departureAt
			})
			.from(ride)
			.where(
				and(
					eq(ride.status, 'open'),
					gt(ride.departureAt, now),
					lte(ride.departureAt, horizon)
				)
			);

		for (const r of upcomingRides) {
			const acceptedBookings = await db
				.select({ passengerId: booking.passengerId })
				.from(booking)
				.where(and(eq(booking.rideId, r.id), eq(booking.status, 'accepted')));

			const recipients = Array.from(
				new Set([r.driverId, ...acceptedBookings.map((b) => b.passengerId)])
			);

			for (const userId of recipients) {
				const created = await notifyRideReminder({
					userId,
					rideId: r.id,
					origin: r.origin,
					destination: r.destination,
					minutesBefore
				});
				if (created) sent += 1;
			}
		}
	}

	return sent;
}

const SCHEDULER_KEY = Symbol.for('studentcarpool.reminderScheduler');
const globalForScheduler = globalThis as unknown as Record<
	symbol,
	ReturnType<typeof setInterval> | undefined
>;

export function startReminderScheduler(): void {
	if (globalForScheduler[SCHEDULER_KEY]) return;

	const tick = () => {
		void runRideDepartureReminders().catch((err) => {
			console.error('[notifications] reminder scheduler tick failed:', err);
		});
	};

	// Delay first check slightly so server startup is never blocked
	const initial = setTimeout(tick, 10_000);
	initial.unref?.();

	const interval = setInterval(tick, POLL_INTERVAL_MS);
	interval.unref?.();
	globalForScheduler[SCHEDULER_KEY] = interval;
}
