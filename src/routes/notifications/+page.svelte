<script lang="ts">
	import { untrack } from 'svelte';
	import { goto, invalidateAll } from '$app/navigation';
	import Bell from '@lucide/svelte/icons/bell';
	import BellOff from '@lucide/svelte/icons/bell-off';
	import CalendarCheck from '@lucide/svelte/icons/calendar-check';
	import Check from '@lucide/svelte/icons/check';
	import Clock from '@lucide/svelte/icons/clock';
	import Loader2 from '@lucide/svelte/icons/loader-2';
	import MessageCircle from '@lucide/svelte/icons/message-circle';
	import Settings from '@lucide/svelte/icons/settings';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import { realtime } from '$lib/client/realtime.svelte';
	import Modal from '$lib/components/Modal.svelte';
	import {
		filterNotifications,
		type NotificationFilter,
		type NotificationItem
	} from '$lib/domain/notifications';
	import { localizeApiError } from '$lib/i18n/domainErrors';
	import {
		formatFullNotificationDate,
		formatNotificationContent,
		formatNotificationDateGroupLabel,
		formatRelativeNotificationTime,
		getNotificationDateGroupKey
	} from '$lib/i18n/notificationText';
	import * as m from '$lib/paraglide/messages';
	import type { PageData } from './$types';

	const PAGE_SIZE = 30;

	let { data }: { data: PageData } = $props();

	let items = $state<NotificationItem[]>(untrack(() => data.notifications));
	let unreadCount = $state<number>(untrack(() => data.unreadCount));
	let hasMore = $state<boolean>(untrack(() => data.hasMore));
	let activeFilter = $state<NotificationFilter>('all');
	let busy = $state(false);
	let showClearAllModal = $state(false);
	let loadingMore = $state(false);
	let actionBusyId = $state<string | null>(null);
	let actionBusyDecision = $state<'accept' | 'reject' | null>(null);
	let pageError = $state<string | null>(null);
	let nowMs = $state(Date.now());

	$effect(() => {
		const nextNotifications = data.notifications;
		const nextHasMore = data.hasMore;
		const nextUnreadCount = data.unreadCount;
		// Only reset from page data when user hasn't paginated past the first page
		if (untrack(() => items.length) <= PAGE_SIZE) {
			items = nextNotifications;
			hasMore = nextHasMore;
		}
		unreadCount = nextUnreadCount;
	});

	// Keep relative timestamps fresh while viewing the page
	$effect(() => {
		const timer = setInterval(() => {
			nowMs = Date.now();
		}, 30_000);
		return () => clearInterval(timer);
	});

	let syncSeq = 0;

	async function syncPageFromServer(signal?: AbortSignal) {
		const seq = ++syncSeq;
		const limit = Math.max(PAGE_SIZE, items.length);
		try {
			const res = await fetch(`/api/notifications?limit=${limit}&offset=0`, { signal });
			if (!res.ok || seq !== syncSeq) return;
			const payload = (await res.json()) as {
				notifications?: NotificationItem[];
				hasMore?: boolean;
				unreadCount?: number;
			};
			if (seq !== syncSeq) return;
			if (Array.isArray(payload.notifications)) {
				items = payload.notifications;
			}
			if (typeof payload.hasMore === 'boolean') {
				hasMore = payload.hasMore;
			}
			if (typeof payload.unreadCount === 'number') {
				unreadCount = payload.unreadCount;
			}
		} catch {
			// Ignore transient/aborted network errors
		}
	}

	// Real-time sync with server, NotificationBell dropdown, and other tabs
	$effect(() => {
		const ac = new AbortController();

		const offNew = realtime.on('notification:new', (payload) => {
			if (payload.notification) {
				items = [
					payload.notification,
					...items.filter((i) => i.id !== payload.notification.id)
				];
			}
			if (typeof payload.unreadCount === 'number') {
				unreadCount = payload.unreadCount;
			}
		});

		const offCount = realtime.on('notification:count', (payload) => {
			if (typeof payload.unreadCount === 'number') {
				unreadCount = payload.unreadCount;
			}
			void syncPageFromServer(ac.signal);
		});

		return () => {
			ac.abort();
			offNew();
			offCount();
		};
	});

	// Resync on actual Socket.IO reconnect (not initial SSR hydration)
	let lastHandledReconnectCount = untrack(() => realtime.reconnectCount);
	$effect(() => {
		const count = realtime.reconnectCount;
		if (count <= lastHandledReconnectCount) return;
		lastHandledReconnectCount = count;
		const ac = new AbortController();
		void syncPageFromServer(ac.signal);
		return () => ac.abort();
	});

	let hasReadItems = $derived(items.some((i) => Boolean(i.readAt)));
	let visibleItems = $derived(filterNotifications(items, activeFilter));

	let groupedItems = $derived.by(() => {
		const now = new Date(nowMs);
		const groups: Array<{
			key: 'today' | 'yesterday' | 'earlier';
			label: string;
			entries: NotificationItem[];
		}> = [];

		for (const item of visibleItems) {
			const key = getNotificationDateGroupKey(item.createdAt, now);
			const last = groups[groups.length - 1];
			if (last && last.key === key) {
				last.entries.push(item);
			} else {
				groups.push({
					key,
					label: formatNotificationDateGroupLabel(key),
					entries: [item]
				});
			}
		}
		return groups;
	});

	async function loadMore() {
		if (loadingMore || !hasMore) return;
		loadingMore = true;
		pageError = null;
		try {
			const res = await fetch(
				`/api/notifications?limit=${PAGE_SIZE}&offset=${items.length}`
			);
			if (!res.ok) {
				pageError = m.notif_error_generic();
				return;
			}
			const payload = (await res.json()) as {
				notifications: NotificationItem[];
				hasMore: boolean;
				unreadCount: number;
			};
			const existingIds = new Set(items.map((i) => i.id));
			const appended = payload.notifications.filter((n) => !existingIds.has(n.id));
			items = [...items, ...appended];
			hasMore = payload.hasMore;
			if (typeof payload.unreadCount === 'number') {
				unreadCount = payload.unreadCount;
			}
		} catch {
			pageError = m.notif_error_generic();
		} finally {
			loadingMore = false;
		}
	}

	async function markRead(item: NotificationItem) {
		if (item.readAt) return;
		pageError = null;
		const prevItems = items;
		const prevUnread = unreadCount;
		items = items.map((n) => (n.id === item.id ? { ...n, readAt: new Date().toISOString() } : n));
		unreadCount = Math.max(0, unreadCount - 1);

		try {
			const res = await fetch(`/api/notifications/${encodeURIComponent(item.id)}/read`, {
				method: 'POST'
			});
			if (!res.ok) {
				items = prevItems;
				unreadCount = prevUnread;
				pageError = m.notif_error_generic();
			}
		} catch {
			items = prevItems;
			unreadCount = prevUnread;
			pageError = m.notif_error_generic();
		}
	}

	async function openItem(item: NotificationItem) {
		if (!item.readAt) {
			items = items.map((n) => (n.id === item.id ? { ...n, readAt: new Date().toISOString() } : n));
			unreadCount = Math.max(0, unreadCount - 1);
			void fetch(`/api/notifications/${encodeURIComponent(item.id)}/read`, {
				method: 'POST'
			}).catch(() => {});
		}
		if (item.link) {
			await goto(item.link);
		}
	}

	async function handleInlineDecision(item: NotificationItem, decision: 'accept' | 'reject') {
		const bookingId = item.metadata?.bookingId;
		if (!bookingId || actionBusyId) return;

		actionBusyId = item.id;
		actionBusyDecision = decision;
		pageError = null;
		try {
			const res = await fetch(`/api/bookings/${encodeURIComponent(bookingId)}/decision`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ decision })
			});
			if (res.ok) {
				const status = decision === 'accept' ? 'accepted' : 'rejected';
				const wasUnread = !item.readAt;
				items = items.map((n) =>
					n.id === item.id
						? {
								...n,
								readAt: n.readAt ?? new Date().toISOString(),
								metadata: { ...(n.metadata ?? {}), actionStatus: status }
							}
						: n
				);
				if (wasUnread) unreadCount = Math.max(0, unreadCount - 1);
				await invalidateAll();
			} else {
				const payload = await res.json().catch(() => null);
				pageError = localizeApiError(payload?.error, m.notif_action_failed());
				void syncPageFromServer();
			}
		} catch {
			pageError = m.notif_error_generic();
		} finally {
			actionBusyId = null;
			actionBusyDecision = null;
		}
	}

	async function markAllRead() {
		if (busy || unreadCount === 0) return;
		busy = true;
		pageError = null;
		const prevItems = items;
		const prevUnread = unreadCount;
		const now = new Date().toISOString();
		items = items.map((n) => (n.readAt ? n : { ...n, readAt: now }));
		unreadCount = 0;

		try {
			const res = await fetch('/api/notifications/read-all', { method: 'POST' });
			if (!res.ok) {
				items = prevItems;
				unreadCount = prevUnread;
				pageError = m.notif_error_generic();
			}
		} catch {
			items = prevItems;
			unreadCount = prevUnread;
			pageError = m.notif_error_generic();
		} finally {
			busy = false;
		}
	}

	async function clearRead() {
		if (busy || !hasReadItems) return;
		busy = true;
		pageError = null;
		const prevItems = items;
		items = items.filter((n) => !n.readAt);

		try {
			const res = await fetch('/api/notifications', { method: 'DELETE' });
			if (!res.ok) {
				items = prevItems;
				pageError = m.notif_error_generic();
			}
		} catch {
			items = prevItems;
			pageError = m.notif_error_generic();
		} finally {
			busy = false;
		}
	}

	async function clearAll() {
		if (busy || items.length === 0) return;
		busy = true;
		pageError = null;
		const prevItems = items;
		const prevUnread = unreadCount;
		const prevHasMore = hasMore;
		items = [];
		unreadCount = 0;
		hasMore = false;

		try {
			const res = await fetch('/api/notifications?scope=all', { method: 'DELETE' });
			if (!res.ok) {
				items = prevItems;
				unreadCount = prevUnread;
				hasMore = prevHasMore;
				pageError = m.notif_error_generic();
			}
		} catch {
			items = prevItems;
			unreadCount = prevUnread;
			hasMore = prevHasMore;
			pageError = m.notif_error_generic();
		} finally {
			busy = false;
		}
	}

	async function removeItem(item: NotificationItem) {
		pageError = null;
		const prevItems = items;
		const prevUnread = unreadCount;
		items = items.filter((n) => n.id !== item.id);
		if (!item.readAt) unreadCount = Math.max(0, unreadCount - 1);

		try {
			const res = await fetch(`/api/notifications/${encodeURIComponent(item.id)}`, {
				method: 'DELETE'
			});
			if (!res.ok) {
				items = prevItems;
				unreadCount = prevUnread;
				pageError = m.notif_error_generic();
			}
		} catch {
			items = prevItems;
			unreadCount = prevUnread;
			pageError = m.notif_error_generic();
		}
	}

	function iconColors(type: NotificationItem['type'], isRead: boolean): string {
		if (isRead) {
			return 'bg-slate-100 text-slate-400 dark:bg-neutral-900 dark:text-neutral-500';
		}
		switch (type) {
			case 'booking_accepted':
				return 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400';
			case 'booking_rejected':
			case 'booking_cancelled':
			case 'ride_cancelled':
				return 'bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400';
			case 'chat_message':
				return 'bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400';
			case 'ride_reminder':
				return 'bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400';
			default:
				return 'bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400';
		}
	}

	function actionBadgeClass(status: string): string {
		if (status === 'accepted') {
			return 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300';
		}
		if (status === 'cancelled') {
			return 'bg-slate-100 dark:bg-neutral-900 text-slate-600 dark:text-neutral-400';
		}
		return 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300';
	}

	function actionBadgeLabel(status: string): string {
		if (status === 'accepted') return m.notif_action_accepted_badge();
		if (status === 'cancelled') return m.notif_action_cancelled_badge();
		return m.notif_action_declined_badge();
	}
</script>

<svelte:head>
	<title>{m.notif_title()} — StudentCarpool</title>
</svelte:head>

<div class="max-w-3xl mx-auto space-y-6">
	<div class="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
		<div>
			<h1 class="text-2xl font-bold text-slate-900 dark:text-neutral-50">{m.notif_title()}</h1>
			<p class="text-xs text-slate-500 dark:text-neutral-400 mt-1">{m.notif_subtitle()}</p>
		</div>

		<div class="flex flex-wrap items-center gap-2">
			{#if unreadCount > 0}
				<button
					type="button"
					disabled={busy}
					onclick={markAllRead}
					class="px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
				>
					{m.notif_mark_all_read()}
				</button>
			{/if}
			{#if hasReadItems}
				<button
					type="button"
					disabled={busy}
					onclick={clearRead}
					class="px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-950 text-slate-700 dark:text-neutral-300 hover:bg-slate-50 dark:hover:bg-neutral-900 transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
				>
					{m.notif_clear_read()}
				</button>
			{/if}
			{#if items.length > 0}
				<button
					type="button"
					disabled={busy}
					onclick={() => (showClearAllModal = true)}
					class="px-3 py-1.5 rounded-lg text-xs font-semibold border border-rose-200 dark:border-rose-900/70 bg-white dark:bg-neutral-950 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/40"
				>
					{m.notif_clear_all()}
				</button>
			{/if}
			<a
				href="/settings#notifications"
				class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-950 text-slate-700 dark:text-neutral-300 hover:bg-slate-50 dark:hover:bg-neutral-900 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
			>
				<Settings class="h-3.5 w-3.5" aria-hidden="true" />
				{m.notif_settings_link()}
			</a>
		</div>
	</div>

	{#if pageError}
		<div
			role="alert"
			class="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs font-medium text-rose-700 dark:text-rose-300"
		>
			{pageError}
		</div>
	{/if}

	<!-- Filter tabs -->
	<div
		role="tablist"
		aria-label={m.notif_title()}
		class="flex flex-wrap gap-1 bg-slate-100 dark:bg-neutral-900 p-1 rounded-lg text-xs font-semibold text-slate-600 dark:text-neutral-400 w-fit max-w-full"
	>
		{#each [
			{ id: 'all', label: m.notif_filter_all() },
			{
				id: 'unread',
				label: `${m.notif_filter_unread()}${unreadCount > 0 ? ` (${unreadCount})` : ''}`
			},
			{ id: 'booking', label: m.notif_filter_booking() },
			{ id: 'chat', label: m.notif_filter_chat() },
			{ id: 'reminder', label: m.notif_filter_reminder() }
		] as tab (tab.id)}
			<button
				type="button"
				role="tab"
				aria-selected={activeFilter === tab.id}
				onclick={() => (activeFilter = tab.id as NotificationFilter)}
				class="px-3.5 py-1.5 rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 {activeFilter ===
				tab.id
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
			<div class="px-6 py-14 flex flex-col items-center justify-center text-center gap-2.5">
				<span class="inline-flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 dark:bg-neutral-900 text-slate-400 dark:text-neutral-500">
					<BellOff class="h-5 w-5" aria-hidden="true" />
				</span>
				<p class="text-sm text-slate-500 dark:text-neutral-400">
					{activeFilter === 'all' ? m.notif_empty() : m.notif_empty_filtered()}
				</p>
			</div>
		{:else}
			{#each groupedItems as group (group.key)}
				<h2 class="px-4 sm:px-5 py-2 bg-slate-50/80 dark:bg-neutral-900/70 border-b border-slate-100 dark:border-neutral-800 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-neutral-400">
					{group.label}
				</h2>
				<ul class="divide-y divide-slate-100 dark:divide-neutral-800">
					{#each group.entries as item (item.id)}
						{@const content = formatNotificationContent(item)}
						{@const canAct =
							item.type === 'booking_requested' &&
							Boolean(item.metadata?.bookingId) &&
							!item.metadata?.actionStatus}
						{@const isBusy = actionBusyId === item.id}
						<li
							class="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 sm:gap-4 transition-colors {!item.readAt
								? 'bg-blue-50/40 dark:bg-blue-950/20'
								: 'hover:bg-slate-50/70 dark:hover:bg-neutral-900/60'}"
						>
							<div class="min-w-0 flex-1 flex items-start gap-3">
								<span
									class="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg {iconColors(item.type, Boolean(item.readAt))}"
									aria-hidden="true"
								>
									{#if item.type === 'chat_message'}
										<MessageCircle class="h-4 w-4" />
									{:else if item.type === 'ride_reminder'}
										<Clock class="h-4 w-4" />
									{:else if item.category === 'booking'}
										<CalendarCheck class="h-4 w-4" />
									{:else}
										<Bell class="h-4 w-4" />
									{/if}
								</span>

								<div class="min-w-0 flex-1">
									<button
										type="button"
										onclick={() => openItem(item)}
										class="text-left w-full rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
									>
										<div class="flex flex-wrap items-center gap-2 mb-0.5">
											{#if !item.readAt}
												<span class="h-2 w-2 rounded-full bg-blue-600 dark:bg-blue-400 shrink-0" aria-hidden="true"></span>
											{/if}
											<span class="text-sm font-semibold text-slate-900 dark:text-neutral-100 break-words">
												{content.title}
											</span>
											<span
												title={formatFullNotificationDate(item.createdAt)}
												class="text-[11px] tabular-nums text-slate-500 dark:text-neutral-400"
											>
												{formatRelativeNotificationTime(item.createdAt, nowMs)}
											</span>
										</div>
										<p class="text-xs text-slate-600 dark:text-neutral-400 leading-relaxed break-words">
											{content.body}
										</p>
									</button>

									{#if canAct}
										<div class="mt-3 flex flex-wrap items-center gap-2">
											<button
												type="button"
												disabled={Boolean(actionBusyId)}
												onclick={() => handleInlineDecision(item, 'accept')}
												class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50"
											>
												{#if isBusy && actionBusyDecision === 'accept'}
													<Loader2 class="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
												{/if}
												{m.notif_action_accept()}
											</button>
											<button
												type="button"
												disabled={Boolean(actionBusyId)}
												onclick={() => handleInlineDecision(item, 'reject')}
												class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold border border-slate-200 dark:border-neutral-700 text-slate-700 dark:text-neutral-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:text-rose-700 dark:hover:text-rose-300 transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/40"
											>
												{#if isBusy && actionBusyDecision === 'reject'}
													<Loader2 class="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
												{/if}
												{m.notif_action_decline()}
											</button>
										</div>
									{:else if item.metadata?.actionStatus}
										<div class="mt-2">
											<span
												class="inline-block text-[11px] font-semibold px-2.5 py-0.5 rounded-full {actionBadgeClass(item.metadata.actionStatus)}"
											>
												{actionBadgeLabel(item.metadata.actionStatus)}
											</span>
										</div>
									{/if}
								</div>
							</div>

							<div class="flex items-center gap-2 shrink-0 pl-12 sm:pl-0">
								{#if !item.readAt}
									<button
										type="button"
										onclick={() => markRead(item)}
										class="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium border border-slate-200 dark:border-neutral-700 text-slate-700 dark:text-neutral-300 hover:bg-slate-100 dark:hover:bg-neutral-900 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
									>
										<Check class="h-3 w-3" aria-hidden="true" />
										{m.notif_mark_read()}
									</button>
								{/if}
								<button
									type="button"
									onclick={() => removeItem(item)}
									class="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium text-slate-500 dark:text-neutral-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/40"
								>
									<Trash2 class="h-3 w-3" aria-hidden="true" />
									{m.notif_delete()}
								</button>
							</div>
						</li>
					{/each}
				</ul>
			{/each}
		{/if}

		{#if hasMore}
			<div class="px-4 py-3 border-t border-slate-100 dark:border-neutral-800 text-center">
				<button
					type="button"
					disabled={loadingMore}
					onclick={loadMore}
					class="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
				>
					{#if loadingMore}
						<Loader2 class="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
						{m.notif_loading_more()}
					{:else}
						{m.notif_load_more()}
					{/if}
				</button>
			</div>
		{/if}
	</div>

	<Modal bind:open={showClearAllModal} title={m.notif_clear_all_title()} size="sm">
		<div class="space-y-4">
			<p class="text-sm text-slate-600 dark:text-neutral-300 leading-relaxed">
				{m.notif_clear_all_confirm()}
			</p>
			<div class="flex items-center justify-end gap-2 pt-2">
				<button
					type="button"
					onclick={() => (showClearAllModal = false)}
					disabled={busy}
					class="px-4 py-2 rounded-lg text-xs font-semibold border border-slate-200 dark:border-neutral-700 text-slate-700 dark:text-neutral-300 hover:bg-slate-50 dark:hover:bg-neutral-800 transition-colors disabled:opacity-50"
				>
					{m.common_cancel()}
				</button>
				<button
					type="button"
					disabled={busy}
					onclick={async () => {
						showClearAllModal = false;
						await clearAll();
					}}
					class="px-4 py-2 rounded-lg text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 shadow-sm transition-colors disabled:opacity-50"
				>
					{m.notif_clear_all()}
				</button>
			</div>
		</div>
	</Modal>
</div>
