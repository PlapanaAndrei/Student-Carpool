<script lang="ts">
	import { tick, untrack } from 'svelte';
	import ArrowDown from '@lucide/svelte/icons/arrow-down';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import Calendar from '@lucide/svelte/icons/calendar';
	import MapPin from '@lucide/svelte/icons/map-pin';
	import RotateCw from '@lucide/svelte/icons/rotate-cw';
	import Send from '@lucide/svelte/icons/send';
	import Users from '@lucide/svelte/icons/users';
	import X from '@lucide/svelte/icons/x';
	import { realtime } from '$lib/client/realtime.svelte';
	import { localizeApiError } from '$lib/i18n/domainErrors';
	import * as m from '$lib/paraglide/messages';
	import { getLocale } from '$lib/paraglide/runtime';
	import {
		MAX_CHAT_MESSAGE_LENGTH,
		type ChatRole,
		type RideChatMessage
	} from '$lib/domain/chat';

	type DisplayMessage = RideChatMessage & {
		_pending?: boolean;
		_failed?: boolean;
	};

	const GROUP_WINDOW_MS = 3 * 60 * 1000;

	let {
		rideId,
		origin,
		destination,
		departureAt,
		meetingPoint,
		participantCount,
		currentUserId,
		currentUserName,
		role,
		initialMessages,
		initialCanSend = true,
		initialOtherReadAt = null
	}: {
		rideId: string;
		origin: string;
		destination: string;
		departureAt?: string;
		meetingPoint?: string;
		participantCount?: number;
		currentUserId: string;
		currentUserName: string;
		role: ChatRole;
		initialMessages?: RideChatMessage[];
		initialCanSend?: boolean;
		initialOtherReadAt?: string | null;
	} = $props();

	const seededMessages = untrack(() => initialMessages);
	let messages = $state<DisplayMessage[]>(seededMessages ? [...seededMessages] : []);
	let draft = $state('');
	let loading = $state(seededMessages === undefined);
	let sending = $state(false);
	let canSend = $state(untrack(() => initialCanSend));
	let errorMsg = $state<string | null>(null);

	$effect(() => {
		canSend = initialCanSend;
	});
	let typingUsers = $state<Record<string, { name: string; expiresAt: number }>>({});
	let onlineUserIds = $state<string[]>([]);
	let otherReadAt = $state<string | null>(untrack(() => initialOtherReadAt));
	let messagesContainer = $state<HTMLDivElement | null>(null);
	let showScrollBtn = $state(false);
	let unseenBelow = $state(0);

	let lastTypingSentAt = 0;
	let typingStopTimer: ReturnType<typeof setTimeout> | null = null;
	let isCurrentlyTyping = false;

	let activeTypingNames = $derived(Object.values(typingUsers).map((u) => u.name));
	let otherOnlineCount = $derived(onlineUserIds.filter((uid) => uid !== currentUserId).length);

	let groupedMessages = $derived.by(() => {
		return messages.map((msg, idx) => {
			const prev = messages[idx - 1];
			const msgDate = new Date(msg.createdAt);
			const prevDate = prev ? new Date(prev.createdAt) : null;

			const showDateDivider = !prevDate || msgDate.toDateString() !== prevDate.toDateString();
			const isSameSender = Boolean(prev && prev.senderId === msg.senderId);
			const isWithinWindow = Boolean(
				prevDate && msgDate.getTime() - prevDate.getTime() < GROUP_WINDOW_MS
			);
			const isGrouped = !showDateDivider && isSameSender && isWithinWindow;

			return {
				msg,
				showDateDivider,
				isGrouped
			};
		});
	});

	function formatTime(iso: string): string {
		const date = new Date(iso);
		if (Number.isNaN(date.getTime())) return '';
		const loc = getLocale() === 'ro' ? 'ro-RO' : 'en-US';
		return date.toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' });
	}

	function formatDayDivider(iso: string): string {
		const date = new Date(iso);
		if (Number.isNaN(date.getTime())) return '';
		const now = new Date();
		const yesterday = new Date(now);
		yesterday.setDate(now.getDate() - 1);

		if (date.toDateString() === now.toDateString()) return m.chat_today();
		if (date.toDateString() === yesterday.toDateString()) return m.chat_yesterday();

		const loc = getLocale() === 'ro' ? 'ro-RO' : 'en-US';
		return date.toLocaleDateString(loc, {
			day: 'numeric',
			month: 'long',
			year: date.getFullYear() !== now.getFullYear() ? 'numeric' : undefined
		});
	}

	function formatDeparture(iso: string): string {
		const date = new Date(iso);
		if (Number.isNaN(date.getTime())) return '';
		const loc = getLocale() === 'ro' ? 'ro-RO' : 'en-US';
		return date.toLocaleDateString(loc, {
			day: 'numeric',
			month: 'short',
			hour: '2-digit',
			minute: '2-digit'
		});
	}

	function isNearBottom(): boolean {
		if (!messagesContainer) return true;
		const { scrollTop, scrollHeight, clientHeight } = messagesContainer;
		return scrollHeight - scrollTop - clientHeight < 100;
	}

	function handleScroll() {
		const near = isNearBottom();
		showScrollBtn = !near;
		if (near && unseenBelow > 0) {
			unseenBelow = 0;
			markRead();
		} else if (near) {
			unseenBelow = 0;
		}
	}

	async function scrollToBottom(force = false) {
		await tick();
		if (!messagesContainer) return;
		if (force || isNearBottom()) {
			messagesContainer.scrollTop = messagesContainer.scrollHeight;
			showScrollBtn = false;
			if (unseenBelow > 0) {
				unseenBelow = 0;
				markRead();
			}
		}
	}

	function mergeMessages(incoming: RideChatMessage[]): number {
		const byId = new Map<string, DisplayMessage>();
		for (const existing of messages) {
			byId.set(existing.id, existing);
		}
		let insertedOtherCount = 0;
		for (const msg of incoming) {
			const hadById = byId.has(msg.id);
			let matchedOptimistic = false;
			if (msg.clientId) {
				for (const [k, v] of byId.entries()) {
					if (v.clientId === msg.clientId && k !== msg.id) {
						byId.delete(k);
						matchedOptimistic = true;
					}
				}
			}
			if (!hadById && !matchedOptimistic && msg.senderId !== currentUserId) {
				insertedOtherCount += 1;
			}
			byId.set(msg.id, msg);
		}
		messages = Array.from(byId.values()).sort((a, b) =>
			a.createdAt.localeCompare(b.createdAt)
		);
		return insertedOtherCount;
	}

	function upsertMessage(incoming: RideChatMessage): boolean {
		const existingIdx = messages.findIndex(
			(msg) =>
				msg.id === incoming.id ||
				(incoming.clientId && msg.clientId && msg.clientId === incoming.clientId)
		);

		if (existingIdx !== -1) {
			const updated = [...messages];
			updated[existingIdx] = incoming;
			messages = updated.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
			return false;
		}

		messages = [...messages, incoming].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
		return true;
	}

	let lastMarkReadSentAt = 0;
	function markRead(force = false) {
		if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
		const now = Date.now();
		if (!force && now - lastMarkReadSentAt < 400) return;
		lastMarkReadSentAt = now;
		void realtime.markRead(rideId);
	}

	function handleInput() {
		if (!canSend) return;
		if (!draft.trim()) {
			if (typingStopTimer) clearTimeout(typingStopTimer);
			if (isCurrentlyTyping) {
				isCurrentlyTyping = false;
				realtime.sendTyping(rideId, false);
			}
			return;
		}
		const now = Date.now();
		if (!isCurrentlyTyping || now - lastTypingSentAt > 2000) {
			isCurrentlyTyping = true;
			lastTypingSentAt = now;
			realtime.sendTyping(rideId, true);
		}
		if (typingStopTimer) clearTimeout(typingStopTimer);
		typingStopTimer = setTimeout(() => {
			if (isCurrentlyTyping) {
				isCurrentlyTyping = false;
				realtime.sendTyping(rideId, false);
			}
		}, 2500);
	}

	function clearTypingUser(userId: string) {
		if (typingUsers[userId]) {
			const next = { ...typingUsers };
			delete next[userId];
			typingUsers = next;
		}
	}

	function isMessageReadByOther(msg: DisplayMessage): boolean {
		if (msg.senderId !== currentUserId || msg._pending || msg._failed || !otherReadAt) return false;
		return new Date(otherReadAt).getTime() >= new Date(msg.createdAt).getTime();
	}

	// Main lifecycle: join Socket.IO room, sync history when needed, listen to live events
	$effect(() => {
		const currentRide = rideId;
		const userId = currentUserId;
		if (!currentRide || !userId) return;

		let disposed = false;
		const ac = new AbortController();

		errorMsg = null;
		typingUsers = {};

		const typingPruner = setInterval(() => {
			const now = Date.now();
			let changed = false;
			const next: Record<string, { name: string; expiresAt: number }> = {};
			for (const [uid, info] of Object.entries(typingUsers)) {
				if (info.expiresAt > now) {
					next[uid] = info;
				} else {
					changed = true;
				}
			}
			if (changed) typingUsers = next;
		}, 1000);

		const onVisibility = () => {
			if (document.visibilityState === 'hidden') {
				// Leave active-room presence so backgrounded tabs still receive notifications & Web Push
				realtime.leaveRide(currentRide);
			} else if (document.visibilityState === 'visible') {
				void realtime.joinRide(currentRide).then((res) => {
					if (!disposed && res.ok && res.onlineUserIds) {
						onlineUserIds = res.onlineUserIds;
					}
				});
				const latest = [...messages].reverse().find((msg) => !msg._pending && !msg._failed);
				void syncHistory(latest?.id);
				markRead();
			}
		};
		document.addEventListener('visibilitychange', onVisibility);

		async function syncHistory(afterId?: string) {
			const url = afterId
				? `/api/rides/${encodeURIComponent(currentRide)}/messages?after=${encodeURIComponent(afterId)}`
				: `/api/rides/${encodeURIComponent(currentRide)}/messages`;

			try {
				const res = await fetch(url, { signal: ac.signal });
				if (disposed) return;

				if (!res.ok) {
					const body = await res.json().catch(() => ({}));
					const code =
						body.error ||
						(res.status === 404 ? 'RIDE_NOT_FOUND' : res.status === 403 ? 'CHAT_ACCESS_DENIED' : undefined);
					if (res.status === 403 || res.status === 404) {
						canSend = false;
						errorMsg = localizeApiError(code, m.chat_err_load());
					} else if (!afterId) {
						errorMsg = localizeApiError(code, m.chat_err_load());
					}
					return;
				}

				const data = (await res.json()) as {
					messages: RideChatMessage[];
					canSend: boolean;
					otherReadAt: string | null;
				};
				if (disposed) return;

				canSend = data.canSend;
				if (data.otherReadAt && (!otherReadAt || data.otherReadAt > otherReadAt)) {
					otherReadAt = data.otherReadAt;
				}
				errorMsg = null;

				if (!afterId || data.messages.length > 0) {
					const addedOthers = mergeMessages(data.messages);
					if (afterId && addedOthers > 0 && !isNearBottom()) {
						unseenBelow += addedOthers;
						showScrollBtn = true;
					}
				}

				markRead();
			} catch (err) {
				if (disposed || (err as Error).name === 'AbortError') return;
				if (!afterId && messages.length === 0) {
					errorMsg = m.chat_err_network_load();
				}
			} finally {
				if (!disposed && !afterId) {
					loading = false;
					await scrollToBottom(true);
				}
			}
		}

		// Subscribe to Socket.IO events for this ride
		const offMessage = realtime.on('chat:message', (incoming) => {
			if (disposed || incoming.rideId !== currentRide) return;
			const shouldStick = isNearBottom() || incoming.senderId === userId;
			const inserted = upsertMessage(incoming);
			clearTypingUser(incoming.senderId);
			if (shouldStick) {
				if (incoming.senderId !== userId) {
					markRead(true);
				}
				void scrollToBottom(true);
			} else if (inserted && incoming.senderId !== userId) {
				unseenBelow += 1;
				showScrollBtn = true;
			}
		});

		const offTyping = realtime.on('chat:typing', (payload) => {
			if (disposed || payload.rideId !== currentRide || payload.userId === userId) return;
			if (payload.isTyping) {
				typingUsers = {
					...typingUsers,
					[payload.userId]: { name: payload.userName, expiresAt: Date.now() + 4500 }
				};
			} else {
				clearTypingUser(payload.userId);
			}
		});

		const offRead = realtime.on('chat:read', (payload) => {
			if (disposed || payload.rideId !== currentRide || payload.userId === userId) return;
			if (!otherReadAt || payload.readAt > otherReadAt) {
				otherReadAt = payload.readAt;
			}
		});

		const offPresence = realtime.on('chat:presence', (payload) => {
			if (disposed || payload.rideId !== currentRide) return;
			onlineUserIds = payload.onlineUserIds;
		});

		// Join ride room over Socket.IO only when tab is visible
		if (typeof document === 'undefined' || document.visibilityState === 'visible') {
			void realtime.joinRide(currentRide).then((res) => {
				if (disposed) return;
				if (res.ok && res.onlineUserIds) {
					onlineUserIds = res.onlineUserIds;
				}
			});
		}

		if (seededMessages !== undefined) {
			loading = false;
			void scrollToBottom(true);
			markRead();
		} else {
			loading = true;
			void syncHistory();
		}

		return () => {
			disposed = true;
			ac.abort();
			clearInterval(typingPruner);
			if (typingStopTimer) clearTimeout(typingStopTimer);
			if (isCurrentlyTyping) {
				isCurrentlyTyping = false;
				realtime.sendTyping(currentRide, false);
			}
			document.removeEventListener('visibilitychange', onVisibility);
			offMessage();
			offTyping();
			offRead();
			offPresence();
			realtime.leaveRide(currentRide);
		};
	});

	// Event-driven reconnect backfill: fires ONLY on actual reconnects (not initial SSR hydration)
	let lastHandledReconnectCount = untrack(() => realtime.reconnectCount);
	$effect(() => {
		const count = realtime.reconnectCount;
		const currentRide = rideId;
		if (count <= lastHandledReconnectCount || !currentRide) return;
		lastHandledReconnectCount = count;

		const ac = new AbortController();
		const latest = untrack(() =>
			[...messages].reverse().find((msg) => !msg._pending && !msg._failed)
		);
		const url = latest?.id
			? `/api/rides/${encodeURIComponent(currentRide)}/messages?after=${encodeURIComponent(latest.id)}`
			: `/api/rides/${encodeURIComponent(currentRide)}/messages`;

		void fetch(url, { signal: ac.signal })
			.then(async (res) => {
				if (res.status === 403 || res.status === 404) {
					canSend = false;
					const body = await res.json().catch(() => ({}));
					const code = body.error || (res.status === 404 ? 'RIDE_NOT_FOUND' : 'CHAT_ACCESS_DENIED');
					errorMsg = localizeApiError(code, m.chat_err_load());
					return null;
				}
				return res.ok ? res.json() : null;
			})
			.then(
				(
					data: {
						messages?: RideChatMessage[];
						canSend?: boolean;
						otherReadAt?: string | null;
					} | null
				) => {
					if (!data || currentRide !== rideId) return;
					if (typeof data.canSend === 'boolean') canSend = data.canSend;
					if (data.otherReadAt && (!otherReadAt || data.otherReadAt > otherReadAt)) {
						otherReadAt = data.otherReadAt;
					}
					if (data.messages && data.messages.length > 0) {
						const addedOthers = mergeMessages(data.messages);
						if (isNearBottom()) {
							markRead();
							void scrollToBottom(true);
						} else if (addedOthers > 0) {
							unseenBelow += addedOthers;
							showScrollBtn = true;
						}
					}
				}
			)
			.catch(() => {});

		return () => ac.abort();
	});

	async function dispatchMessage(content: string, existingClientId?: string) {
		if (sending || !canSend) return;
		const clientId =
			existingClientId ??
			(typeof crypto !== 'undefined' && 'randomUUID' in crypto
				? crypto.randomUUID()
				: `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);

		const optimisticId = `optimistic-${clientId}`;

		const optimisticMsg: DisplayMessage = {
			id: optimisticId,
			rideId,
			senderId: currentUserId,
			senderName: currentUserName,
			senderRole: role,
			content,
			clientId,
			createdAt: new Date().toISOString(),
			_pending: true,
			_failed: false
		};

		if (existingClientId) {
			messages = messages.map((msg) =>
				msg.clientId === existingClientId && (msg._failed || msg._pending) ? optimisticMsg : msg
			);
		} else {
			messages = [...messages, optimisticMsg];
		}

		sending = true;
		errorMsg = null;
		await scrollToBottom(true);

		try {
			const res = await realtime.sendMessage(rideId, content, clientId);
			if (!res.ok) {
				if (
					res.errorCode === 'RIDE_NOT_FOUND' ||
					res.errorCode === 'CHAT_CLOSED' ||
					res.errorCode === 'CHAT_ACCESS_DENIED'
				) {
					canSend = false;
				}
				// Only mark the still-pending optimistic bubble as failed (never clobber an already-delivered server message)
				messages = messages.map((msg) =>
					msg.id === optimisticId && msg._pending
						? { ...msg, _pending: false, _failed: true }
						: msg
				);
				errorMsg = localizeApiError(res.errorCode, m.chat_err_send());
				return;
			}

			if (res.message) {
				upsertMessage(res.message);
				await scrollToBottom(true);
			}
		} catch {
			messages = messages.map((msg) =>
				msg.id === optimisticId && msg._pending
					? { ...msg, _pending: false, _failed: true }
					: msg
			);
			errorMsg = m.chat_err_network_send();
		} finally {
			sending = false;
		}
	}

	async function sendMessage(e?: Event) {
		e?.preventDefault();
		const content = draft.trim();
		if (!content || sending || !canSend) return;

		if (typingStopTimer) clearTimeout(typingStopTimer);
		if (isCurrentlyTyping) {
			isCurrentlyTyping = false;
			realtime.sendTyping(rideId, false);
		}

		draft = '';
		await dispatchMessage(content);
	}

	function dismissFailedMessage(id: string) {
		messages = messages.filter((msg) => msg.id !== id);
	}

	function handleKeydown(e: KeyboardEvent) {
		if (e.key === 'Enter' && !e.shiftKey) {
			e.preventDefault();
			void sendMessage();
		}
	}
</script>

<div class="h-full flex flex-col bg-slate-50/70 dark:bg-black overflow-hidden">
	<!-- Ride Details Header -->
	<div class="px-3.5 sm:px-4 py-2.5 sm:py-3 bg-white dark:bg-neutral-950 border-b border-slate-200 dark:border-neutral-800 shrink-0">
		<div class="flex items-center justify-between gap-3">
			<div class="min-w-0 flex-1">
				<div class="flex flex-wrap items-center gap-x-2 gap-y-1">
					<h2 class="text-sm font-bold text-slate-900 dark:text-neutral-100 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 break-words min-w-0">
						<span>{origin}</span>
						<ArrowRight class="h-3.5 w-3.5 text-slate-400 dark:text-neutral-500 shrink-0" aria-hidden="true" />
						<span>{destination}</span>
					</h2>
					{#if realtime.status === 'reconnecting'}
						<span class="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded border shrink-0 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800">
							<span class="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
							{m.chat_reconnecting()}
						</span>
					{:else if otherOnlineCount > 0}
						<span class="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-700 dark:text-emerald-400 shrink-0">
							<span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
							{m.chat_online()}
						</span>
					{/if}
				</div>

				{#if departureAt || meetingPoint || participantCount}
					<div class="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-[11px] text-slate-500 dark:text-neutral-400">
						{#if departureAt}
							<span class="inline-flex items-center gap-1">
								<Calendar class="h-3 w-3 shrink-0" aria-hidden="true" />
								{formatDeparture(departureAt)}
							</span>
						{/if}
						{#if meetingPoint}
							<span class="inline-flex items-center gap-1 truncate max-w-xs">
								<MapPin class="h-3 w-3 shrink-0" aria-hidden="true" />
								<span class="truncate">{meetingPoint}</span>
							</span>
						{/if}
						{#if participantCount}
							<span class="inline-flex items-center gap-1">
								<Users class="h-3 w-3 shrink-0" aria-hidden="true" />
								{participantCount === 1
									? m.chat_participant_one()
									: m.chat_participant_many({ count: participantCount })}
							</span>
						{/if}
					</div>
				{:else}
					<p class="text-[11px] text-slate-500 dark:text-neutral-400 mt-0.5">{m.chat_visibility_hint()}</p>
				{/if}
			</div>
		</div>
	</div>

	{#if errorMsg}
		<div
			role="alert"
			class="px-4 py-2 bg-rose-50 dark:bg-rose-950/40 border-b border-rose-200 dark:border-rose-800 flex items-center justify-between gap-2 text-xs text-rose-700 dark:text-rose-300 shrink-0"
		>
			<span class="min-w-0 break-words">{errorMsg}</span>
			<button
				type="button"
				onclick={() => (errorMsg = null)}
				aria-label={m.common_close()}
				class="shrink-0 inline-flex h-7 w-7 items-center justify-center rounded-md text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-900/40 transition-colors"
			>
				<X class="h-3.5 w-3.5" aria-hidden="true" />
			</button>
		</div>
	{/if}

	<!-- Messages container + floating scroll-to-bottom button -->
	<div class="relative flex-1 min-h-0 flex flex-col">
		<div
			bind:this={messagesContainer}
			role="log"
			aria-live="polite"
			onscroll={handleScroll}
			class="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain p-3 sm:p-4"
		>
			{#if loading}
				<div class="space-y-3 py-4 animate-pulse" aria-busy="true">
					<div class="h-8 w-44 rounded-2xl bg-slate-200 dark:bg-neutral-900"></div>
					<div class="h-8 w-56 rounded-2xl bg-slate-200 dark:bg-neutral-900 ml-auto"></div>
					<div class="h-8 w-36 rounded-2xl bg-slate-200 dark:bg-neutral-900"></div>
				</div>
			{:else if messages.length === 0 && !errorMsg}
				<p class="text-xs text-slate-500 dark:text-neutral-400 text-center py-10">{m.chat_empty()}</p>
			{:else}
				{#each groupedMessages as entry (entry.msg.id)}
					{@const msg = entry.msg}
					{@const isOwn = msg.senderId === currentUserId}
					{@const isRead = isMessageReadByOther(msg)}

					{#if entry.showDateDivider}
						<div class="flex items-center justify-center my-4 first:mt-1">
							<span class="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-slate-200/70 dark:bg-neutral-900 text-slate-600 dark:text-neutral-400">
								{formatDayDivider(msg.createdAt)}
							</span>
						</div>
					{/if}

					<div class="flex flex-col {isOwn ? 'items-end' : 'items-start'} {entry.isGrouped ? 'mt-1' : 'mt-3 first:mt-0'}">
						{#if !entry.isGrouped}
							<div class="flex items-center gap-1.5 mb-1 px-1 text-[11px] text-slate-500 dark:text-neutral-400">
								<span class="font-medium text-slate-700 dark:text-neutral-300">
									{isOwn ? m.chat_you() : msg.senderName}
								</span>
								{#if msg.senderRole === 'driver'}
									<span class="px-1.5 py-0.2 rounded bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 text-[10px] font-semibold">
										{m.chat_driver_badge()}
									</span>
								{/if}
							</div>
						{/if}

						<div
							class="max-w-[85%] sm:max-w-[80%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed whitespace-pre-wrap break-words [overflow-wrap:anywhere] {isOwn
								? msg._failed
									? 'bg-rose-600 text-white rounded-br-sm'
									: 'bg-blue-600 text-white rounded-br-sm'
								: 'bg-white dark:bg-neutral-950 text-slate-800 dark:text-neutral-100 border border-slate-200 dark:border-neutral-800 rounded-bl-sm'} {msg._pending
								? 'opacity-70'
								: ''}"
						>
							{msg.content}
						</div>

						{#if msg._failed}
							<div class="flex items-center gap-1.5 mt-1 px-1 text-[10px] text-rose-600 dark:text-rose-400">
								<span>{m.chat_failed()}</span>
								{#if canSend}
									<button
										type="button"
										disabled={sending}
										onclick={() => dispatchMessage(msg.content, msg.clientId)}
										class="inline-flex items-center gap-1 font-semibold underline hover:text-rose-800 dark:hover:text-rose-300 disabled:opacity-50"
									>
										<RotateCw class="h-2.5 w-2.5" aria-hidden="true" />
										{m.chat_retry()}
									</button>
								{/if}
								<button
									type="button"
									onclick={() => dismissFailedMessage(msg.id)}
									aria-label={m.common_close()}
									class="inline-flex h-7 w-7 items-center justify-center rounded-md hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:text-rose-800 dark:hover:text-rose-300"
								>
									<X class="h-3 w-3" aria-hidden="true" />
								</button>
							</div>
						{:else}
							<span class="text-[10px] tabular-nums text-slate-500 dark:text-neutral-400 mt-0.5 px-1">
								{msg._pending ? m.chat_sending() : formatTime(msg.createdAt)}
								{#if isOwn && !msg._pending}
									· {isRead ? m.chat_read() : m.chat_sent()}
								{/if}
							</span>
						{/if}
					</div>
				{/each}
			{/if}
		</div>

		{#if showScrollBtn}
			<button
				type="button"
				onclick={() => scrollToBottom(true)}
				aria-label={m.chat_scroll_bottom()}
				class="absolute bottom-3 right-4 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-semibold bg-white dark:bg-neutral-950 text-slate-700 dark:text-neutral-200 border border-slate-200 dark:border-neutral-700 shadow-md hover:bg-slate-50 dark:hover:bg-neutral-900 transition-colors"
			>
				<ArrowDown class="h-3.5 w-3.5" aria-hidden="true" />
				{#if unseenBelow > 0}
					<span>{m.chat_new_messages_pill({ count: String(unseenBelow) })}</span>
				{/if}
			</button>
		{/if}
	</div>

	<!-- Typing indicator -->
	{#if activeTypingNames.length > 0}
		<div
			aria-live="polite"
			class="px-4 py-1.5 text-[11px] text-slate-500 dark:text-neutral-400 italic bg-slate-50 dark:bg-neutral-950 border-t border-slate-100 dark:border-neutral-800 shrink-0"
		>
			{activeTypingNames.length === 1
				? m.chat_typing_one({ names: activeTypingNames[0] })
				: m.chat_typing_many({ names: activeTypingNames.join(', ') })}
		</div>
	{/if}

	<!-- Composer -->
	<form onsubmit={sendMessage} class="p-3 bg-white dark:bg-neutral-950 border-t border-slate-200 dark:border-neutral-800 shrink-0">
		{#if !canSend}
			<p class="text-xs text-slate-500 dark:text-neutral-400 text-center py-1">{m.chat_closed_notice()}</p>
		{:else}
			<div class="flex items-end gap-2">
				<textarea
					bind:value={draft}
					oninput={handleInput}
					onkeydown={handleKeydown}
					rows="1"
					maxlength={MAX_CHAT_MESSAGE_LENGTH}
					aria-label={m.chat_input_label()}
					placeholder={m.chat_input_placeholder()}
					class="min-w-0 flex-1 resize-none field-sizing-content max-h-28 overflow-y-auto rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-black px-3 py-2 text-base sm:text-xs text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
				></textarea>

				<button
					type="submit"
					disabled={sending || !draft.trim()}
					class="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2.5 sm:py-2 rounded-lg text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
				>
					<Send class="h-3.5 w-3.5" aria-hidden="true" />
					{m.chat_send()}
				</button>
			</div>

			{#if draft.length > MAX_CHAT_MESSAGE_LENGTH - 150}
				<p class="text-[10px] tabular-nums text-slate-500 dark:text-neutral-400 text-right mt-1">
					{draft.length} / {MAX_CHAT_MESSAGE_LENGTH}
				</p>
			{/if}
		{/if}
	</form>
</div>
