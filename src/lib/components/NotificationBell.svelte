<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { goto, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { fly } from 'svelte/transition';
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
	import ToastStack, { type ToastEntry } from '$lib/components/ToastStack.svelte';
	import type { NotificationItem } from '$lib/domain/notifications';
	import { localizeApiError } from '$lib/i18n/domainErrors';
	import {
		formatFullNotificationDate,
		formatNotificationBellLabel,
		formatNotificationContent,
		formatRelativeNotificationTime
	} from '$lib/i18n/notificationText';
	import * as m from '$lib/paraglide/messages';

	const TOAST_DURATION_MS = 5500;
	const MAX_TOASTS = 3;

	let {
		userId,
		initialItems = [],
		initialUnreadCount = 0,
		pushEnabled = false
	}: {
		userId: string;
		initialItems?: NotificationItem[];
		initialUnreadCount?: number;
		pushEnabled?: boolean;
	} = $props();

	const uid = $props.id();
	const panelId = `notif-panel-${uid}`;

	let open = $state(false);
	let items = $state<NotificationItem[]>(untrack(() => initialItems));
	let unreadCount = $state(untrack(() => initialUnreadCount));
	let busy = $state(false);
	let confirmClearAll = $state(false);
	let actionBusyId = $state<string | null>(null);
	let actionBusyDecision = $state<'accept' | 'reject' | null>(null);
	let dropdownError = $state<string | null>(null);
	let liveAnnouncement = $state('');
	let toasts = $state<ToastEntry[]>([]);
	let nowMs = $state(Date.now());
	let reducedMotion = $state(false);
	let modalOpen = $state(false);

	let bellRef = $state<HTMLDivElement | null>(null);
	let triggerBtnRef = $state<HTMLButtonElement | null>(null);

	const toastTimers = new Map<string, ReturnType<typeof setTimeout>>();
	const pauseReasons = new Map<string, Set<'hover' | 'focus' | 'hidden' | 'modal'>>();

	// Only sync from initial props when the signed-in account changes (never clobber live/optimistic state on invalidateAll)
	let lastSyncedUserId = untrack(() => userId);
	$effect(() => {
		const uid = userId;
		if (uid !== lastSyncedUserId) {
			lastSyncedUserId = uid;
			items = initialItems;
			unreadCount = initialUnreadCount;
			for (const timer of toastTimers.values()) clearTimeout(timer);
			toastTimers.clear();
			pauseReasons.clear();
			toasts = [];
		}
	});

	// Watch <dialog open> modals so toasts pause & hide cleanly instead of floating inertly above dialogs
	$effect(() => {
		if (typeof document === 'undefined') return;
		let lastHasModal = untrack(() => modalOpen);
		const syncModalState = () => {
			const hasModal = Boolean(document.querySelector('dialog[open]'));
			if (hasModal === lastHasModal) return;
			lastHasModal = hasModal;
			modalOpen = hasModal;
			const currentToasts = untrack(() => toasts);
			if (hasModal) {
				for (const t of currentToasts) pauseToast(t.id, 'modal');
			} else {
				for (const t of currentToasts) resumeToast(t.id, 'modal');
			}
		};
		syncModalState();
		const obs = new MutationObserver(syncModalState);
		obs.observe(document.body, {
			attributes: true,
			childList: true,
			subtree: true,
			attributeFilter: ['open']
		});
		return () => obs.disconnect();
	});

	// Track prefers-reduced-motion live
	$effect(() => {
		if (typeof window === 'undefined') return;
		const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
		reducedMotion = mq.matches;
		const onChange = (e: MediaQueryListEvent) => {
			reducedMotion = e.matches;
		};
		mq.addEventListener('change', onChange);
		return () => mq.removeEventListener('change', onChange);
	});

	// Keep relative timestamps fresh while the dropdown is open
	$effect(() => {
		if (!open) return;
		nowMs = Date.now();
		const timer = setInterval(() => {
			nowMs = Date.now();
		}, 30_000);
		return () => clearInterval(timer);
	});

	// Dynamic browser tab title badge (tracks route changes without flickering on count updates)
	$effect(() => {
		if (typeof document === 'undefined') return;
		void page.url.pathname;
		const count = unreadCount;
		const applyTitle = () => {
			const cleanTitle = document.title.replace(/^\(\d+\+?\)\s+/, '') || 'StudentCarpool';
			const nextTitle =
				count > 0 ? `(${count > 99 ? '99+' : count}) ${cleanTitle}` : cleanTitle;
			if (document.title !== nextTitle) {
				document.title = nextTitle;
			}
		};
		// Wait a microtask so route <svelte:head><title> updates first
		queueMicrotask(applyTitle);
	});

	// Strip title prefix cleanly only on unmount
	$effect(() => {
		return () => {
			if (typeof document !== 'undefined') {
				document.title = document.title.replace(/^\(\d+\+?\)\s+/, '') || 'StudentCarpool';
			}
		};
	});

	function isModalOpen(): boolean {
		return typeof document !== 'undefined' && Boolean(document.querySelector('dialog[open]'));
	}

	function clearToastTimer(id: string) {
		const timer = toastTimers.get(id);
		if (timer) {
			clearTimeout(timer);
			toastTimers.delete(id);
		}
	}

	function scheduleToastDismiss(id: string, delayMs: number) {
		clearToastTimer(id);
		const timer = setTimeout(() => {
			if (
				(typeof document !== 'undefined' && document.visibilityState === 'hidden') ||
				isModalOpen()
			) {
				scheduleToastDismiss(id, 2000);
				return;
			}
			dismissToast(id);
		}, Math.max(400, delayMs));
		toastTimers.set(id, timer);
	}

	function dismissToast(id: string) {
		clearToastTimer(id);
		pauseReasons.delete(id);
		toasts = toasts.filter((t) => t.id !== id);
	}

	function pauseToast(id: string, reason: 'hover' | 'focus' | 'hidden' | 'modal') {
		const entry = toasts.find((t) => t.id === id);
		if (!entry || entry.persistent) return;
		let set = pauseReasons.get(id);
		if (!set) {
			set = new Set();
			pauseReasons.set(id, set);
		}
		set.add(reason);
		if (entry.paused) return;
		clearToastTimer(id);
		const elapsed = Date.now() - entry.startedAt;
		const remaining = Math.max(500, entry.remainingMs - elapsed);
		toasts = toasts.map((t) => (t.id === id ? { ...t, paused: true, remainingMs: remaining } : t));
	}

	function resumeToast(id: string, reason: 'hover' | 'focus' | 'hidden' | 'modal') {
		const entry = toasts.find((t) => t.id === id);
		if (!entry || entry.persistent) return;
		const set = pauseReasons.get(id);
		set?.delete(reason);
		if (set && set.size > 0) return;
		if (!entry.paused) return;
		const now = Date.now();
		toasts = toasts.map((t) => (t.id === id ? { ...t, paused: false, startedAt: now } : t));
		scheduleToastDismiss(id, entry.remainingMs);
	}

	function pushToast(item: NotificationItem) {
		const isActionable =
			item.type === 'booking_requested' &&
			Boolean(item.metadata?.bookingId) &&
			!item.metadata?.actionStatus;

		const docHidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
		const hasModal = isModalOpen();
		const shouldStartPaused = !isActionable && (docHidden || hasModal);

		const reasons = new Set<'hover' | 'focus' | 'hidden' | 'modal'>();
		if (docHidden) reasons.add('hidden');
		if (hasModal) reasons.add('modal');
		if (reasons.size > 0) pauseReasons.set(item.id, reasons);
		else pauseReasons.delete(item.id);

		const existing = toasts.find((t) => t.id === item.id);
		const now = Date.now();

		if (existing) {
			clearToastTimer(item.id);
			const nextEntry: ToastEntry = {
				...existing,
				item,
				persistent: isActionable,
				durationMs: TOAST_DURATION_MS,
				remainingMs: TOAST_DURATION_MS,
				paused: shouldStartPaused,
				startedAt: now,
				revision: existing.revision + 1,
				error: null
			};
			toasts = [nextEntry, ...toasts.filter((t) => t.id !== item.id)];
			if (!isActionable && !shouldStartPaused) {
				scheduleToastDismiss(item.id, TOAST_DURATION_MS);
			}
			return;
		}

		const nextEntry: ToastEntry = {
			id: item.id,
			item,
			persistent: isActionable,
			durationMs: TOAST_DURATION_MS,
			remainingMs: TOAST_DURATION_MS,
			paused: shouldStartPaused,
			startedAt: now,
			revision: 1,
			error: null
		};

		const combined = [nextEntry, ...toasts];
		if (combined.length > MAX_TOASTS) {
			for (const evicted of combined.slice(MAX_TOASTS)) {
				clearToastTimer(evicted.id);
				pauseReasons.delete(evicted.id);
			}
		}
		toasts = combined.slice(0, MAX_TOASTS);

		if (!isActionable && !shouldStartPaused) {
			scheduleToastDismiss(item.id, TOAST_DURATION_MS);
		}
	}

	async function announceForScreenReader(item: NotificationItem) {
		if (typeof document === 'undefined') return;
		const formatted = formatNotificationContent(item);
		const hasActions =
			item.type === 'booking_requested' &&
			Boolean(item.metadata?.bookingId) &&
			!item.metadata?.actionStatus;
		const text = hasActions
			? `${formatted.title}: ${formatted.body} ${m.notif_toast_actions_available()}`
			: `${formatted.title}: ${formatted.body}`;

		const docWithNotify = document as Document & {
			ariaNotify?: (message: string, options?: { priority?: 'normal' | 'high' }) => void;
		};
		if (typeof docWithNotify.ariaNotify === 'function') {
			try {
				docWithNotify.ariaNotify(text, { priority: 'normal' });
				return;
			} catch {
				// Fall through to live region fallback
			}
		}

		// Force DOM mutation even for identical consecutive announcements
		liveAnnouncement = '';
		await tick();
		liveAnnouncement = text;
	}

	async function maybeShowBrowserNotification(item: NotificationItem) {
		if (!pushEnabled) return;
		if (typeof window === 'undefined' || !('Notification' in window)) return;
		if (!document.hidden || Notification.permission !== 'granted') return;

		// Skip duplicate native notification if an active Service Worker Push subscription handles it
		if ('serviceWorker' in navigator) {
			try {
				const reg = await navigator.serviceWorker.getRegistration('/sw.js');
				const activeSub = await reg?.pushManager.getSubscription();
				if (activeSub) return;
			} catch {
				// Continue to Notification API fallback
			}
		}

		const content = formatNotificationContent(item);
		try {
			const n = new Notification(content.title, {
				body: content.body,
				tag: item.rideId ? `${item.type}-${item.rideId}` : item.id
			});
			n.onclick = () => {
				window.focus();
				n.close();
				void handleItemClick(item);
			};
		} catch {
			// Fallback ignored when browser requires SW
		}
	}

	let syncSeq = 0;

	async function syncLatest(signal?: AbortSignal) {
		const seq = ++syncSeq;
		try {
			const res = await fetch('/api/notifications?limit=10', { signal });
			if (!res.ok || seq !== syncSeq) return;
			const payload = await res.json();
			if (seq !== syncSeq) return;
			if (Array.isArray(payload.notifications)) {
				items = payload.notifications;
				// Reconcile persistent toasts if the underlying booking was actioned, read, or deleted elsewhere
				const byId = new Map<string, NotificationItem>(
					payload.notifications.map((n: NotificationItem) => [n.id, n])
				);
				for (const toast of toasts) {
					const fresh = byId.get(toast.id);
					if (
						!fresh ||
						Boolean(fresh.readAt) ||
						Boolean(fresh.metadata?.actionStatus)
					) {
						dismissToast(toast.id);
					}
				}
			}
			if (typeof payload.unreadCount === 'number') {
				unreadCount = payload.unreadCount;
			}
		} catch {
			// Ignore aborted/transient network errors
		}
	}

	// Main realtime listener lifecycle
	$effect(() => {
		const uid = userId;
		if (!uid) return;

		const ac = new AbortController();

		const offNew = realtime.on('notification:new', (payload) => {
			if (payload.notification) {
				items = [
					payload.notification,
					...items.filter((i) => i.id !== payload.notification.id)
				].slice(0, 10);

				if (!payload.silent) {
					void announceForScreenReader(payload.notification);
					pushToast(payload.notification);
					void maybeShowBrowserNotification(payload.notification);
				}
			}
			if (typeof payload.unreadCount === 'number') {
				unreadCount = payload.unreadCount;
			}
		});

		const offCount = realtime.on('notification:count', (payload) => {
			if (typeof payload.unreadCount === 'number') {
				unreadCount = payload.unreadCount;
			}
			void syncLatest(ac.signal);
		});

		const onOnline = () => void syncLatest(ac.signal);
		const onVisibility = () => {
			if (document.visibilityState === 'hidden') {
				for (const t of toasts) pauseToast(t.id, 'hidden');
			} else {
				for (const t of toasts) resumeToast(t.id, 'hidden');
			}
		};

		window.addEventListener('online', onOnline);
		document.addEventListener('visibilitychange', onVisibility);

		return () => {
			ac.abort();
			offNew();
			offCount();
			window.removeEventListener('online', onOnline);
			document.removeEventListener('visibilitychange', onVisibility);
		};
	});

	// Clean up timers on component unmount
	$effect(() => {
		return () => {
			for (const timer of toastTimers.values()) clearTimeout(timer);
			toastTimers.clear();
			pauseReasons.clear();
		};
	});

	// Backfill missed notifications automatically after actual Socket.IO reconnects (not initial load)
	let lastHandledReconnectCount = untrack(() => realtime.reconnectCount);
	$effect(() => {
		const count = realtime.reconnectCount;
		if (count <= lastHandledReconnectCount || !userId) return;
		lastHandledReconnectCount = count;
		const ac = new AbortController();
		void syncLatest(ac.signal);
		return () => ac.abort();
	});

	// Dropdown Escape + outside pointerdown dismissal with focus restoration
	$effect(() => {
		if (!open) {
			confirmClearAll = false;
			return;
		}
		dropdownError = null;
		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				open = false;
				triggerBtnRef?.focus();
			}
		};
		const onPointerDown = (e: PointerEvent) => {
			if (bellRef && !bellRef.contains(e.target as Node)) {
				open = false;
			}
		};
		window.addEventListener('keydown', onKey);
		window.addEventListener('pointerdown', onPointerDown);
		return () => {
			window.removeEventListener('keydown', onKey);
			window.removeEventListener('pointerdown', onPointerDown);
		};
	});

	async function markItemReadOnly(item: NotificationItem, ev?: MouseEvent) {
		ev?.stopPropagation();
		if (item.readAt) return;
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
				dropdownError = m.notif_error_generic();
			}
		} catch {
			items = prevItems;
			unreadCount = prevUnread;
			dropdownError = m.notif_error_generic();
		}
	}

	async function handleItemClick(item: NotificationItem) {
		open = false;
		dismissToast(item.id);
		if (!item.readAt) {
			items = items.map((n) => (n.id === item.id ? { ...n, readAt: new Date().toISOString() } : n));
			unreadCount = Math.max(0, unreadCount - 1);
			// Fire non-blocking so navigation is instantaneous
			void fetch(`/api/notifications/${encodeURIComponent(item.id)}/read`, {
				method: 'POST'
			}).catch(() => {});
		}
		if (item.link) {
			await goto(item.link);
		}
	}

	async function removeItem(item: NotificationItem, ev: MouseEvent) {
		ev.stopPropagation();
		const prevItems = items;
		const prevUnread = unreadCount;
		items = items.filter((n) => n.id !== item.id);
		if (!item.readAt) unreadCount = Math.max(0, unreadCount - 1);
		dismissToast(item.id);

		try {
			const res = await fetch(`/api/notifications/${encodeURIComponent(item.id)}`, {
				method: 'DELETE'
			});
			if (!res.ok) {
				items = prevItems;
				unreadCount = prevUnread;
				dropdownError = m.notif_error_generic();
			}
		} catch {
			items = prevItems;
			unreadCount = prevUnread;
			dropdownError = m.notif_error_generic();
		}
	}

	async function handleInlineDecision(
		item: NotificationItem,
		decision: 'accept' | 'reject',
		ev: MouseEvent,
		fromToast = false
	) {
		ev.stopPropagation();
		const bookingId = item.metadata?.bookingId;
		if (!bookingId || actionBusyId) return;

		actionBusyId = item.id;
		actionBusyDecision = decision;
		dropdownError = null;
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
				dismissToast(item.id);
				await invalidateAll();
			} else {
				const payload = await res.json().catch(() => null);
				const msg = localizeApiError(payload?.error, m.notif_action_failed());
				if (fromToast) {
					toasts = toasts.map((t) => (t.id === item.id ? { ...t, error: msg, persistent: false } : t));
					scheduleToastDismiss(item.id, 4500);
				} else {
					dropdownError = msg;
					dismissToast(item.id);
				}
				void syncLatest();
			}
		} catch {
			const msg = m.notif_error_generic();
			if (fromToast) {
				toasts = toasts.map((t) => (t.id === item.id ? { ...t, error: msg } : t));
			} else {
				dropdownError = msg;
			}
		} finally {
			actionBusyId = null;
			actionBusyDecision = null;
		}
	}

	async function markAllRead() {
		if (busy || unreadCount === 0) return;
		busy = true;
		dropdownError = null;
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
				dropdownError = m.notif_error_generic();
			}
		} catch {
			items = prevItems;
			unreadCount = prevUnread;
			dropdownError = m.notif_error_generic();
		} finally {
			busy = false;
		}
	}

	async function clearAll() {
		if (busy || items.length === 0) return;
		if (!confirmClearAll) {
			confirmClearAll = true;
			return;
		}
		confirmClearAll = false;
		busy = true;
		dropdownError = null;
		const prevItems = items;
		const prevUnread = unreadCount;
		items = [];
		unreadCount = 0;
		for (const timer of toastTimers.values()) clearTimeout(timer);
		toastTimers.clear();
		toasts = [];

		try {
			const res = await fetch('/api/notifications?scope=all', { method: 'DELETE' });
			if (!res.ok) {
				items = prevItems;
				unreadCount = prevUnread;
				dropdownError = m.notif_error_generic();
			}
		} catch {
			items = prevItems;
			unreadCount = prevUnread;
			dropdownError = m.notif_error_generic();
		} finally {
			busy = false;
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

<!-- Statically mounted live region fallback for screen readers -->
<div aria-live="polite" aria-atomic="true" class="sr-only">
	{liveAnnouncement}
</div>

<div class="relative" bind:this={bellRef}>
	<button
		bind:this={triggerBtnRef}
		type="button"
		onclick={() => (open = !open)}
		aria-expanded={open}
		aria-controls={panelId}
		aria-label={formatNotificationBellLabel(unreadCount)}
		title={m.nav_notifications()}
		class="relative inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-slate-600 dark:text-neutral-300 hover:bg-slate-50 dark:hover:bg-neutral-800 hover:text-slate-900 dark:hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
	>
		<Bell class="h-4 w-4" aria-hidden="true" />
		{#if unreadCount > 0}
			<span
				class="absolute -top-1 -right-1 inline-flex items-center justify-center min-w-[1.15rem] h-[1.15rem] px-1 rounded-full text-[10px] font-bold tabular-nums bg-rose-600 text-white ring-2 ring-white dark:ring-neutral-950"
			>
				{unreadCount > 99 ? '99+' : unreadCount}
			</span>
		{/if}
	</button>

	{#if open}
		<div
			id={panelId}
			role="region"
			aria-label={m.notif_title()}
			transition:fly={{ y: reducedMotion ? 0 : -6, duration: reducedMotion ? 0 : 150 }}
			class="fixed inset-x-3 top-[4.5rem] sm:absolute sm:inset-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96 sm:max-w-[calc(100dvw-1.5rem)] rounded-xl bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-700 shadow-xl ring-1 ring-black/5 dark:ring-white/10 z-40 overflow-hidden flex flex-col max-h-[calc(100dvh-5.5rem)] sm:max-h-[min(32rem,calc(100dvh-5.5rem))]"
		>
			<div class="px-3.5 sm:px-4 py-3 border-b border-slate-100 dark:border-neutral-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
				<div class="flex items-center gap-2">
					<span class="text-xs font-bold text-slate-900 dark:text-neutral-50">
						{m.notif_title()}
					</span>
					{#if unreadCount > 0}
						<span class="inline-flex items-center justify-center px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300">
							{unreadCount > 99 ? '99+' : unreadCount}
						</span>
					{/if}
				</div>
				<div class="flex items-center gap-2">
					{#if unreadCount > 0}
						<button
							type="button"
							disabled={busy}
							onclick={markAllRead}
							class="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 disabled:opacity-50 rounded px-1.5 py-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
						>
							{m.notif_mark_all_read()}
						</button>
					{/if}
					{#if items.length > 0}
						<button
							type="button"
							disabled={busy}
							onclick={clearAll}
							class="text-[11px] font-medium rounded px-1.5 py-0.5 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/40 {confirmClearAll
								? 'bg-rose-600 text-white hover:bg-rose-700'
								: 'text-rose-600 dark:text-rose-400 hover:text-rose-700 dark:hover:text-rose-300'}"
						>
							{confirmClearAll ? m.notif_clear_all_confirm_short() : m.notif_clear_all()}
						</button>
					{/if}
				</div>
			</div>

			{#if dropdownError}
				<div
					role="alert"
					class="px-4 py-2 bg-rose-50 dark:bg-rose-950/40 border-b border-rose-200 dark:border-rose-900 text-[11px] font-medium text-rose-700 dark:text-rose-300"
				>
					{dropdownError}
				</div>
			{/if}

			<div class="overflow-y-auto divide-y divide-slate-100 dark:divide-neutral-800 flex-1 min-h-0">
				{#if items.length === 0}
					<div class="px-4 py-10 flex flex-col items-center justify-center text-center gap-2">
						<span class="inline-flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 dark:bg-neutral-900 text-slate-400 dark:text-neutral-500">
							<BellOff class="h-4 w-4" aria-hidden="true" />
						</span>
						<p class="text-xs text-slate-500 dark:text-neutral-400">
							{m.notif_empty()}
						</p>
					</div>
				{:else}
					{#each items as item (item.id)}
						{@const content = formatNotificationContent(item)}
						{@const canAct =
							item.type === 'booking_requested' &&
							Boolean(item.metadata?.bookingId) &&
							!item.metadata?.actionStatus}
						{@const isBusy = actionBusyId === item.id}
						<div
							class="group px-4 py-3 transition-colors hover:bg-slate-50 dark:hover:bg-neutral-900/70 {!item.readAt
								? 'bg-blue-50/40 dark:bg-blue-950/20'
								: ''}"
						>
							<div class="flex items-start gap-3">
								<span
									class="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg {iconColors(item.type, Boolean(item.readAt))}"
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

								<button
									type="button"
									onclick={() => handleItemClick(item)}
									class="min-w-0 flex-1 text-left rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
								>
									<div class="flex items-center justify-between gap-2">
										<p class="text-xs font-semibold text-slate-900 dark:text-neutral-100 truncate flex items-center gap-1.5">
											{#if !item.readAt}
												<span class="h-1.5 w-1.5 rounded-full bg-blue-600 dark:bg-blue-400 shrink-0" aria-hidden="true"></span>
											{/if}
											<span class="truncate">{content.title}</span>
										</p>
										<span
											title={formatFullNotificationDate(item.createdAt)}
											class="text-[10px] tabular-nums text-slate-500 dark:text-neutral-400 shrink-0"
										>
											{formatRelativeNotificationTime(item.createdAt, nowMs)}
										</span>
									</div>
									<p class="text-xs text-slate-600 dark:text-neutral-400 mt-0.5 line-clamp-2 break-words">
										{content.body}
									</p>
								</button>

								<div class="flex items-center gap-0.5 shrink-0">
									{#if !item.readAt}
										<button
											type="button"
											onclick={(e) => markItemReadOnly(item, e)}
											title={m.notif_mark_read()}
											aria-label={m.notif_mark_read()}
											class="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 dark:text-neutral-500 hover:bg-slate-200/70 dark:hover:bg-neutral-800 hover:text-blue-600 dark:hover:text-blue-400 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
										>
											<Check class="h-3.5 w-3.5" aria-hidden="true" />
										</button>
									{/if}
									<button
										type="button"
										onclick={(e) => removeItem(item, e)}
										title={m.notif_delete()}
										aria-label={m.notif_delete()}
										class="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 dark:text-neutral-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:text-rose-600 dark:hover:text-rose-400 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/40"
									>
										<Trash2 class="h-3.5 w-3.5" aria-hidden="true" />
									</button>
								</div>
							</div>

							{#if canAct}
								<div class="mt-2.5 ml-11 flex items-center gap-2">
									<button
										type="button"
										disabled={Boolean(actionBusyId)}
										onclick={(e) => handleInlineDecision(item, 'accept', e)}
										class="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-semibold text-white bg-emerald-600 hover:bg-emerald-700 transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50"
									>
										{#if isBusy && actionBusyDecision === 'accept'}
											<Loader2 class="h-3 w-3 animate-spin" aria-hidden="true" />
										{/if}
										{m.notif_action_accept()}
									</button>
									<button
										type="button"
										disabled={Boolean(actionBusyId)}
										onclick={(e) => handleInlineDecision(item, 'reject', e)}
										class="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-semibold border border-slate-200 dark:border-neutral-700 text-slate-700 dark:text-neutral-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:text-rose-700 dark:hover:text-rose-300 transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/40"
									>
										{#if isBusy && actionBusyDecision === 'reject'}
											<Loader2 class="h-3 w-3 animate-spin" aria-hidden="true" />
										{/if}
										{m.notif_action_decline()}
									</button>
								</div>
							{:else if item.metadata?.actionStatus}
								<div class="mt-1.5 ml-11">
									<span
										class="inline-block text-[10px] font-semibold px-2 py-0.5 rounded-full {actionBadgeClass(item.metadata.actionStatus)}"
									>
										{actionBadgeLabel(item.metadata.actionStatus)}
									</span>
								</div>
							{/if}
						</div>
					{/each}
				{/if}
			</div>

			<div class="px-4 py-2.5 border-t border-slate-100 dark:border-neutral-800 bg-slate-50/60 dark:bg-black/40 flex items-center justify-between gap-2 shrink-0">
				<a
					href="/notifications"
					onclick={() => (open = false)}
					class="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 rounded px-1 py-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
				>
					{m.notif_view_all()}
				</a>
				<a
					href="/settings#notifications"
					onclick={() => (open = false)}
					class="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-neutral-100 rounded px-1 py-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
				>
					<Settings class="h-3.5 w-3.5" aria-hidden="true" />
					{m.notif_settings_link()}
				</a>
			</div>
		</div>
	{/if}
</div>

<ToastStack
	{toasts}
	hidden={modalOpen}
	{actionBusyId}
	{actionBusyDecision}
	{reducedMotion}
	onDismiss={dismissToast}
	onOpen={handleItemClick}
	onPause={pauseToast}
	onResume={resumeToast}
	onDecision={handleInlineDecision}
	onEmptyFocus={() => triggerBtnRef?.focus()}
/>
