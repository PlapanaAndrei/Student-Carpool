<script lang="ts">
	import { goto } from '$app/navigation';
	import type { NotificationItem } from '$lib/domain/notifications';
	import {
		formatNotificationContent,
		formatRelativeNotificationTime
	} from '$lib/i18n/notificationText';
	import * as m from '$lib/paraglide/messages';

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
	let liveAnnouncement = $state('');
	let bellRef = $state<HTMLDivElement | null>(null);

	$effect(() => {
		items = initialItems;
		unreadCount = initialUnreadCount;
	});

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
				};
				if (payload.notification) {
					items = [
						payload.notification,
						...items.filter((i) => i.id !== payload.notification.id)
					].slice(0, 10);
					const formatted = formatNotificationContent(payload.notification);
					liveAnnouncement = `${formatted.title}: ${formatted.body}`;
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

			<div class="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-neutral-800">
				{#if items.length === 0}
					<div class="px-4 py-8 text-center text-xs text-slate-500 dark:text-neutral-400">
						{m.notif_empty()}
					</div>
				{:else}
					{#each items as item (item.id)}
						{@const content = formatNotificationContent(item)}
						<button
							type="button"
							role="menuitem"
							onclick={() => handleItemClick(item)}
							class="w-full text-left px-4 py-3 flex items-start gap-3 transition-colors hover:bg-slate-50 dark:hover:bg-neutral-900 {!item.readAt
								? 'bg-blue-50/40 dark:bg-blue-950/20'
								: ''}"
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
					{/each}
				{/if}
			</div>
		</div>
	{/if}
</div>
