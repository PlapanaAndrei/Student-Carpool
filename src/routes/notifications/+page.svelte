<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import {
		filterNotifications,
		type NotificationFilter,
		type NotificationItem
	} from '$lib/domain/notifications';
	import {
		formatNotificationContent,
		formatRelativeNotificationTime
	} from '$lib/i18n/notificationText';
	import * as m from '$lib/paraglide/messages';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	let items = $state<NotificationItem[]>([]);
	let activeFilter = $state<NotificationFilter>('all');
	let busy = $state(false);
	let actionBusyId = $state<string | null>(null);

	$effect(() => {
		items = data.notifications;
	});

	$effect(() => {
		const es = new EventSource('/api/notifications/stream');

		es.addEventListener('notification', (ev) => {
			try {
				const payload = JSON.parse((ev as MessageEvent).data) as {
					notification: NotificationItem;
				};
				if (payload.notification) {
					items = [
						payload.notification,
						...items.filter((i) => i.id !== payload.notification.id)
					];
				}
			} catch {
				// Ignore malformed frame
			}
		});

		return () => es.close();
	});

	let unreadCount = $derived(items.filter((i) => !i.readAt).length);
	let hasReadItems = $derived(items.some((i) => Boolean(i.readAt)));
	let visibleItems = $derived(filterNotifications(items, activeFilter));

	async function markRead(item: NotificationItem) {
		if (item.readAt) return;
		items = items.map((n) => (n.id === item.id ? { ...n, readAt: new Date().toISOString() } : n));
		await fetch(`/api/notifications/${encodeURIComponent(item.id)}/read`, {
			method: 'POST'
		}).catch(() => {});
	}

	async function openItem(item: NotificationItem) {
		await markRead(item);
		if (item.link) {
			await goto(item.link);
		}
	}

	async function handleInlineDecision(item: NotificationItem, decision: 'accept' | 'reject') {
		const bookingId = item.metadata?.bookingId;
		if (!bookingId || actionBusyId) return;

		actionBusyId = item.id;
		try {
			const res = await fetch(`/api/bookings/${encodeURIComponent(bookingId)}/decision`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ decision })
			});
			if (res.ok) {
				const status = decision === 'accept' ? 'accepted' : 'rejected';
				items = items.map((n) =>
					n.id === item.id
						? {
								...n,
								readAt: n.readAt ?? new Date().toISOString(),
								metadata: { ...(n.metadata ?? {}), actionStatus: status }
							}
						: n
				);
				await invalidateAll();
			}
		} finally {
			actionBusyId = null;
		}
	}

	async function markAllRead() {
		if (busy || unreadCount === 0) return;
		busy = true;
		try {
			const res = await fetch('/api/notifications/read-all', { method: 'POST' });
			if (res.ok) {
				const now = new Date().toISOString();
				items = items.map((n) => (n.readAt ? n : { ...n, readAt: now }));
			}
		} finally {
			busy = false;
		}
	}

	async function clearRead() {
		if (busy || !hasReadItems) return;
		busy = true;
		try {
			const res = await fetch('/api/notifications', { method: 'DELETE' });
			if (res.ok) {
				items = items.filter((n) => !n.readAt);
			}
		} finally {
			busy = false;
		}
	}

	async function removeItem(id: string) {
		items = items.filter((n) => n.id !== id);
		await fetch(`/api/notifications/${encodeURIComponent(id)}`, {
			method: 'DELETE'
		}).catch(() => {});
	}
</script>

<div class="max-w-3xl mx-auto space-y-6">
	<div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
		<div>
			<h1 class="text-2xl font-bold text-slate-900 dark:text-neutral-50">{m.notif_title()}</h1>
			<p class="text-xs text-slate-500 dark:text-neutral-400 mt-1">{m.notif_subtitle()}</p>
		</div>

		<div class="flex items-center gap-2">
			{#if unreadCount > 0}
				<button
					type="button"
					disabled={busy}
					onclick={markAllRead}
					class="px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 transition-colors disabled:opacity-50"
				>
					{m.notif_mark_all_read()}
				</button>
			{/if}
			{#if hasReadItems}
				<button
					type="button"
					disabled={busy}
					onclick={clearRead}
					class="px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-950 text-slate-700 dark:text-neutral-300 hover:bg-slate-50 dark:hover:bg-neutral-900 transition-colors disabled:opacity-50"
				>
					{m.notif_clear_read()}
				</button>
			{/if}
		</div>
	</div>

	<!-- Filter tabs -->
	<div class="flex flex-wrap gap-1 bg-slate-100 dark:bg-neutral-900 p-1 rounded-lg text-xs font-semibold text-slate-600 dark:text-neutral-400 w-fit">
		{#each [
			{ id: 'all', label: m.notif_filter_all() },
			{ id: 'unread', label: `${m.notif_filter_unread()}${unreadCount > 0 ? ` (${unreadCount})` : ''}` },
			{ id: 'booking', label: m.notif_filter_booking() },
			{ id: 'chat', label: m.notif_filter_chat() }
		] as tab (tab.id)}
			<button
				type="button"
				onclick={() => (activeFilter = tab.id as NotificationFilter)}
				class="px-3.5 py-1.5 rounded-md transition-colors {activeFilter === tab.id
					? 'bg-white dark:bg-neutral-950 text-slate-900 dark:text-neutral-50 shadow-sm'
					: 'hover:text-slate-900 dark:hover:text-white'}"
			>
				{tab.label}
			</button>
		{/each}
	</div>

	<!-- Notification list -->
	<div class="bg-white dark:bg-neutral-950 rounded-xl border border-slate-200 dark:border-neutral-800 shadow-sm overflow-hidden">
		{#if visibleItems.length === 0}
			<div class="px-6 py-12 text-center text-sm text-slate-500 dark:text-neutral-400">
				{activeFilter === 'all' ? m.notif_empty() : m.notif_empty_filtered()}
			</div>
		{:else}
			<ul class="divide-y divide-slate-100 dark:divide-neutral-800">
				{#each visibleItems as item (item.id)}
					{@const content = formatNotificationContent(item)}
					{@const canAct = item.type === 'booking_requested' && Boolean(item.metadata?.bookingId) && !item.metadata?.actionStatus}
					<li
						class="p-4 sm:p-5 flex items-start justify-between gap-4 transition-colors {!item.readAt
							? 'bg-blue-50/40 dark:bg-blue-950/20'
							: 'hover:bg-slate-50/70 dark:hover:bg-neutral-900/60'}"
					>
						<div class="min-w-0 flex-1">
							<button
								type="button"
								onclick={() => openItem(item)}
								class="text-left w-full"
							>
								<div class="flex flex-wrap items-center gap-2 mb-1">
									{#if !item.readAt}
										<span class="h-2 w-2 rounded-full bg-blue-600 dark:bg-blue-400 shrink-0"></span>
									{/if}
									<span class="text-sm font-semibold text-slate-900 dark:text-neutral-100">
										{content.title}
									</span>
									<span class="text-[11px] text-slate-400 dark:text-neutral-500">
										{formatRelativeNotificationTime(item.createdAt)}
									</span>
								</div>
								<p class="text-xs text-slate-600 dark:text-neutral-400 leading-relaxed">
									{content.body}
								</p>
							</button>

							{#if canAct}
								<div class="mt-3 flex items-center gap-2">
									<button
										type="button"
										disabled={actionBusyId === item.id}
										onclick={() => handleInlineDecision(item, 'accept')}
										class="px-3 py-1 rounded-md text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 transition-colors disabled:opacity-50"
									>
										{m.notif_action_accept()}
									</button>
									<button
										type="button"
										disabled={actionBusyId === item.id}
										onclick={() => handleInlineDecision(item, 'reject')}
										class="px-3 py-1 rounded-md text-xs font-semibold border border-slate-200 dark:border-neutral-700 text-slate-700 dark:text-neutral-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:text-rose-700 dark:hover:text-rose-300 transition-colors disabled:opacity-50"
									>
										{m.notif_action_decline()}
									</button>
								</div>
							{:else if item.metadata?.actionStatus}
								<div class="mt-2">
									<span class="inline-block text-[11px] font-semibold px-2.5 py-0.5 rounded-full {item.metadata.actionStatus === 'accepted'
										? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
										: 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'}">
										{item.metadata.actionStatus === 'accepted'
											? m.notif_action_accepted_badge()
											: m.notif_action_declined_badge()}
									</span>
								</div>
							{/if}
						</div>

						<div class="flex items-center gap-2 shrink-0">
							{#if !item.readAt}
								<button
									type="button"
									onclick={() => markRead(item)}
									class="px-2.5 py-1 rounded-md text-[11px] font-medium border border-slate-200 dark:border-neutral-700 text-slate-700 dark:text-neutral-300 hover:bg-slate-100 dark:hover:bg-neutral-900 transition-colors"
								>
									{m.notif_mark_read()}
								</button>
							{/if}
							<button
								type="button"
								onclick={() => removeItem(item.id)}
								class="px-2.5 py-1 rounded-md text-[11px] font-medium text-slate-500 dark:text-neutral-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
							>
								{m.notif_delete()}
							</button>
						</div>
					</li>
				{/each}
			</ul>
		{/if}
	</div>
</div>
