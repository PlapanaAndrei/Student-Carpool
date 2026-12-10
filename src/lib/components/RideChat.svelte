<script lang="ts">
	import { tick } from 'svelte';
	import * as m from '$lib/paraglide/messages';
	import { getLocale } from '$lib/paraglide/runtime';
	import {
		MAX_CHAT_MESSAGE_LENGTH,
		type ChatReadEvent,
		type ChatRole,
		type ChatTypingEvent,
		type RideChatMessage
	} from '$lib/domain/chat';

	interface UiChatMessage extends RideChatMessage {
		_pending?: boolean;
	}

	interface Props {
		rideId: string;
		rideTitle: string;
		currentUserId: string;
		currentUserName: string;
		role: ChatRole;
		compact?: boolean;
		showFullChatLink?: boolean;
		onClose?: () => void;
	}

	let {
		rideId,
		rideTitle,
		currentUserId,
		currentUserName,
		role,
		compact = true,
		showFullChatLink = false,
		onClose
	}: Props = $props();

	let messages = $state<UiChatMessage[]>([]);
	let canSend = $state(true);
	let otherReadAt = $state<string | null>(null);
	let loading = $state(true);
	let sending = $state(false);
	let draft = $state('');
	let errorMsg = $state<string | null>(null);
	let connectionState = $state<'connecting' | 'open' | 'reconnecting' | 'closed'>('connecting');
	let typingUsers = $state<Record<string, string>>({});
	let messagesContainer = $state<HTMLDivElement | null>(null);

	let lastTypingSentAt = 0;
	let typingStopTimer: ReturnType<typeof setTimeout> | null = null;
	const remoteTypingTimers = new Map<string, ReturnType<typeof setTimeout>>();

	let typingList = $derived(Object.values(typingUsers));

	function isNearBottom(): boolean {
		if (!messagesContainer) return true;
		const distance =
			messagesContainer.scrollHeight -
			messagesContainer.scrollTop -
			messagesContainer.clientHeight;
		return distance < 80;
	}

	async function scrollToBottom(force = false) {
		if (!force && !isNearBottom()) return;
		await tick();
		if (messagesContainer) {
			messagesContainer.scrollTop = messagesContainer.scrollHeight;
		}
	}

	function upsertMessage(incoming: RideChatMessage) {
		const existingIndex = messages.findIndex(
			(msg) => msg.id === incoming.id || (incoming.clientId && msg.clientId === incoming.clientId)
		);

		if (existingIndex !== -1) {
			messages[existingIndex] = { ...incoming, _pending: false };
			return;
		}

		messages = [...messages, { ...incoming, _pending: false }].sort(
			(a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
		);
	}

	function formatTime(iso: string): string {
		const date = new Date(iso);
		if (Number.isNaN(date.getTime())) return '';
		const loc = getLocale() === 'ro' ? 'ro-RO' : 'en-US';
		return date.toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' });
	}

	function isReadByOther(msg: UiChatMessage): boolean {
		if (msg.senderId !== currentUserId || msg._pending || !otherReadAt) return false;
		return new Date(otherReadAt).getTime() >= new Date(msg.createdAt).getTime();
	}

	async function markRead(activeRideId: string) {
		if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
		try {
			await fetch(`/api/rides/${encodeURIComponent(activeRideId)}/messages/read`, {
				method: 'POST'
			});
		} catch {
			// Best-effort read receipt
		}
	}

	async function notifyTyping(activeRideId: string, isTyping: boolean) {
		try {
			await fetch(`/api/rides/${encodeURIComponent(activeRideId)}/typing`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ isTyping })
			});
		} catch {
			// Ignore transient typing errors
		}
	}

	function handleDraftInput() {
		if (!canSend) return;
		const now = Date.now();
		if (draft.trim().length > 0 && now - lastTypingSentAt > 2500) {
			lastTypingSentAt = now;
			notifyTyping(rideId, true);
		}

		if (typingStopTimer) clearTimeout(typingStopTimer);
		typingStopTimer = setTimeout(() => {
			notifyTyping(rideId, false);
		}, 3000);
	}

	function clearRemoteTyping(userId: string) {
		const timer = remoteTypingTimers.get(userId);
		if (timer) {
			clearTimeout(timer);
			remoteTypingTimers.delete(userId);
		}
		if (userId in typingUsers) {
			const next = { ...typingUsers };
			delete next[userId];
			typingUsers = next;
		}
	}

	$effect(() => {
		const activeRideId = rideId;
		const activeUserId = currentUserId;
		const ac = new AbortController();

		messages = [];
		typingUsers = {};
		otherReadAt = null;
		loading = true;
		errorMsg = null;
		connectionState = 'connecting';

		let es: EventSource | null = null;

		const init = async () => {
			let lastId: string | null = null;

			try {
				const res = await fetch(
					`/api/rides/${encodeURIComponent(activeRideId)}/messages`,
					{ signal: ac.signal }
				);

				const data = await res.json().catch(() => ({}));
				if (!res.ok) {
					errorMsg = data.message || m.chat_err_load();
					connectionState = 'closed';
					return;
				}

				const fetched = Array.isArray(data.messages) ? (data.messages as RideChatMessage[]) : [];
				for (const msg of fetched) {
					upsertMessage(msg);
				}
				canSend = data.canSend !== false;
				otherReadAt = typeof data.otherReadAt === 'string' ? data.otherReadAt : null;

				if (fetched.length > 0) {
					lastId = fetched[fetched.length - 1].id;
				}

				await scrollToBottom(true);
				markRead(activeRideId);
			} catch (err) {
				if ((err as { name?: string })?.name !== 'AbortError') {
					errorMsg = m.chat_err_network_load();
					connectionState = 'closed';
				}
				return;
			} finally {
				if (!ac.signal.aborted) {
					loading = false;
				}
			}

			if (ac.signal.aborted) return;

			const streamUrl = lastId
				? `/api/rides/${encodeURIComponent(activeRideId)}/messages/stream?after=${encodeURIComponent(lastId)}`
				: `/api/rides/${encodeURIComponent(activeRideId)}/messages/stream`;

			es = new EventSource(streamUrl);

			es.addEventListener('connected', () => {
				connectionState = 'open';
				errorMsg = null;
			});

			es.onopen = () => {
				connectionState = 'open';
			};

			es.addEventListener('message', async (event) => {
				try {
					const incoming = JSON.parse((event as MessageEvent).data) as RideChatMessage;
					clearRemoteTyping(incoming.senderId);
					const shouldScroll = incoming.senderId === activeUserId || isNearBottom();
					upsertMessage(incoming);
					if (incoming.senderId !== activeUserId) {
						markRead(activeRideId);
					}
					if (shouldScroll) {
						await scrollToBottom(true);
					}
				} catch {
					// Ignore malformed event payloads
				}
			});

			es.addEventListener('typing', (event) => {
				try {
					const evt = JSON.parse((event as MessageEvent).data) as ChatTypingEvent;
					if (evt.userId === activeUserId) return;

					if (!evt.isTyping) {
						clearRemoteTyping(evt.userId);
						return;
					}

					typingUsers = { ...typingUsers, [evt.userId]: evt.userName };
					const existing = remoteTypingTimers.get(evt.userId);
					if (existing) clearTimeout(existing);
					remoteTypingTimers.set(
						evt.userId,
						setTimeout(() => clearRemoteTyping(evt.userId), 4000)
					);
				} catch {
					// Ignore malformed typing payload
				}
			});

			es.addEventListener('read', (event) => {
				try {
					const evt = JSON.parse((event as MessageEvent).data) as ChatReadEvent;
					if (evt.userId !== activeUserId) {
						if (!otherReadAt || evt.readAt > otherReadAt) {
							otherReadAt = evt.readAt;
						}
					}
				} catch {
					// Ignore malformed read payload
				}
			});

			es.onerror = () => {
				if (es && es.readyState === EventSource.CLOSED) {
					connectionState = 'closed';
					errorMsg = m.chat_err_stream_closed();
				} else {
					connectionState = 'reconnecting';
				}
			};
		};

		const onVisibilityChange = () => {
			if (document.visibilityState === 'visible') {
				markRead(activeRideId);
			}
		};

		document.addEventListener('visibilitychange', onVisibilityChange);
		init();

		return () => {
			ac.abort();
			es?.close();
			document.removeEventListener('visibilitychange', onVisibilityChange);
			if (typingStopTimer) clearTimeout(typingStopTimer);
			for (const timer of remoteTypingTimers.values()) {
				clearTimeout(timer);
			}
			remoteTypingTimers.clear();
		};
	});

	async function sendMessage(event?: Event) {
		event?.preventDefault();
		const trimmed = draft.trim();
		if (!trimmed || !canSend || sending) return;

		if (trimmed.length > MAX_CHAT_MESSAGE_LENGTH) {
			errorMsg = m.chat_err_too_long({ max: MAX_CHAT_MESSAGE_LENGTH });
			return;
		}

		if (typingStopTimer) {
			clearTimeout(typingStopTimer);
			typingStopTimer = null;
		}
		notifyTyping(rideId, false);

		const clientId = crypto.randomUUID();
		const optimistic: UiChatMessage = {
			id: `temp_${clientId}`,
			rideId,
			senderId: currentUserId,
			senderName: currentUserName,
			senderRole: role,
			content: trimmed,
			createdAt: new Date().toISOString(),
			clientId,
			_pending: true
		};

		draft = '';
		errorMsg = null;
		sending = true;
		messages = [...messages, optimistic];
		await scrollToBottom(true);

		try {
			const res = await fetch(`/api/rides/${encodeURIComponent(rideId)}/messages`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ content: trimmed, clientId })
			});

			const data = await res.json().catch(() => ({}));

			if (!res.ok) {
				messages = messages.filter((msg) => msg.clientId !== clientId);
				draft = trimmed;
				errorMsg = data.message || m.chat_err_send();
				return;
			}

			if (data.message) {
				upsertMessage(data.message as RideChatMessage);
			}
		} catch {
			messages = messages.filter((msg) => msg.clientId !== clientId);
			draft = trimmed;
			errorMsg = m.chat_err_network_send();
		} finally {
			sending = false;
		}
	}

	function handleKeydown(event: KeyboardEvent) {
		if (event.key === 'Enter' && !event.shiftKey) {
			event.preventDefault();
			sendMessage();
		}
	}
</script>

<div
	class="{compact ? 'mt-4 rounded-xl border border-slate-200 dark:border-neutral-800' : 'h-full flex flex-col'} bg-slate-50/70 dark:bg-black overflow-hidden"
>
	<!-- Header -->
	<div class="px-4 py-3 bg-white dark:bg-neutral-950 border-b border-slate-200 dark:border-neutral-800 flex items-center justify-between gap-3 shrink-0">
		<div class="min-w-0">
			<div class="flex items-center gap-2">
				<h4 class="text-xs font-bold text-slate-900 dark:text-neutral-100 truncate">{rideTitle}</h4>
				<span
					class="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded border shrink-0 {connectionState === 'open'
						? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
						: connectionState === 'closed'
							? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
							: 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'}"
				>
					<span
						class="w-1.5 h-1.5 rounded-full {connectionState === 'open'
							? 'bg-emerald-500'
							: connectionState === 'closed'
								? 'bg-rose-500'
								: 'bg-amber-500'}"
					></span>
					{connectionState === 'open'
						? m.chat_live()
						: connectionState === 'closed'
							? m.chat_disconnected()
							: connectionState === 'reconnecting'
								? m.chat_reconnecting()
								: m.chat_connecting()}
				</span>
			</div>
			<p class="text-[11px] text-slate-500 dark:text-neutral-400 mt-0.5">{m.chat_visibility_hint()}</p>
		</div>

		<div class="flex items-center gap-2 shrink-0">
			{#if showFullChatLink}
				<a
					href={`/chat?ride=${encodeURIComponent(rideId)}`}
					class="text-xs font-medium text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 px-2 py-1 rounded hover:bg-blue-50 dark:hover:bg-blue-950/40 transition-colors"
				>
					{m.chat_open_full()}
				</a>
			{/if}
			{#if onClose}
				<button
					type="button"
					onclick={onClose}
					class="text-xs text-slate-500 dark:text-neutral-400 hover:text-slate-800 dark:hover:text-neutral-100 px-2 py-1 rounded hover:bg-slate-100 dark:hover:bg-neutral-900 transition-colors"
				>
					{m.chat_close()}
				</button>
			{/if}
		</div>
	</div>

	{#if errorMsg}
		<div class="px-4 py-2 bg-rose-50 dark:bg-rose-950/40 border-b border-rose-200 dark:border-rose-800 flex items-center justify-between text-xs text-rose-700 dark:text-rose-300 shrink-0">
			<span>{errorMsg}</span>
			<button
				type="button"
				onclick={() => (errorMsg = null)}
				class="text-rose-500 hover:text-rose-800 dark:hover:text-rose-200 font-semibold ml-3"
			>
				✕
			</button>
		</div>
	{/if}

	<!-- Messages list -->
	<div
		bind:this={messagesContainer}
		class="{compact ? 'h-64' : 'flex-1 min-h-[20rem]'} overflow-y-auto overscroll-contain p-4 space-y-3"
	>
		{#if loading}
			<p class="text-xs text-slate-400 text-center py-8">{m.chat_loading()}</p>
		{:else if messages.length === 0}
			<p class="text-xs text-slate-400 text-center py-8">{m.chat_empty()}</p>
		{:else}
			{#each messages as msg (msg.id)}
				{@const isOwn = msg.senderId === currentUserId}
				{@const read = isReadByOther(msg)}
				<div class="flex flex-col {isOwn ? 'items-end' : 'items-start'}">
					<div class="flex items-center gap-1.5 mb-1 px-1 text-[11px] text-slate-500 dark:text-neutral-400">
						<span class="font-medium text-slate-700 dark:text-neutral-300">{isOwn ? m.chat_you() : msg.senderName}</span>
						{#if msg.senderRole === 'driver'}
							<span class="px-1.5 py-0.2 rounded bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 text-[10px] font-semibold">
								{m.chat_driver_badge()}
							</span>
						{/if}
						<span class="text-slate-400">{formatTime(msg.createdAt)}</span>
					</div>

					<div
						class="max-w-[82%] rounded-xl px-3.5 py-2 text-xs leading-relaxed whitespace-pre-wrap break-words {isOwn
							? 'bg-blue-600 text-white rounded-br-sm'
							: 'bg-white dark:bg-neutral-950 text-slate-800 dark:text-neutral-100 border border-slate-200 dark:border-neutral-800 rounded-bl-sm'} {msg._pending
							? 'opacity-70'
							: ''}"
					>
						{msg.content}
					</div>

					{#if isOwn}
						<span class="text-[10px] text-slate-400 mt-0.5 px-1">
							{msg._pending ? m.chat_sending() : read ? m.chat_read() : m.chat_sent()}
						</span>
					{/if}
				</div>
			{/each}
		{/if}
	</div>

	{#if typingList.length > 0}
		<div class="px-4 py-1.5 text-[11px] text-slate-500 dark:text-neutral-400 italic bg-slate-50 dark:bg-neutral-950 border-t border-slate-100 dark:border-neutral-800 shrink-0">
			{typingList.length === 1
				? m.chat_typing_one({ names: typingList.join(', ') })
				: m.chat_typing_many({ names: typingList.join(', ') })}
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
					oninput={handleDraftInput}
					onblur={() => notifyTyping(rideId, false)}
					onkeydown={handleKeydown}
					rows="1"
					maxlength={MAX_CHAT_MESSAGE_LENGTH}
					placeholder={m.chat_input_placeholder()}
					class="flex-1 resize-none rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-black px-3 py-2 text-xs text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
				></textarea>

				<button
					type="submit"
					disabled={sending || !draft.trim()}
					class="px-4 py-2 rounded-lg text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
				>
					{m.chat_send()}
				</button>
			</div>

			{#if draft.length > MAX_CHAT_MESSAGE_LENGTH - 150}
				<p class="text-[10px] text-slate-400 text-right mt-1">
					{draft.length} / {MAX_CHAT_MESSAGE_LENGTH}
				</p>
			{/if}
		{/if}
	</form>
</div>
