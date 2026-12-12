<script lang="ts">
	import { untrack } from 'svelte';
	import { afterNavigate, replaceState } from '$app/navigation';
	import { realtime } from '$lib/client/realtime.svelte';
	import RideChat from '$lib/components/RideChat.svelte';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import Search from '@lucide/svelte/icons/search';
	import X from '@lucide/svelte/icons/x';
	import { normalizeForSearch } from '$lib/utils/format';
	import * as m from '$lib/paraglide/messages';
	import { getLocale } from '$lib/paraglide/runtime';
	import type { ConversationSummary } from '$lib/server/chat/conversations';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	let conversations = $state<ConversationSummary[]>(untrack(() => data.conversations));
	let selectedRideId = $state<string | null>(untrack(() => data.initialRideId));
	let typingByRide = $state<Record<string, Record<string, string>>>({});
	let mobileShowThread = $state(untrack(() => Boolean(data.initialRideId)));
	let isDesktop = $state(true);
	let searchQuery = $state('');
	let filter = $state<'all' | 'unread' | 'driver' | 'passenger'>('all');
	let chatNotice = $state<string | null>(
		untrack(() => (data.requestedRideUnavailable ? m.chat_ride_unavailable() : null))
	);

	// Plain non-reactive trackers so tapping mobile Back or switching threads never re-triggers $effect
	let lastUserId: string | null = untrack(() => data.currentUser?.id ?? null);
	let lastInitialRideId: string | null = untrack(() => data.initialRideId);
	let ssrSeedRideId = $state<string | null>(untrack(() => data.initialRideId));

	$effect(() => {
		if (typeof window === 'undefined') return;
		const mq = window.matchMedia('(min-width: 768px)');
		isDesktop = mq.matches;
		const onChange = (e: MediaQueryListEvent) => {
			isDesktop = e.matches;
		};
		mq.addEventListener('change', onChange);
		return () => mq.removeEventListener('change', onChange);
	});

	$effect(() => {
		const uid = data.currentUser?.id ?? null;
		const nextInitialRide = data.initialRideId;
		const unavailable = data.requestedRideUnavailable;
		if (uid !== lastUserId) {
			lastUserId = uid;
			lastInitialRideId = nextInitialRide;
			ssrSeedRideId = nextInitialRide;
			conversations = data.conversations;
			selectedRideId = nextInitialRide;
			mobileShowThread = Boolean(nextInitialRide);
			chatNotice = unavailable ? m.chat_ride_unavailable() : null;
		} else if (nextInitialRide !== lastInitialRideId) {
			lastInitialRideId = nextInitialRide;
			ssrSeedRideId = nextInitialRide;
			conversations = data.conversations;
			selectedRideId = nextInitialRide;
			mobileShowThread = Boolean(nextInitialRide);
			chatNotice = unavailable ? m.chat_ride_unavailable() : null;
		} else if (unavailable) {
			chatNotice = m.chat_ride_unavailable();
		}
	});

	function safeReplaceUrl(url: URL) {
		if (typeof window === 'undefined') return;
		try {
			replaceState(url, {});
		} catch {
			window.history.replaceState(window.history.state, '', url);
		}
	}

	afterNavigate(() => {
		if (data.requestedRideUnavailable && typeof window !== 'undefined') {
			queueMicrotask(() => {
				const url = new URL(window.location.href);
				if (url.searchParams.has('ride')) {
					url.searchParams.delete('ride');
					safeReplaceUrl(url);
				}
			});
		}
	});

	let filteredConversations = $derived(
		conversations.filter((conv) => {
			if (filter === 'unread' && conv.unreadCount === 0) return false;
			if (filter === 'driver' && conv.role !== 'driver') return false;
			if (filter === 'passenger' && conv.role !== 'passenger') return false;

			if (searchQuery.trim()) {
				const q = normalizeForSearch(searchQuery);
				const matchOrigin = normalizeForSearch(conv.origin).includes(q);
				const matchDest = normalizeForSearch(conv.destination).includes(q);
				const matchDriver = normalizeForSearch(conv.driverName).includes(q);
				const matchMsg = conv.lastMessage
					? normalizeForSearch(conv.lastMessage.content).includes(q)
					: false;
				if (!matchOrigin && !matchDest && !matchDriver && !matchMsg) return false;
			}

			return true;
		})
	);

	let selectedConversation = $derived(
		conversations.find((c) => c.rideId === selectedRideId) ?? null
	);

	let totalUnread = $derived(conversations.reduce((sum, c) => sum + c.unreadCount, 0));

	function selectConversation(rideId: string) {
		if (selectedRideId !== rideId) {
			// Once user switches away from initial SSR ride, never reuse stale SSR snapshot
			ssrSeedRideId = null;
		}
		selectedRideId = rideId;
		lastInitialRideId = rideId;
		mobileShowThread = true;
		// Optimistically clear unread count for selected conversation only if > 0
		if (conversations.some((c) => c.rideId === rideId && c.unreadCount > 0)) {
			conversations = conversations.map((c) =>
				c.rideId === rideId ? { ...c, unreadCount: 0 } : c
			);
		}
		// Keep URL ?ride= in sync without full reload
		if (typeof window !== 'undefined') {
			const url = new URL(window.location.href);
			url.searchParams.set('ride', rideId);
			safeReplaceUrl(url);
		}
	}

	function formatShortTime(iso: string): string {
		const date = new Date(iso);
		if (Number.isNaN(date.getTime())) return '';
		const now = new Date();
		const sameDay = date.toDateString() === now.toDateString();
		const loc = getLocale() === 'ro' ? 'ro-RO' : 'en-US';
		return sameDay
			? date.toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' })
			: date.toLocaleDateString(loc, { day: 'numeric', month: 'short' });
	}

	// Keep inbox list live via unified Socket.IO connection
	$effect(() => {
		const userId = data.currentUser?.id;
		if (!userId) return;

		let disposed = false;
		const ac = new AbortController();
		const typingTimers = new Map<string, ReturnType<typeof setTimeout>>();

		async function refreshInbox(trigger?: { rideId: string; action: string }) {
			try {
				const res = await fetch('/api/chat/conversations', { signal: ac.signal });
				if (!res.ok || disposed) return;
				const payload = (await res.json()) as { conversations: ConversationSummary[] };
				if (disposed) return;
				conversations = payload.conversations;

				if (selectedRideId && !payload.conversations.some((c) => c.rideId === selectedRideId)) {
					chatNotice = m.chat_ride_unavailable();
					selectedRideId = payload.conversations[0]?.rideId ?? null;
					mobileShowThread = false;
					if (typeof window !== 'undefined') {
						const url = new URL(window.location.href);
						if (selectedRideId) url.searchParams.set('ride', selectedRideId);
						else url.searchParams.delete('ride');
						safeReplaceUrl(url);
					}
				} else if (
					trigger &&
					trigger.action === 'ride_updated' &&
					trigger.rideId === selectedRideId
				) {
					chatNotice = m.chat_ride_updated_notice();
				}
			} catch {
				// Ignore transient/aborted errors
			}
		}

		const offMsg = realtime.on('chat:message', (incoming) => {
			if (disposed) return;

			// Clear typing indicator for this sender in this ride
			const rideTypers = typingByRide[incoming.rideId];
			if (rideTypers && rideTypers[incoming.senderId]) {
				const nextRideTypers = { ...rideTypers };
				delete nextRideTypers[incoming.senderId];
				const nextAll = { ...typingByRide };
				if (Object.keys(nextRideTypers).length === 0) {
					delete nextAll[incoming.rideId];
				} else {
					nextAll[incoming.rideId] = nextRideTypers;
				}
				typingByRide = nextAll;
			}

			const exists = conversations.some((c) => c.rideId === incoming.rideId);
			if (!exists) {
				void refreshInbox();
				return;
			}
			// Update sidebar immediately in-memory (no network lag)
			const tabVisible = typeof document === 'undefined' || document.visibilityState === 'visible';
			const threadVisible = tabVisible && (isDesktop || mobileShowThread);
			const updated = conversations.map((c) => {
				if (c.rideId !== incoming.rideId) return c;
				const shouldIncrement =
					incoming.senderId !== userId && !(threadVisible && selectedRideId === incoming.rideId);
				return {
					...c,
					lastMessage: incoming,
					unreadCount: shouldIncrement ? c.unreadCount + 1 : c.unreadCount
				};
			});
			updated.sort((a, b) => {
				const tA = a.lastMessage ? new Date(a.lastMessage.createdAt).getTime() : 0;
				const tB = b.lastMessage ? new Date(b.lastMessage.createdAt).getTime() : 0;
				return tB - tA;
			});
			conversations = updated;
		});

		const offRead = realtime.on('chat:read', (payload) => {
			if (disposed) return;
			if (
				payload.userId === userId &&
				conversations.some((c) => c.rideId === payload.rideId && c.unreadCount > 0)
			) {
				conversations = conversations.map((c) =>
					c.rideId === payload.rideId ? { ...c, unreadCount: 0 } : c
				);
			}
		});

		const offBooking = realtime.on('booking:updated', (event) => {
			if (!disposed) void refreshInbox({ rideId: event.rideId, action: event.action });
		});

		const offTyping = realtime.on('chat:typing', (payload) => {
			if (disposed || payload.userId === userId) return;

			const timerKey = `${payload.rideId}:${payload.userId}`;
			const prevTimer = typingTimers.get(timerKey);
			if (prevTimer) clearTimeout(prevTimer);

			const removeTyper = () => {
				const current = typingByRide[payload.rideId];
				if (!current || !current[payload.userId]) return;
				const nextRide = { ...current };
				delete nextRide[payload.userId];
				const nextAll = { ...typingByRide };
				if (Object.keys(nextRide).length === 0) {
					delete nextAll[payload.rideId];
				} else {
					nextAll[payload.rideId] = nextRide;
				}
				typingByRide = nextAll;
				typingTimers.delete(timerKey);
			};

			if (payload.isTyping) {
				typingByRide = {
					...typingByRide,
					[payload.rideId]: {
						...(typingByRide[payload.rideId] ?? {}),
						[payload.userId]: payload.userName
					}
				};
				typingTimers.set(timerKey, setTimeout(removeTyper, 4500));
			} else {
				removeTyper();
			}
		});

		return () => {
			disposed = true;
			ac.abort();
			for (const t of typingTimers.values()) clearTimeout(t);
			offMsg();
			offRead();
			offBooking();
			offTyping();
		};
	});
</script>

<svelte:head>
	<title>{m.nav_chat()} — StudentCarpool</title>
</svelte:head>

{#if chatNotice}
	<div
		role="status"
		class="mb-4 px-4 py-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs font-medium text-amber-800 dark:text-amber-300 flex items-center justify-between gap-3"
	>
		<span class="min-w-0 break-words">{chatNotice}</span>
		<button
			type="button"
			onclick={() => (chatNotice = null)}
			aria-label={m.common_close()}
			class="shrink-0 inline-flex h-7 w-7 items-center justify-center rounded-md text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50 transition-colors"
		>
			<X class="h-3.5 w-3.5" aria-hidden="true" />
		</button>
	</div>
{/if}

{#if !data.currentUser}
	<div class="bg-white dark:bg-neutral-950 rounded-xl border border-slate-200 dark:border-neutral-800 p-10 text-center space-y-3">
		<h1 class="text-lg font-bold text-slate-900 dark:text-neutral-50">{m.chat_login_title()}</h1>
		<p class="text-sm text-slate-500 dark:text-neutral-400">{m.chat_login_subtitle()}</p>
		<a
			href="/login?redirectTo=/chat"
			class="inline-block px-4 py-2 rounded-lg text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 transition-colors"
		>
			{m.nav_login()}
		</a>
	</div>
{:else if conversations.length === 0}
	<div class="bg-white dark:bg-neutral-950 rounded-xl border border-slate-200 dark:border-neutral-800 p-10 text-center space-y-3">
		<h1 class="text-lg font-bold text-slate-900 dark:text-neutral-50">{m.chat_empty_title()}</h1>
		<p class="text-sm text-slate-500 dark:text-neutral-400 max-w-md mx-auto">
			{m.chat_empty_subtitle()}
		</p>
		<a
			href="/"
			class="inline-block px-4 py-2 rounded-lg text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 transition-colors"
		>
			{m.chat_explore_rides()}
		</a>
	</div>
{:else}
	<div class="bg-white dark:bg-neutral-950 rounded-xl border border-slate-200 dark:border-neutral-800 shadow-sm overflow-hidden grid grid-cols-1 md:grid-cols-12 h-[calc(100dvh-6.5rem)] sm:h-[calc(100dvh-9.5rem)] min-h-[min(22rem,calc(100dvh-6.5rem))] md:min-h-[min(30rem,calc(100dvh-9.5rem))] max-h-[52rem]">
		<!-- Conversations sidebar -->
		<aside
			class="md:col-span-4 md:border-r border-slate-200 dark:border-neutral-800 flex flex-col min-h-0 {mobileShowThread
				? 'hidden md:flex'
				: 'flex'}"
		>
			<div class="px-4 py-3.5 border-b border-slate-200 dark:border-neutral-800 space-y-2.5 shrink-0">
				<div class="flex items-center justify-between">
					<div>
						<h1 class="text-sm font-bold text-slate-900 dark:text-neutral-50">
							{m.chat_inbox_title({ count: conversations.length })}
						</h1>
						<p class="text-[11px] text-slate-500 dark:text-neutral-400">{m.chat_inbox_subtitle()}</p>
					</div>
				</div>

				<!-- Search input -->
				<div class="relative">
					<Search class="pointer-events-none absolute left-2.5 top-2.5 sm:top-2 h-3.5 w-3.5 text-slate-400 dark:text-neutral-500" aria-hidden="true" />
					<input
						type="text"
						bind:value={searchQuery}
						aria-label={m.chat_search_placeholder()}
						placeholder={m.chat_search_placeholder()}
						class="w-full pl-8 pr-8 py-1.5 text-base sm:text-xs rounded-lg border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-black text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
					/>
					{#if searchQuery}
						<button
							type="button"
							onclick={() => (searchQuery = '')}
							aria-label={m.common_clear_search()}
							class="absolute right-1 top-1/2 -translate-y-1/2 inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-500 dark:text-neutral-400 hover:text-slate-700 dark:hover:text-neutral-200"
						>
							<X class="h-3.5 w-3.5" aria-hidden="true" />
						</button>
					{/if}
				</div>

				<!-- Filter tabs -->
				<div
					role="tablist"
					aria-label={m.chat_inbox_title({ count: conversations.length })}
					class="flex items-center gap-1 bg-slate-100 dark:bg-neutral-900 p-0.5 rounded-lg text-[11px] font-semibold text-slate-600 dark:text-neutral-300 overflow-x-auto"
				>
					{#each [
						{ id: 'all', label: m.chat_filter_all() },
						{ id: 'unread', label: `${m.chat_filter_unread()}${totalUnread > 0 ? ` (${totalUnread})` : ''}` },
						{ id: 'driver', label: m.chat_filter_driver() },
						{ id: 'passenger', label: m.chat_filter_passenger() }
					] as tab (tab.id)}
						<button
							type="button"
							role="tab"
							aria-selected={filter === tab.id}
							onclick={() => (filter = tab.id as typeof filter)}
							class="shrink-0 whitespace-nowrap py-1 px-2.5 rounded-md transition-colors {filter === tab.id
								? 'bg-white dark:bg-neutral-950 text-slate-900 dark:text-neutral-50 shadow-sm'
								: 'hover:text-slate-900 dark:hover:text-white'}"
						>
							{tab.label}
						</button>
					{/each}
				</div>
			</div>

			<div class="divide-y divide-slate-100 dark:divide-neutral-800 overflow-y-auto flex-1">
				{#if filteredConversations.length === 0}
					<p class="px-4 py-8 text-center text-xs text-slate-500 dark:text-neutral-400">
						{m.chat_no_matches()}
					</p>
				{:else}
					{#each filteredConversations as conv (conv.rideId)}
						{@const isSelected = conv.rideId === selectedRideId}
						{@const typingList = Object.values(typingByRide[conv.rideId] ?? {})}
						<button
							type="button"
							aria-current={isSelected ? 'true' : undefined}
							onclick={() => selectConversation(conv.rideId)}
							class="w-full text-left px-4 py-3.5 transition-colors hover:bg-slate-50 dark:hover:bg-neutral-900 {isSelected
								? 'bg-blue-50/60 dark:bg-blue-950/40 border-l-2 border-l-blue-600'
								: 'border-l-2 border-l-transparent'}"
						>
							<div class="flex items-start justify-between gap-2">
								<p class="text-xs font-bold text-slate-900 dark:text-neutral-100 truncate flex items-center gap-1.5">
									<span class="truncate">{conv.origin}</span>
									<ArrowRight class="h-3 w-3 text-slate-400 dark:text-neutral-500 shrink-0" aria-hidden="true" />
									<span class="truncate">{conv.destination}</span>
								</p>
								{#if conv.lastMessage}
									<span class="text-[10px] tabular-nums text-slate-500 dark:text-neutral-400 shrink-0">
										{formatShortTime(conv.lastMessage.createdAt)}
									</span>
								{/if}
							</div>

							<div class="flex items-center gap-1.5 mt-1">
								<span
									class="text-[10px] font-semibold px-1.5 py-0.5 rounded border {conv.role === 'driver'
										? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800'
										: 'bg-slate-100 dark:bg-neutral-900 text-slate-600 dark:text-neutral-300 border-slate-200 dark:border-neutral-700'}"
								>
									{conv.role === 'driver' ? m.chat_driver_badge() : m.chat_passenger_badge()}
								</span>
								<span class="text-[11px] text-slate-500 dark:text-neutral-400">
									{conv.participantCount === 1
										? m.chat_participant_one()
										: m.chat_participant_many({ count: conv.participantCount })}
								</span>
							</div>

							<div class="flex items-center justify-between gap-2 mt-1.5">
								{#if typingList.length > 0}
									<p class="text-xs text-blue-600 dark:text-blue-400 italic truncate">
										{typingList.length === 1
											? m.chat_typing_one({ names: typingList[0] })
											: m.chat_typing_many({ names: typingList.join(', ') })}
									</p>
								{:else if conv.lastMessage}
									<p class="text-xs text-slate-500 dark:text-neutral-400 truncate">
										<span class="font-medium text-slate-700 dark:text-neutral-200">
											{conv.lastMessage.senderId === data.currentUser.id
												? m.chat_you()
												: conv.lastMessage.senderName}:
										</span>
										{conv.lastMessage.content}
									</p>
								{:else}
									<p class="text-xs text-slate-500 dark:text-neutral-400 italic">{m.chat_no_messages_yet()}</p>
								{/if}

								{#if conv.unreadCount > 0}
									<span class="inline-flex items-center justify-center min-w-[1.25rem] h-5 px-1.5 rounded-full text-[10px] font-bold tabular-nums bg-rose-600 text-white shrink-0">
										{conv.unreadCount > 99 ? '99+' : conv.unreadCount}
									</span>
								{/if}
							</div>
						</button>
					{/each}
				{/if}
			</div>
		</aside>

		<!-- Active conversation thread -->
		<section
			class="md:col-span-8 flex flex-col min-h-0 {mobileShowThread ? 'flex' : 'hidden md:flex'}"
		>
			{#if selectedConversation && selectedRideId}
				<div class="md:hidden px-4 py-2 border-b border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 shrink-0">
					<button
						type="button"
						onclick={() => (mobileShowThread = false)}
						class="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 dark:text-blue-400"
					>
						<ArrowLeft class="h-3.5 w-3.5" aria-hidden="true" />
						{m.chat_back_to_list()}
					</button>
				</div>

				<div class="flex-1 min-h-0 flex flex-col">
					{#if isDesktop || mobileShowThread}
						{#key selectedRideId}
							<RideChat
								rideId={selectedRideId}
								origin={selectedConversation.origin}
								destination={selectedConversation.destination}
								departureAt={selectedConversation.departureAt}
								meetingPoint={selectedConversation.meetingPoint}
								participantCount={selectedConversation.participantCount}
								currentUserId={data.currentUser.id}
								currentUserName={data.currentUser.name}
								role={selectedConversation.role}
								initialMessages={selectedRideId === ssrSeedRideId
									? data.initialMessages
									: undefined}
								initialCanSend={selectedRideId === ssrSeedRideId
									? data.initialCanSend
									: selectedConversation.canSend}
								initialOtherReadAt={selectedRideId === ssrSeedRideId
									? data.initialOtherReadAt
									: null}
							/>
						{/key}
					{/if}
				</div>
			{:else}
				<div class="flex-1 flex items-center justify-center text-sm text-slate-500 dark:text-neutral-400">
					{m.chat_select_prompt()}
				</div>
			{/if}
		</section>
	</div>
{/if}
