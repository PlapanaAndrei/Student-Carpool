import { sql } from 'drizzle-orm';
import {
	boolean,
	doublePrecision,
	index,
	integer,
	pgTable,
	primaryKey,
	real,
	text,
	timestamp,
	uniqueIndex
} from 'drizzle-orm/pg-core';
import type { BookingStatus, RideStatus } from '$lib/domain/types';
import type { ChatRole } from '$lib/domain/chat';
import type { NotificationCategory, NotificationType } from '$lib/domain/notifications';

export type AuthTokenPurpose = 'verify_email' | 'reset_password' | 'magic_link';

export const appUser = pgTable('app_user', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	name: text('name').notNull(),
	email: text('email').notNull().unique(),
	passwordHash: text('password_hash'),
	emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
	universityShortName: text('university_short_name').notNull(),
	universityName: text('university_name').notNull(),
	faculty: text('faculty').notNull().default(''),
	phone: text('phone').notNull().default(''),
	rating: real('rating').notNull().default(5.0),
	createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
});

export const userSession = pgTable(
	'user_session',
	{
		// Stores SHA-256 hex digest of the cookie token (never raw token)
		id: text('id').primaryKey(),
		userId: text('user_id')
			.notNull()
			.references(() => appUser.id, { onDelete: 'cascade' }),
		userAgent: text('user_agent').notNull().default(''),
		ipAddress: text('ip_address').notNull().default(''),
		lastUsedAt: timestamp('last_used_at', { withTimezone: true }).defaultNow().notNull(),
		expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
	},
	(table) => [index('user_session_user_idx').on(table.userId)]
);

export const authToken = pgTable(
	'auth_token',
	{
		tokenHash: text('token_hash').primaryKey(),
		userId: text('user_id')
			.notNull()
			.references(() => appUser.id, { onDelete: 'cascade' }),
		purpose: text('purpose').$type<AuthTokenPurpose>().notNull(),
		expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
	},
	(table) => [index('auth_token_user_purpose_idx').on(table.userId, table.purpose)]
);

export const userPasskey = pgTable(
	'user_passkey',
	{
		id: text('id').primaryKey(),
		userId: text('user_id')
			.notNull()
			.references(() => appUser.id, { onDelete: 'cascade' }),
		name: text('name').notNull().default('Passkey'),
		publicKey: text('public_key').notNull(),
		counter: integer('counter').notNull().default(0),
		deviceType: text('device_type').notNull().default('singleDevice'),
		backedUp: boolean('backed_up').notNull().default(false),
		transports: text('transports').notNull().default('[]'),
		lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
	},
	(table) => [index('user_passkey_user_idx').on(table.userId)]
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
		meetingLat: doublePrecision('meeting_lat'),
		meetingLng: doublePrecision('meeting_lng'),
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
		index('booking_passenger_idx').on(table.passengerId),
		uniqueIndex('booking_active_unique_idx')
			.on(table.rideId, table.passengerId)
			.where(sql`${table.status} IN ('pending', 'accepted')`)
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
	(table) => [
		index('ride_message_ride_created_idx').on(table.rideId, table.createdAt),
		uniqueIndex('ride_message_client_id_unique_idx')
			.on(table.rideId, table.senderId, table.clientId)
			.where(sql`${table.clientId} IS NOT NULL`)
	]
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

export const notification = pgTable(
	'notification',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => crypto.randomUUID()),
		userId: text('user_id')
			.notNull()
			.references(() => appUser.id, { onDelete: 'cascade' }),
		type: text('type').$type<NotificationType>().notNull(),
		category: text('category').$type<NotificationCategory>().notNull(),
		title: text('title').notNull(),
		body: text('body').notNull(),
		link: text('link'),
		rideId: text('ride_id').references(() => ride.id, { onDelete: 'set null' }),
		actorName: text('actor_name'),
		metadata: text('metadata'),
		dedupeKey: text('dedupe_key'),
		readAt: timestamp('read_at', { withTimezone: true }),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
	},
	(table) => [
		index('notification_user_created_idx').on(table.userId, table.createdAt),
		index('notification_user_read_idx').on(table.userId, table.readAt),
		uniqueIndex('notification_user_dedupe_idx')
			.on(table.userId, table.dedupeKey)
			.where(sql`${table.dedupeKey} IS NOT NULL`)
	]
);

export const notificationPreference = pgTable('notification_preference', {
	userId: text('user_id')
		.primaryKey()
		.references(() => appUser.id, { onDelete: 'cascade' }),
	bookingRequests: boolean('booking_requests').notNull().default(true),
	bookingUpdates: boolean('booking_updates').notNull().default(true),
	chatMessages: boolean('chat_messages').notNull().default(true),
	rideReminders: boolean('ride_reminders').notNull().default(true),
	emailAlerts: boolean('email_alerts').notNull().default(true),
	pushEnabled: boolean('push_enabled').notNull().default(false),
	quietHoursEnabled: boolean('quiet_hours_enabled').notNull().default(false),
	quietHoursStart: text('quiet_hours_start').notNull().default('23:00'),
	quietHoursEnd: text('quiet_hours_end').notNull().default('07:00'),
	updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull()
});

export const pushSubscription = pgTable(
	'push_subscription',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => crypto.randomUUID()),
		userId: text('user_id')
			.notNull()
			.references(() => appUser.id, { onDelete: 'cascade' }),
		endpoint: text('endpoint').notNull().unique(),
		p256dh: text('p256dh').notNull(),
		auth: text('auth').notNull(),
		userAgent: text('user_agent').notNull().default(''),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
	},
	(table) => [index('push_subscription_user_idx').on(table.userId)]
);

export const rideReview = pgTable(
	'ride_review',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => crypto.randomUUID()),
		rideId: text('ride_id')
			.notNull()
			.references(() => ride.id, { onDelete: 'cascade' }),
		driverId: text('driver_id')
			.notNull()
			.references(() => appUser.id, { onDelete: 'cascade' }),
		reviewerId: text('reviewer_id')
			.notNull()
			.references(() => appUser.id, { onDelete: 'cascade' }),
		rating: integer('rating').notNull(),
		comment: text('comment').notNull().default(''),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
	},
	(table) => [
		index('ride_review_driver_idx').on(table.driverId),
		index('ride_review_ride_idx').on(table.rideId),
		uniqueIndex('ride_review_ride_reviewer_unique_idx').on(table.rideId, table.reviewerId)
	]
);

export type AppUserRecord = typeof appUser.$inferSelect;
export type RideRecord = typeof ride.$inferSelect;
export type BookingRecord = typeof booking.$inferSelect;
export type RideMessageRecord = typeof rideMessage.$inferSelect;
export type UserPasskeyRecord = typeof userPasskey.$inferSelect;
export type NotificationRecord = typeof notification.$inferSelect;
export type NotificationPreferenceRecord = typeof notificationPreference.$inferSelect;
export type PushSubscriptionRecord = typeof pushSubscription.$inferSelect;
export type RideReviewRecord = typeof rideReview.$inferSelect;
