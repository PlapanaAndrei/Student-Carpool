<script lang="ts">
	import { flip } from 'svelte/animate';
	import { fly } from 'svelte/transition';
	import Bell from '@lucide/svelte/icons/bell';
	import CalendarCheck from '@lucide/svelte/icons/calendar-check';
	import Clock from '@lucide/svelte/icons/clock';
	import Loader2 from '@lucide/svelte/icons/loader-2';
	import MessageCircle from '@lucide/svelte/icons/message-circle';
	import X from '@lucide/svelte/icons/x';
	import type { NotificationItem } from '$lib/domain/notifications';
	import { formatNotificationContent } from '$lib/i18n/notificationText';
	import * as m from '$lib/paraglide/messages';

	export interface ToastEntry {
		id: string;
		item: NotificationItem;
		persistent: boolean;
		durationMs: number;
		remainingMs: number;
		paused: boolean;
		startedAt: number;
		revision: number;
		error?: string | null;
	}

	let {
		toasts,
		hidden = false,
		actionBusyId = null,
		actionBusyDecision = null,
		reducedMotion = false,
		onDismiss,
		onOpen,
		onPause,
		onResume,
		onDecision,
		onEmptyFocus
	}: {
		toasts: ToastEntry[];
		hidden?: boolean;
		actionBusyId?: string | null;
		actionBusyDecision?: 'accept' | 'reject' | null;
		reducedMotion?: boolean;
		onDismiss: (id: string) => void;
		onOpen: (item: NotificationItem) => void;
		onPause: (id: string, reason: 'hover' | 'focus') => void;
		onResume: (id: string, reason: 'hover' | 'focus') => void;
		onDecision: (
			item: NotificationItem,
			decision: 'accept' | 'reject',
			ev: MouseEvent,
			fromToast?: boolean
		) => void;
		onEmptyFocus?: () => void;
	} = $props();

	let hostRef = $state<HTMLDivElement | null>(null);

	// Keep the toast region in the browser Top Layer via popover="manual" when supported,
	// and hide it while a <dialog open> modal is active so toasts never float inertly above dialogs.
	$effect(() => {
		const el = hostRef;
		if (!el || typeof el.showPopover !== 'function') return;
		const shouldShow = toasts.length > 0 && !hidden;
		try {
			const isOpen = el.matches(':popover-open');
			if (shouldShow && !isOpen) {
				el.showPopover();
			} else if (!shouldShow && isOpen) {
				el.hidePopover();
			}
		} catch {
			// Fall back cleanly to fixed positioning when Popover API is unavailable
		}
	});

	function handleKeydown(id: string, ev: KeyboardEvent) {
		if (ev.key === 'Escape') {
			ev.stopPropagation();
			const remaining = toasts.filter((t) => t.id !== id);
			onDismiss(id);
			if (remaining.length > 0 && hostRef) {
				const safeId = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(id) : id;
				requestAnimationFrame(() => {
					const nextBtn = hostRef?.querySelector<HTMLButtonElement>(
						`[data-toast-dismiss]:not([data-toast-id="${safeId}"])`
					);
					nextBtn?.focus();
				});
			} else {
				onEmptyFocus?.();
			}
		}
	}

	function iconColors(type: NotificationItem['type']): string {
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
			case 'ride_updated':
				return 'bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400';
			default:
				return 'bg-slate-100 text-slate-600 dark:bg-neutral-900 dark:text-neutral-300';
		}
	}

	function progressBarColor(type: NotificationItem['type']): string {
		switch (type) {
			case 'booking_accepted':
				return 'bg-emerald-500';
			case 'booking_rejected':
			case 'booking_cancelled':
			case 'ride_cancelled':
				return 'bg-rose-500';
			case 'chat_message':
				return 'bg-blue-500';
			default:
				return 'bg-amber-500';
		}
	}
</script>

<div
	bind:this={hostRef}
	popover="manual"
	role="region"
	aria-label={m.notif_toast_region_label()}
	class="toast-popover-host fixed top-[4.5rem] right-3 sm:top-auto sm:bottom-4 sm:right-4 z-50 w-[min(22rem,calc(100dvw-1.5rem))] max-h-[calc(100dvh-5.5rem)] overflow-y-auto flex flex-col gap-2.5 pointer-events-none {hidden
		? 'invisible'
		: ''}"
>
	{#each toasts as toast (toast.id)}
		{@const content = formatNotificationContent(toast.item)}
		{@const canAct =
			toast.item.type === 'booking_requested' &&
			Boolean(toast.item.metadata?.bookingId) &&
			!toast.item.metadata?.actionStatus}
		{@const isBusy = actionBusyId === toast.item.id}
		<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
		<div
			role="group"
			aria-label={content.title}
			animate:flip={{ duration: reducedMotion ? 0 : 200 }}
			transition:fly={{ y: reducedMotion ? 0 : 10, duration: reducedMotion ? 0 : 180 }}
			onmouseenter={() => onPause(toast.id, 'hover')}
			onmouseleave={() => onResume(toast.id, 'hover')}
			onfocusin={() => onPause(toast.id, 'focus')}
			onfocusout={(e) => {
				if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
					onResume(toast.id, 'focus');
				}
			}}
			onkeydown={(e) => handleKeydown(toast.id, e)}
			class="pointer-events-auto relative overflow-hidden rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 shadow-xl ring-1 ring-black/5 dark:ring-white/10"
		>
			<div class="p-3.5 flex items-start gap-3">
				<span
					class="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg {iconColors(toast.item.type)}"
					aria-hidden="true"
				>
					{#if toast.item.type === 'chat_message'}
						<MessageCircle class="h-4 w-4" />
					{:else if toast.item.type === 'ride_reminder'}
						<Clock class="h-4 w-4" />
					{:else if toast.item.category === 'booking'}
						<CalendarCheck class="h-4 w-4" />
					{:else}
						<Bell class="h-4 w-4" />
					{/if}
				</span>

				<div class="min-w-0 flex-1">
					<button
						type="button"
						onclick={() => {
							onDismiss(toast.id);
							onOpen(toast.item);
						}}
						class="w-full text-left rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
					>
						<p class="text-xs font-semibold text-slate-900 dark:text-neutral-100 leading-snug break-words">
							{content.title}
						</p>
						<p class="text-xs text-slate-600 dark:text-neutral-400 mt-0.5 line-clamp-2 break-words">
							{content.body}
						</p>
					</button>

					{#if toast.error}
						<p role="alert" class="mt-2 text-[11px] font-medium text-rose-600 dark:text-rose-400">
							{toast.error}
						</p>
					{/if}

					{#if canAct}
						<div class="mt-2.5 flex items-center gap-2">
							<button
								type="button"
								disabled={Boolean(actionBusyId)}
								onclick={(e) => onDecision(toast.item, 'accept', e, true)}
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
								onclick={(e) => onDecision(toast.item, 'reject', e, true)}
								class="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-semibold border border-slate-200 dark:border-neutral-700 text-slate-700 dark:text-neutral-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:text-rose-700 dark:hover:text-rose-300 transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/40"
							>
								{#if isBusy && actionBusyDecision === 'reject'}
									<Loader2 class="h-3 w-3 animate-spin" aria-hidden="true" />
								{/if}
								{m.notif_action_decline()}
							</button>
						</div>
					{/if}
				</div>

				<button
					type="button"
					data-toast-dismiss
					data-toast-id={toast.id}
					onclick={() => onDismiss(toast.id)}
					aria-label={m.notif_toast_dismiss()}
					class="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-500 dark:text-neutral-400 hover:bg-slate-100 dark:hover:bg-neutral-800 hover:text-slate-700 dark:hover:text-neutral-200 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
				>
					<X class="h-3.5 w-3.5" aria-hidden="true" />
				</button>
			</div>

			{#if !toast.persistent && !reducedMotion}
				{#key toast.revision}
					<div class="h-0.5 w-full bg-slate-100 dark:bg-neutral-900">
						<div
							class="h-full origin-left toast-progress {progressBarColor(toast.item.type)}"
							style="animation-duration: {toast.durationMs}ms; animation-play-state: {toast.paused
								? 'paused'
								: 'running'};"
						></div>
					</div>
				{/key}
			{/if}
		</div>
	{/each}
</div>

<style>
	@keyframes toast-shrink {
		from {
			transform: scaleX(1);
		}
		to {
			transform: scaleX(0);
		}
	}

	.toast-progress {
		animation-name: toast-shrink;
		animation-timing-function: linear;
		animation-fill-mode: forwards;
	}
</style>
