import type { NotificationItem } from '$lib/domain/notifications';
import * as m from '$lib/paraglide/messages';
import { getLocale } from '$lib/paraglide/runtime';

export function formatNotificationBellLabel(unreadCount: number): string {
	if (unreadCount === 1) return m.notif_bell_label_one();
	return m.notif_bell_label({ count: String(unreadCount) });
}

export function formatNotificationContent(item: NotificationItem): { title: string; body: string } {
	const meta = item.metadata;
	const actor = meta?.actorName || item.actorName || '';
	const origin = meta?.origin || '';
	const destination = meta?.destination || '';

	switch (item.type) {
		case 'booking_requested':
			if (actor && origin && destination) {
				return {
					title: m.notif_type_booking_requested_title(),
					body: m.notif_type_booking_requested_body({ actor, origin, destination })
				};
			}
			break;
		case 'booking_accepted':
			if (actor && origin && destination) {
				return {
					title: m.notif_type_booking_accepted_title(),
					body: m.notif_type_booking_accepted_body({ actor, origin, destination })
				};
			}
			break;
		case 'booking_rejected':
			if (actor && origin && destination) {
				return {
					title: m.notif_type_booking_rejected_title(),
					body: m.notif_type_booking_rejected_body({ actor, origin, destination })
				};
			}
			break;
		case 'booking_cancelled':
			if (actor && origin && destination) {
				return {
					title: m.notif_type_booking_cancelled_title(),
					body: m.notif_type_booking_cancelled_body({ actor, origin, destination })
				};
			}
			break;
		case 'ride_updated':
			if (actor && origin && destination) {
				return {
					title: m.notif_type_ride_updated_title(),
					body: m.notif_type_ride_updated_body({ actor, origin, destination })
				};
			}
			break;
		case 'ride_cancelled':
			if (actor && origin && destination) {
				return {
					title: m.notif_type_ride_cancelled_title(),
					body: m.notif_type_ride_cancelled_body({ actor, origin, destination })
				};
			}
			break;
		case 'ride_reminder':
			if (origin && destination && typeof meta?.minutesBefore === 'number') {
				const minutes = String(meta.minutesBefore);
				return {
					title: m.notif_type_ride_reminder_title({ minutes }),
					body: m.notif_type_ride_reminder_body({ origin, destination, minutes })
				};
			}
			break;
		case 'chat_message': {
			const msgCount = meta?.messageCount ?? 1;
			const preview = meta?.preview || item.body;
			if (msgCount > 1) {
				const title =
					msgCount >= 20
						? m.notif_type_chat_batched_title_many({ count: String(msgCount) })
						: m.notif_type_chat_batched_title({ count: String(msgCount) });
				return {
					title,
					body: actor
						? m.notif_type_chat_batched_body({ actor, preview })
						: m.notif_type_chat_message_body({ preview })
				};
			}
			if (actor) {
				return {
					title: m.notif_type_chat_message_title({ actor }),
					body: m.notif_type_chat_message_body({ preview })
				};
			}
			break;
		}
		case 'system':
			break;
	}

	return { title: item.title, body: item.body };
}

export function formatRelativeNotificationTime(iso: string, nowMs: number = Date.now()): string {
	const ts = new Date(iso).getTime();
	if (Number.isNaN(ts)) return m.notif_just_now();
	const diffMs = Math.max(0, nowMs - ts);
	const mins = Math.floor(diffMs / 60_000);
	if (mins < 1) return m.notif_just_now();
	if (mins < 60) return m.notif_minutes_ago({ count: String(mins) });
	const hours = Math.floor(mins / 60);
	if (hours < 24) return m.notif_hours_ago({ count: String(hours) });
	const days = Math.floor(hours / 24);
	return m.notif_days_ago({ count: String(days) });
}

export function formatFullNotificationDate(iso: string): string {
	const date = new Date(iso);
	if (Number.isNaN(date.getTime())) return '';
	const loc = getLocale() === 'ro' ? 'ro-RO' : 'en-US';
	return date.toLocaleString(loc, {
		day: 'numeric',
		month: 'short',
		year: 'numeric',
		hour: '2-digit',
		minute: '2-digit'
	});
}

export function getNotificationDateGroupKey(iso: string, now: Date = new Date()): 'today' | 'yesterday' | 'earlier' {
	const date = new Date(iso);
	if (Number.isNaN(date.getTime())) return 'today';
	const todayStr = now.toDateString();
	if (date.toDateString() === todayStr) return 'today';
	const yesterday = new Date(now);
	yesterday.setDate(now.getDate() - 1);
	if (date.toDateString() === yesterday.toDateString()) return 'yesterday';
	return 'earlier';
}

export function formatNotificationDateGroupLabel(key: 'today' | 'yesterday' | 'earlier'): string {
	switch (key) {
		case 'today':
			return m.notif_group_today();
		case 'yesterday':
			return m.notif_group_yesterday();
		case 'earlier':
			return m.notif_group_earlier();
	}
}
