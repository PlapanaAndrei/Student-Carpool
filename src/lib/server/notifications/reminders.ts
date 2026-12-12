import { and, eq, gt, lte } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { booking, ride } from '$lib/server/db/schema.carpool';
import { notifyRideReminder } from './triggers';

// Non-overlapping windows: 60m fires for (15m, 60m], 15m fires for (0m, 15m]
const REMINDER_WINDOWS = [
	{ minutesBefore: 60, minAheadMinutes: 15, maxAheadMinutes: 60 },
	{ minutesBefore: 15, minAheadMinutes: 0, maxAheadMinutes: 15 }
] as const;

const POLL_INTERVAL_MS = 60_000;
const DISPATCHED_TTL_MS = 2 * 60 * 60_000;

const SCHEDULER_KEY = Symbol.for('studentcarpool.reminderScheduler');
const TICK_FN_KEY = Symbol.for('studentcarpool.reminderTickFn');
const DISPATCHED_KEY = Symbol.for('studentcarpool.reminderDispatched');
const RUNNING_KEY = Symbol.for('studentcarpool.reminderRunning');

const g = globalThis as unknown as Record<symbol, unknown>;

function getDispatchedMap(): Map<string, number> {
	let map = g[DISPATCHED_KEY] as Map<string, number> | undefined;
	if (!map) {
		map = new Map<string, number>();
		g[DISPATCHED_KEY] = map;
	}
	return map;
}

export async function runRideDepartureReminders(now: Date = new Date()): Promise<number> {
	const dispatched = getDispatchedMap();
	const nowMs = now.getTime();
	// Prune expired dedupe keys
	for (const [k, exp] of dispatched.entries()) {
		if (exp <= nowMs) dispatched.delete(k);
	}

	let sent = 0;

	for (const win of REMINDER_WINDOWS) {
		const lowerBound = new Date(nowMs + win.minAheadMinutes * 60_000);
		const upperBound = new Date(nowMs + win.maxAheadMinutes * 60_000);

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
					gt(ride.departureAt, lowerBound),
					lte(ride.departureAt, upperBound)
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

			const depEpochMin = Math.floor(r.departureAt.getTime() / 60_000);
			const remainingMinutes = Math.max(
				1,
				Math.round((r.departureAt.getTime() - nowMs) / 60_000)
			);

			for (const userId of recipients) {
				const memoryKey = `${userId}:reminder:${r.id}:${depEpochMin}:${win.minutesBefore}`;
				if (dispatched.has(memoryKey)) continue;

				const outcome = await notifyRideReminder({
					userId,
					rideId: r.id,
					origin: r.origin,
					destination: r.destination,
					minutesBefore: remainingMinutes,
					windowTag: `${depEpochMin}:${win.minutesBefore}m`
				});
				// Only cache in-memory dedupe when the DB check succeeded (never cache transient errors)
				if (outcome !== 'error') {
					dispatched.set(memoryKey, nowMs + DISPATCHED_TTL_MS);
				}
				if (outcome === 'sent') sent += 1;
			}
		}
	}

	return sent;
}

export function startReminderScheduler(): void {
	// Always refresh callback reference so Vite SSR HMR runs latest module code
	g[TICK_FN_KEY] = () => {
		if (g[RUNNING_KEY]) return;
		g[RUNNING_KEY] = true;
		void runRideDepartureReminders()
			.catch((err) => {
				console.error('[notifications] reminder scheduler tick failed:', err);
			})
			.finally(() => {
				g[RUNNING_KEY] = false;
			});
	};

	if (g[SCHEDULER_KEY]) return;

	const invokeTick = () => {
		const fn = g[TICK_FN_KEY] as (() => void) | undefined;
		fn?.();
	};

	// Delay first check slightly so server startup is never blocked
	const initial = setTimeout(invokeTick, 10_000);
	initial.unref?.();

	const interval = setInterval(invokeTick, POLL_INTERVAL_MS);
	interval.unref?.();
	g[SCHEDULER_KEY] = interval;
}
