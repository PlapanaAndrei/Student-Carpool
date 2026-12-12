<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import { fly } from 'svelte/transition';
	import type { NotificationItem } from '$lib/domain/notifications';
	import {
		formatNotificationContent,
		formatRelativeNotificationTime
	} from '$lib/i18n/notificationText';
	import * as m from '$lib/paraglide/messages';

	interface LiveToast {
		key: string;
		item: NotificationItem;
	}

	let {
		userId,
		initialItems = [],
		initialUnreadCount = 0
	}: {
		userId: string;
		initialItems?: NotificationItem[];
		initialUnreadCount?: number;
	} = $props();

	let open = $state(false);
	let items = $state<NotificationItem[]>([]);
	let unreadCount = $state(0);
	let busy = $state(false);
	let actionBusyId = $state<string | null>(null);
	let liveAnnouncement = $state('');
	let toasts = $state<LiveToast[]>([]);
	let bellRef = $state<HTMLDivElement | null>(null);

	const toastTimers = new Map<string, ReturnType<typeof setTimeout>>();

	$effect(() => {
		items = initialItems;
		unreadCount = initialUnreadCount;
	});

	// Dynamic browser tab title badge
	$effect(() => {
		if (typeof document === 'undefined') return;
		const baseTitle = 'StudentCarpool';
		document.title = unreadCount > 0 ? `(${unreadCount > 99 ? '99+' : unreadCount}) ${baseTitle}` : baseTitle;
		return () => {
			document.title = baseTitle;
		};
	});

	function dismissToast(key: string) {
		const timer = toastTimers.get(key);
		if (timer) {
			clearTimeout(timer);
			toastTimers.delete(key);
		}
		toasts = toasts.filter((t) => t.key !== key);
	}

	function pushToast(item: NotificationItem) {
		const key = `${item.id}-${Date.now()}`;
		toasts = [{ key, item }, ...toasts.filter((t) => t.item.id !== item.id)].slice(0, 3);
		const timer = setTimeout(() => dismissToast(key), 5500);
		toastTimers.set(key, timer);
	}

	function maybeShowBrowserNotification(item: NotificationItem) {
		if (typeof window === 'undefined' || !('Notification' in window)) return;
		if (!document.hidden || Notification.permission !== 'granted') return;
		const content = formatNotificationContent(item);
		try {
			const n = new Notification(content.title, {
				body: content.body,
				tag: item.rideId ? `${item.type}-${item.rideId}` : item.id
			});
			n.onclick = () => {
				window.focus();
				if (item.link) void goto(item.link);
				n.close();
			};
		} catch {
			// Fallback ignored when browser requires SW
		}
	}

	$effect(() => {
		const uid = userId;
		if (!uid) return;

		const ac = new AbortController();

		async function syncLatest() {
			try {
				const res = await fetch('/api/notifications?limit=10', { signal: ac.signal });
				if (!res.ok) return;
				const payload = await res.json();
				if (Array.isArray(payload.notifications)) {
					items = payload.notifications;
				}
				if (typeof payload.unreadCount === 'number') {
					unreadCount = payload.unreadCount;
				}
			} catch {
				// Ignore aborted/transient network errors
			}
		}

		const es = new EventSource('/api/notifications/stream');

		es.addEventListener('notification', (ev) => {
			try {
				const payload = JSON.parse((ev as MessageEvent).data) as {
					notification: NotificationItem;
					unreadCount: number;
					silent?: boolean;
				};
				if (payload.notification) {
					items = [
						payload.notification,
						...items.filter((i) => i.id !== payload.notification.id)
					].slice(0, 10);
					const formatted = formatNotificationContent(payload.notification);
					liveAnnouncement = `${formatted.title}: ${formatted.body}`;

					if (!payload.silent) {
						pushToast(payload.notification);
						maybeShowBrowserNotification(payload.notification);
					}
				}
				if (typeof payload.unreadCount === 'number') {
					unreadCount = payload.unreadCount;
				}
			} catch {
				// Ignore malformed frame
			}
		});

		es.addEventListener('count', (ev) => {
			try {
				const payload = JSON.parse((ev as MessageEvent).data) as { unreadCount: number };
				if (typeof payload.unreadCount === 'number') {
					unreadCount = payload.unreadCount;
				}
			} catch {
				// Ignore
			}
			syncLatest();
		});

		const onOnline = () => syncLatest();
		window.addEventListener('online', onOnline);

		return () => {
			ac.abort();
			es.close();
			window.removeEventListener('online', onOnline);
			for (const timer of toastTimers.values()) clearTimeout(timer);
			toastTimers.clear();
		};
	});

	$effect(() => {
		if (!open) return;
		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') open = false;
		};
		const onClick = (e: MouseEvent) => {
			if (bellRef && !bellRef.contains(e.target as Node)) {
				open = false;
			}
		};
		window.addEventListener('keydown', onKey);
		window.addEventListener('mousedown', onClick);
		return () => {
			window.removeEventListener('keydown', onKey);
			window.removeEventListener('mousedown', onClick);
		};
	});

	async function handleItemClick(item: NotificationItem) {
		open = false;
		if (!item.readAt) {
			items = items.map((n) => (n.id === item.id ? { ...n, readAt: new Date().toISOString() } : n));
			unreadCount = Math.max(0, unreadCount - 1);
			await fetch(`/api/notifications/${encodeURIComponent(item.id)}/read`, {
				method: 'POST'
			}).catch(() => {});
		}
		if (item.link) {
			await goto(item.link);
		}
	}

	async function handleInlineDecision(
		item: NotificationItem,
		decision: 'accept' | 'reject',
		ev: MouseEvent
	) {
		ev.stopPropagation();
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
				unreadCount = 0;
			}
		} finally {
			busy = false;
		}
	}

	function typeDotClass(type: NotificationItem['type']): string {
		switch (type) {
			case 'booking_accepted':
				return 'bg-emerald-500';
			case 'booking_rejected':
			case 'booking_cancelled':
				return 'bg-rose-500';
			case 'chat_message':
				return 'bg-blue-500';
			default:
				return 'bg-amber-500';
		}
	}
</script>

<div aria-live="polite" aria-atomic="true" class="sr-only">
	{liveAnnouncement}
</div>

<div class="relative" bind:this={bellRef}>
	<button
		type="button"
		onclick={() => (open = !open)}
		aria-haspopup="menu"
		aria-expanded={open}
		aria-label={m.notif_bell_label({ count: String(unreadCount) })}
		title={m.nav_notifications()}
		class="relative inline-flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-slate-600 dark:text-neutral-300 hover:bg-slate-50 dark:hover:bg-neutral-800 hover:text-slate-900 dark:hover:text-white transition-colors"
	>
		<svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
			<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
			<path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
		</svg>
		{#if unreadCount > 0}
			<span class="absolute -top-1 -right-1 inline-flex items-center justify-center min-w-[1.1rem] h-[1.1rem] px-1 rounded-full text-[10px] font-bold bg-rose-600 text-white ring-2 ring-white dark:ring-neutral-950">
				{unreadCount > 99 ? '99+' : unreadCount}
			</span>
		{/if}
	</button>

	{#if open}
		<div
			role="menu"
			transition:fly={{ y: -6, duration: 150 }}
			class="absolute right-0 mt-2 w-80 sm:w-96 rounded-xl bg-white dark:bg-neutral-950 border border-slate-200 dark:border-neutral-800 shadow-lg z-40 overflow-hidden"
		>
			<div class="px-4 py-3 border-b border-slate-100 dark:border-neutral-800 flex items-center justify-between gap-2">
				<span class="text-xs font-bold text-slate-900 dark:text-neutral-50">
					{m.notif_title()}
				</span>
				<div class="flex items-center gap-3">
					{#if unreadCount > 0}
						<button
							type="button"
							disabled={busy}
							onclick={markAllRead}
							class="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 disabled:opacity-50"
						>
							{m.notif_mark_all_read()}
						</button>
					{/if}
					<a
						href="/notifications"
						onclick={() => (open = false)}
						class="text-[11px] font-medium text-slate-500 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-neutral-100"
					>
						{m.notif_view_all()}
					</a>
				</div>
			</div>

			<div class="max-h-96 overflow-y-auto divide-y divide-slate-100 dark:divide-neutral-800">
				{#if items.length === 0}
					<div class="px-4 py-8 text-center text-xs text-slate-500 dark:text-neutral-400">
						{m.notif_empty()}
					</div>
				{:else}
					{#each items as item (item.id)}
						{@const content = formatNotificationContent(item)}
						{@const canAct = item.type === 'booking_requested' && Boolean(item.metadata?.bookingId) && !item.metadata?.actionStatus}
						<div
							class="px-4 py-3 transition-colors hover:bg-slate-50 dark:hover:bg-neutral-900 {!item.readAt
								? 'bg-blue-50/40 dark:bg-blue-950/20'
								: ''}"
						>
							<button
								type="button"
								role="menuitem"
								onclick={() => handleItemClick(item)}
								class="w-full text-left flex items-start gap-3"
							>
								<span class="mt-1.5 h-2 w-2 rounded-full shrink-0 {item.readAt ? 'bg-slate-300 dark:bg-neutral-700' : typeDotClass(item.type)}"></span>
								<div class="min-w-0 flex-1">
									<div class="flex items-center justify-between gap-2">
										<p class="text-xs font-semibold text-slate-900 dark:text-neutral-100 truncate">
											{content.title}
										</p>
										<span class="text-[10px] text-slate-400 dark:text-neutral-500 shrink-0">
											{formatRelativeNotificationTime(item.createdAt)}
										</span>
									</div>
									<p class="text-xs text-slate-600 dark:text-neutral-400 mt-0.5 line-clamp-2">
										{content.body}
									</p>
								</div>
							</button>

							{#if canAct}
								<div class="mt-2.5 ml-5 flex items-center gap-2">
									<button
										type="button"
										disabled={actionBusyId === item.id}
										onclick={(e) => handleInlineDecision(item, 'accept', e)}
										class="px-2.5 py-1 rounded-md text-[11px] font-semibold text-white bg-emerald-600 hover:bg-emerald-700 transition-colors disabled:opacity-50"
									>
										{m.notif_action_accept()}
									</button>
									<button
										type="button"
										disabled={actionBusyId === item.id}
										onclick={(e) => handleInlineDecision(item, 'reject', e)}
										class="px-2.5 py-1 rounded-md text-[11px] font-semibold border border-slate-200 dark:border-neutral-700 text-slate-700 dark:text-neutral-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:text-rose-700 dark:hover:text-rose-300 transition-colors disabled:opacity-50"
									>
										{m.notif_action_decline()}
									</button>
								</div>
							{:else if item.metadata?.actionStatus}
								<div class="mt-1.5 ml-5">
									<span class="inline-block text-[10px] font-semibold px-2 py-0.5 rounded-full {item.metadata.actionStatus === 'accepted'
										? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
										: 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'}">
										{item.metadata.actionStatus === 'accepted'
											? m.notif_action_accepted_badge()
											: m.notif_action_declined_badge()}
									</span>
								</div>
							{/if}
						</div>
					{/each}
				{/if}
			</div>
		</div>
	{/if}
</div>

<!-- Live Toast Stack (bottom-right) -->
{#if toasts.length > 0}
	<div class="fixed bottom-4 right-4 z-50 flex flex-col gap-2 w-80 max-w-[calc(100vw-2rem)] pointer-events-none">
		{#each toasts as toast (toast.key)}
			{@const content = formatNotificationContent(toast.item)}
			<div
				transition:fly={{ y: 12, duration: 180 }}
				class="pointer-events-auto rounded-xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 shadow-lg p-3.5 flex items-start gap-3"
			>
				<span class="mt-1 h-2 w-2 rounded-full shrink-0 {typeDotClass(toast.item.type)}"></span>
				<button
					type="button"
					onclick={() => {
						dismissToast(toast.key);
						void handleItemClick(toast.item);
					}}
					class="text-left min-w-0 flex-1"
				>
					<p class="text-xs font-semibold text-slate-900 dark:text-neutral-100 truncate">
						{content.title}
					</p>
					<p class="text-xs text-slate-600 dark:text-neutral-400 mt-0.5 line-clamp-2">
						{content.body}
					</p>
				</button>
				<button
					type="button"
					onclick={() => dismissToast(toast.key)}
					aria-label={m.notif_toast_dismiss()}
					class="text-slate-400 dark:text-neutral-500 hover:text-slate-700 dark:hover:text-neutral-200 text-xs leading-none p-1"
				>
					✕
				</button>
			</div>
		{/each}
	</div>
{/if}
