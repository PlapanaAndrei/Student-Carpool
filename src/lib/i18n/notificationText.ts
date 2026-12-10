import type { NotificationItem } from '$lib/domain/notifications';
import * as m from '$lib/paraglide/messages';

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
		case 'ride_reminder':
			if (origin && destination && typeof meta?.minutesBefore === 'number') {
				const minutes = String(meta.minutesBefore);
				return {
					title: m.notif_type_ride_reminder_title({ minutes }),
					body: m.notif_type_ride_reminder_body({ origin, destination, minutes })
				};
			}
			break;
		case 'chat_message':
			if ((meta?.messageCount ?? 1) > 1) {
				return {
					title: m.notif_type_chat_batched_title({ count: String(meta?.messageCount) }),
					body: m.notif_type_chat_message_body({ preview: meta?.preview || item.body })
				};
			}
			if (actor) {
				return {
					title: m.notif_type_chat_message_title({ actor }),
					body: m.notif_type_chat_message_body({ preview: meta?.preview || item.body })
				};
			}
			break;
		case 'system':
			break;
	}

	return { title: item.title, body: item.body };
}

export function formatRelativeNotificationTime(iso: string): string {
	const diffMs = Date.now() - new Date(iso).getTime();
	const mins = Math.floor(diffMs / 60_000);
	if (mins < 1) return m.notif_just_now();
	if (mins < 60) return m.notif_minutes_ago({ count: String(mins) });
	const hours = Math.floor(mins / 60);
	if (hours < 24) return m.notif_hours_ago({ count: String(hours) });
	const days = Math.floor(hours / 24);
	return m.notif_days_ago({ count: String(days) });
}
