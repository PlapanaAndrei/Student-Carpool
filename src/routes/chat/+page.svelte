<script lang="ts">
	import RideChat from '$lib/components/RideChat.svelte';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import * as m from '$lib/paraglide/messages';
	import { getLocale } from '$lib/paraglide/runtime';
	import type { ChatTypingEvent } from '$lib/domain/chat';
	import type { ConversationSummary } from '$lib/server/chat/conversations';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	let conversations = $state<ConversationSummary[]>([]);
	let selectedRideId = $state<string | null>(null);
	let typingByRide = $state<Record<string, string>>({});
	let mobileShowThread = $state(false);

	$effect(() => {
		conversations = data.conversations;
		if (!selectedRideId || !data.conversations.some((c) => c.rideId === selectedRideId)) {
			selectedRideId = data.initialRideId;
		}
	});

	let selectedConversation = $derived(
		conversations.find((c) => c.rideId === selectedRideId) ?? null
	);

	function formatShortTime(iso: string): string {
		const date = new Date(iso);
		if (Number.isNaN(date.getTime())) return '';
		const loc = getLocale() === 'ro' ? 'ro-RO' : 'en-US';
		return date.toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' });
	}

	function selectConversation(rideId: string) {
		selectedRideId = rideId;
		mobileShowThread = true;
	}

	$effect(() => {
		const userId = data.currentUser?.id;
		if (!userId) return;

		const ac = new AbortController();
		const timers = new Map<string, ReturnType<typeof setTimeout>>();

		const refreshInbox = async () => {
			try {
				const res = await fetch('/api/chat/conversations', { signal: ac.signal });
				if (!res.ok) return;
				const payload = await res.json().catch(() => null);
				if (payload && Array.isArray(payload.conversations)) {
					conversations = payload.conversations;
				}
			} catch {
				// Ignore abort/network errors
			}
		};

		const es = new EventSource('/api/chat/stream');

		es.addEventListener('message', () => {
			refreshInbox();
		});

		es.addEventListener('read', () => {
			refreshInbox();
		});

		es.addEventListener('booking_updated', () => {
			refreshInbox();
		});

		es.addEventListener('typing', (event) => {
			try {
				const evt = JSON.parse((event as MessageEvent).data) as ChatTypingEvent;
				if (evt.userId === userId) return;

				const prev = timers.get(evt.rideId);
				if (prev) clearTimeout(prev);

				if (!evt.isTyping) {
					const next = { ...typingByRide };
					delete next[evt.rideId];
					typingByRide = next;
					return;
				}

				typingByRide = { ...typingByRide, [evt.rideId]: evt.userName };
				timers.set(
					evt.rideId,
					setTimeout(() => {
						const next = { ...typingByRide };
						delete next[evt.rideId];
						typingByRide = next;
						timers.delete(evt.rideId);
					}, 4000)
				);
			} catch {
				// Ignore malformed payloads
			}
		});

		return () => {
			ac.abort();
			es.close();
			for (const t of timers.values()) clearTimeout(t);
		};
	});
</script>

{#if !data.currentUser}
	<div class="bg-white dark:bg-neutral-950 rounded-xl border border-slate-200 dark:border-neutral-800 p-10 text-center max-w-lg mx-auto">
		<h1 class="text-lg font-bold text-slate-900 dark:text-neutral-50">{m.chat_login_title()}</h1>
		<p class="text-xs text-slate-500 dark:text-neutral-400 mt-2">{m.chat_login_subtitle()}</p>
		<div class="mt-5 flex items-center justify-center gap-3">
			<a
				href="/login?redirectTo=/chat"
				class="px-4 py-2 rounded-lg text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 transition-colors"
			>
				{m.nav_login()}
			</a>
			<a
				href="/register"
				class="px-4 py-2 rounded-lg text-xs font-semibold text-slate-700 dark:text-neutral-200 bg-slate-100 dark:bg-neutral-900 hover:bg-slate-200 dark:hover:bg-neutral-800 transition-colors"
			>
				{m.auth_create_account()}
			</a>
		</div>
	</div>
{:else if conversations.length === 0}
	<div class="bg-white dark:bg-neutral-950 rounded-xl border border-slate-200 dark:border-neutral-800 p-10 text-center max-w-lg mx-auto">
		<h1 class="text-lg font-bold text-slate-900 dark:text-neutral-50">{m.chat_empty_title()}</h1>
		<p class="text-xs text-slate-500 dark:text-neutral-400 mt-2">{m.chat_empty_subtitle()}</p>
		<a
			href="/"
			class="inline-block mt-5 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 transition-colors"
		>
			{m.chat_explore_rides()}
		</a>
	</div>
{:else}
	<div class="bg-white dark:bg-neutral-950 rounded-xl border border-slate-200 dark:border-neutral-800 shadow-sm overflow-hidden grid grid-cols-1 md:grid-cols-12 min-h-[34rem]">
		<!-- Left pane: conversations list -->
		<aside
			class="md:col-span-4 border-b md:border-b-0 md:border-r border-slate-200 dark:border-neutral-800 flex flex-col {mobileShowThread ? 'hidden md:flex' : 'flex'}"
		>
			<div class="px-4 py-3.5 border-b border-slate-200 dark:border-neutral-800 bg-slate-50/70 dark:bg-black">
				<h1 class="text-sm font-bold text-slate-900 dark:text-neutral-100">
					{m.chat_inbox_title({ count: conversations.length })}
				</h1>
				<p class="text-[11px] text-slate-500 dark:text-neutral-400 mt-0.5">{m.chat_inbox_subtitle()}</p>
			</div>

			<div class="divide-y divide-slate-100 dark:divide-neutral-800 overflow-y-auto flex-1">
				{#each conversations as conv (conv.rideId)}
					{@const isSelected = conv.rideId === selectedRideId}
					{@const typingName = typingByRide[conv.rideId]}
					<button
						type="button"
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
								<span class="text-[10px] text-slate-400 shrink-0">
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
							<span class="text-[11px] text-slate-500 dark:text-neutral-400 truncate">
								{conv.participantCount === 1
									? m.chat_participant_one()
									: m.chat_participant_many({ count: conv.participantCount })}
							</span>
						</div>

						<div class="flex items-center justify-between gap-2 mt-1.5">
							{#if typingName}
								<p class="text-[11px] text-blue-600 dark:text-blue-400 italic truncate">
									{m.chat_typing_one({ names: typingName })}
								</p>
							{:else if conv.lastMessage}
								<p class="text-[11px] text-slate-500 dark:text-neutral-400 truncate">
									<span class="font-medium text-slate-700 dark:text-neutral-200">
										{conv.lastMessage.senderId === data.currentUser.id
											? m.chat_you()
											: conv.lastMessage.senderName}:
									</span>
									{conv.lastMessage.content}
								</p>
							{:else}
								<p class="text-[11px] text-slate-400 italic truncate">{m.chat_no_messages_yet()}</p>
							{/if}

							{#if conv.unreadCount > 0}
								<span class="inline-flex items-center justify-center min-w-[1.25rem] h-5 px-1.5 rounded-full text-[10px] font-bold bg-rose-600 text-white shrink-0">
									{conv.unreadCount}
								</span>
							{/if}
						</div>
					</button>
				{/each}
			</div>
		</aside>

		<!-- Right pane: active conversation -->
		<section
			class="md:col-span-8 flex flex-col {mobileShowThread ? 'flex' : 'hidden md:flex'}"
		>
			{#if selectedConversation}
				<div class="md:hidden px-4 py-2 border-b border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-950">
					<button
						type="button"
						onclick={() => (mobileShowThread = false)}
						class="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 dark:text-blue-400"
					>
						<ArrowLeft class="h-3.5 w-3.5" aria-hidden="true" />
						{m.chat_back_to_list()}
					</button>
				</div>

				<div class="flex-1 flex flex-col">
					<RideChat
						rideId={selectedConversation.rideId}
						rideTitle={`${selectedConversation.origin} → ${selectedConversation.destination}`}
						currentUserId={data.currentUser.id}
						currentUserName={data.currentUser.name}
						role={selectedConversation.role}
						compact={false}
					/>
				</div>
			{:else}
				<div class="flex-1 flex items-center justify-center p-8 text-xs text-slate-400">
					{m.chat_select_prompt()}
				</div>
			{/if}
		</section>
	</div>
{/if}
