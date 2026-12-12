self.addEventListener('push', (event) => {
	if (!event.data) return;

	let payload = {};
	try {
		payload = event.data.json();
	} catch {
		payload = { title: 'StudentCarpool', body: event.data.text() };
	}

	const title = payload.title || 'StudentCarpool';
	const options = {
		body: payload.body || '',
		tag: payload.tag || payload.id || 'studentcarpool',
		renotify: true,
		data: {
			notificationId: payload.id || null,
			type: payload.type || null,
			url: payload.url || '/notifications',
			bookingId: payload.bookingId || null
		}
	};

	if (payload.type === 'booking_requested' && payload.bookingId) {
		options.actions = [
			{ action: 'accept', title: 'Accept' },
			{ action: 'reject', title: 'Decline' }
		];
	}

	event.waitUntil(self.registration.showNotification(title, options));
});

async function focusOrOpenUrl(targetUrl) {
	const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
	for (const client of clients) {
		if ('focus' in client) {
			if ('navigate' in client) {
				await client.navigate(targetUrl).catch(() => {});
			}
			return client.focus();
		}
	}
	return self.clients.openWindow(targetUrl);
}

self.addEventListener('notificationclick', (event) => {
	event.notification.close();
	const data = event.notification.data || {};
	const targetUrl = data.url || '/notifications';

	if (data.bookingId && (event.action === 'accept' || event.action === 'reject')) {
		event.waitUntil(
			(async () => {
				try {
					const res = await fetch(
						`/api/bookings/${encodeURIComponent(data.bookingId)}/decision`,
						{
							method: 'POST',
							credentials: 'include',
							headers: { 'Content-Type': 'application/json' },
							body: JSON.stringify({ decision: event.action })
						}
					);
					if (!res.ok) {
						await focusOrOpenUrl('/notifications');
					}
				} catch {
					await focusOrOpenUrl('/notifications');
				}
			})()
		);
		return;
	}

	event.waitUntil(
		(async () => {
			if (data.notificationId) {
				await fetch(`/api/notifications/${encodeURIComponent(data.notificationId)}/read`, {
					method: 'POST',
					credentials: 'include'
				}).catch(() => {});
			}
			await focusOrOpenUrl(targetUrl);
		})()
	);
});
