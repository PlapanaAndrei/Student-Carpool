import {
	index,
	integer,
	pgTable,
	primaryKey,
	real,
	text,
	timestamp
} from 'drizzle-orm/pg-core';
import type { BookingStatus, RideStatus } from '$lib/domain/types';
import type { ChatRole } from '$lib/domain/chat';

export const appUser = pgTable('app_user', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	name: text('name').notNull(),
	email: text('email').notNull().unique(),
	passwordHash: text('password_hash'),
	universityShortName: text('university_short_name').notNull(),
	universityName: text('university_name').notNull(),
	faculty: text('faculty').notNull().default(''),
	rating: real('rating').notNull().default(5.0),
	createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
});

export const userSession = pgTable(
	'user_session',
	{
		id: text('id').primaryKey(),
		userId: text('user_id')
			.notNull()
			.references(() => appUser.id, { onDelete: 'cascade' }),
		expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
	},
	(table) => [index('user_session_user_idx').on(table.userId)]
);

export const ride = pgTable(
	'ride',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => crypto.randomUUID()),
		driverId: text('driver_id')
			.notNull()
			.references(() => appUser.id, { onDelete: 'cascade' }),
		driverUniversityId: text('driver_university_id').notNull(),
		driverUniversity: text('driver_university').notNull(),
		driverFaculty: text('driver_faculty').notNull().default(''),
		carModel: text('car_model').notNull().default(''),
		carColor: text('car_color').notNull().default(''),
		origin: text('origin').notNull(),
		destination: text('destination').notNull(),
		meetingPoint: text('meeting_point').notNull(),
		departureAt: timestamp('departure_at', { withTimezone: true }).notNull(),
		totalSeats: integer('total_seats').notNull(),
		pricePerSeat: integer('price_per_seat').notNull(),
		status: text('status').$type<RideStatus>().notNull().default('open'),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
	},
	(table) => [
		index('ride_driver_idx').on(table.driverId),
		index('ride_departure_idx').on(table.departureAt)
	]
);

export const booking = pgTable(
	'booking',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => crypto.randomUUID()),
		rideId: text('ride_id')
			.notNull()
			.references(() => ride.id, { onDelete: 'cascade' }),
		passengerId: text('passenger_id')
			.notNull()
			.references(() => appUser.id, { onDelete: 'cascade' }),
		status: text('status').$type<BookingStatus>().notNull().default('pending'),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
	},
	(table) => [
		index('booking_ride_idx').on(table.rideId),
		index('booking_passenger_idx').on(table.passengerId)
	]
);

export const rideMessage = pgTable(
	'ride_message',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => crypto.randomUUID()),
		rideId: text('ride_id')
			.notNull()
			.references(() => ride.id, { onDelete: 'cascade' }),
		senderId: text('sender_id')
			.notNull()
			.references(() => appUser.id, { onDelete: 'cascade' }),
		senderName: text('sender_name').notNull(),
		senderRole: text('sender_role').$type<ChatRole>().notNull(),
		content: text('content').notNull(),
		clientId: text('client_id'),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
	},
	(table) => [index('ride_message_ride_created_idx').on(table.rideId, table.createdAt)]
);

export const chatReadCursor = pgTable(
	'chat_read_cursor',
	{
		userId: text('user_id')
			.notNull()
			.references(() => appUser.id, { onDelete: 'cascade' }),
		rideId: text('ride_id')
			.notNull()
			.references(() => ride.id, { onDelete: 'cascade' }),
		readAt: timestamp('read_at', { withTimezone: true }).defaultNow().notNull()
	},
	(table) => [primaryKey({ columns: [table.userId, table.rideId] })]
);

export type AppUserRecord = typeof appUser.$inferSelect;
export type RideRecord = typeof ride.$inferSelect;
export type BookingRecord = typeof booking.$inferSelect;
export type RideMessageRecord = typeof rideMessage.$inferSelect;
