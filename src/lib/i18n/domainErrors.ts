import * as m from '$lib/paraglide/messages';

export function localizeApiError(
	code: string | undefined,
	fallback: string,
	extra?: { retryAfterSeconds?: number }
): string {
	switch (code) {
		case 'RATE_LIMITED':
			return m.auth_err_rate_limit({ seconds: extra?.retryAfterSeconds ?? 60 });
		case 'INVALID_ORIGIN':
			return m.rides_err_invalid_origin();
		case 'INVALID_DESTINATION':
			return m.rides_err_invalid_destination();
		case 'SAME_ORIGIN_DESTINATION':
			return m.rides_err_same_route();
		case 'INVALID_MEETING_POINT':
			return m.rides_err_invalid_meeting();
		case 'INVALID_DEPARTURE':
			return m.rides_err_invalid_departure();
		case 'DEPARTURE_IN_PAST':
			return m.rides_err_departure_past();
		case 'INVALID_COORDINATES':
			return m.rides_err_invalid_location();
		case 'INVALID_SEATS':
			return m.rides_err_invalid_seats();
		case 'INVALID_PRICE':
			return m.rides_err_invalid_price();
		case 'SEATS_BELOW_ACCEPTED':
			return m.rides_err_seats_below_occupied();
		case 'FORBIDDEN':
		case 'NOT_DRIVER':
			return m.rides_err_forbidden();
		case 'RIDE_NOT_OPEN':
			return m.rides_err_not_open();
		case 'RIDE_DEPARTED':
			return m.rides_err_departed();
		case 'ALREADY_BOOKED':
			return m.rides_err_already_booked();
		case 'RIDE_FULL':
			return m.rides_err_full();
		case 'DRIVER_CANNOT_BOOK':
			return m.rides_err_driver_self();
		case 'BOOKING_NOT_FOUND':
		case 'PENDING_BOOKING_NOT_FOUND':
			return m.rides_err_booking_not_found();
		case 'BOOKING_ALREADY_PROCESSED':
			return m.rides_err_booking_processed();
		case 'CHAT_ACCESS_DENIED':
			return m.chat_err_access_denied();
		case 'CHAT_CLOSED':
			return m.chat_err_closed();
		case 'EMPTY_MESSAGE':
			return m.chat_err_send();
		case 'MESSAGE_TOO_LONG':
			return m.chat_err_too_long({ max: '1000' });
		case 'RIDE_NOT_FOUND':
			return m.chat_ride_unavailable();
		case 'TIMEOUT':
			return m.chat_err_timeout();
		case 'NETWORK_ERROR':
			return m.chat_err_network();
		case 'PASSKEY_CHALLENGE_EXPIRED':
			return m.auth_err_passkey_expired();
		case 'PASSKEY_NOT_FOUND':
			return m.auth_err_passkey_not_found();
		case 'PASSKEY_VERIFICATION_FAILED':
		case 'PASSKEY_AUTH_FAILED':
		case 'PASSKEY_REG_FAILED':
			return m.auth_err_passkey_failed();
		case 'SESSION_NOT_FOUND':
			return m.sec_err_session_not_found();
		case 'INVALID_RATING':
			return m.review_err_invalid_rating();
		case 'REVIEW_COMMENT_TOO_LONG':
			return m.review_err_comment_too_long();
		case 'CANNOT_REVIEW_OWN_RIDE':
		case 'REVIEW_NOT_ELIGIBLE':
			return m.review_err_not_eligible();
		case 'RIDE_NOT_COMPLETED':
			return m.review_err_ride_not_completed();
		case 'ALREADY_REVIEWED':
			return m.review_err_already_reviewed();
		case 'RIDE_ALREADY_COMPLETED':
			return m.rides_err_already_completed();
		case 'INVALID_PHONE':
			return m.settings_err_invalid_phone();
		default:
			return fallback;
	}
}
