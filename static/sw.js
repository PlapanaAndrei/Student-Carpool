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
			url: payload.url || '/notifications',
			bookingId: payload.bookingId || null
		}
	};

	if (payload.bookingId) {
		options.actions = [
			{ action: 'accept', title: 'Accept' },
			{ action: 'reject', title: 'Decline' }
		];
	}

	event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
	event.notification.close();
	const data = event.notification.data || {};
	const targetUrl = data.url || '/notifications';

	if (data.bookingId && (event.action === 'accept' || event.action === 'reject')) {
		event.waitUntil(
			fetch(`/api/bookings/${encodeURIComponent(data.bookingId)}/decision`, {
				method: 'POST',
				credentials: 'include',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ decision: event.action })
			}).catch(() => {})
		);
		return;
	}

	event.waitUntil(
		self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
			for (const client of clients) {
				if ('focus' in client) {
					client.navigate(targetUrl).catch(() => {});
					return client.focus();
				}
			}
			return self.clients.openWindow(targetUrl);
		})
	);
});
