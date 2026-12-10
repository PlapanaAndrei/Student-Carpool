<script lang="ts">
	import { tick } from 'svelte';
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
			(m) => m.id === incoming.id || (incoming.clientId && m.clientId === incoming.clientId)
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
		return date.toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' });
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

		// Reset cleanly when switching rides or accounts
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
					errorMsg = data.message || 'Nu s-a putut încărca istoricul conversației.';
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
					errorMsg = 'Eroare de conexiune la încărcarea chat-ului.';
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
					errorMsg = 'Conexiunea live a fost închisă (sesiune expirată sau acces revocat).';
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
			errorMsg = `Mesajul nu poate depăși ${MAX_CHAT_MESSAGE_LENGTH} de caractere.`;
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
				messages = messages.filter((m) => m.clientId !== clientId);
				draft = trimmed;
				errorMsg = data.message || 'Mesajul nu a putut fi trimis.';
				return;
			}

			if (data.message) {
				upsertMessage(data.message as RideChatMessage);
			}
		} catch {
			messages = messages.filter((m) => m.clientId !== clientId);
			draft = trimmed;
			errorMsg = 'Eroare de rețea. Mesajul nu a fost trimis.';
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
	class="{compact ? 'mt-4 rounded-xl border border-slate-200' : 'h-full flex flex-col'} bg-slate-50/70 overflow-hidden"
>
	<!-- Header -->
	<div class="px-4 py-3 bg-white border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
		<div class="min-w-0">
			<div class="flex items-center gap-2">
				<h4 class="text-xs font-bold text-slate-900 truncate">{rideTitle}</h4>
				<span
					class="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded border shrink-0 {connectionState === 'open'
						? 'bg-emerald-50 text-emerald-700 border-emerald-200'
						: connectionState === 'closed'
							? 'bg-rose-50 text-rose-700 border-rose-200'
							: 'bg-amber-50 text-amber-700 border-amber-200'}"
				>
					<span
						class="w-1.5 h-1.5 rounded-full {connectionState === 'open'
							? 'bg-emerald-500'
							: connectionState === 'closed'
								? 'bg-rose-500'
								: 'bg-amber-500'}"
					></span>
					{connectionState === 'open'
						? 'Live'
						: connectionState === 'closed'
							? 'Deconectat'
							: connectionState === 'reconnecting'
								? 'Reconectare...'
								: 'Conectare...'}
				</span>
			</div>
			<p class="text-[11px] text-slate-500 mt-0.5">
				Vizibil doar șoferului și pasagerilor cu rezervare activă.
			</p>
		</div>

		<div class="flex items-center gap-2 shrink-0">
			{#if showFullChatLink}
				<a
					href={`/chat?ride=${encodeURIComponent(rideId)}`}
					class="text-xs font-medium text-blue-600 hover:text-blue-800 px-2 py-1 rounded hover:bg-blue-50 transition-colors"
				>
					Deschide în Chat
				</a>
			{/if}
			{#if onClose}
				<button
					type="button"
					onclick={onClose}
					class="text-xs text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100 transition-colors"
				>
					Închide
				</button>
			{/if}
		</div>
	</div>

	{#if errorMsg}
		<div class="px-4 py-2 bg-rose-50 border-b border-rose-200 flex items-center justify-between text-xs text-rose-700 shrink-0">
			<span>{errorMsg}</span>
			<button
				type="button"
				onclick={() => (errorMsg = null)}
				class="text-rose-500 hover:text-rose-800 font-semibold ml-3"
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
			<p class="text-xs text-slate-400 text-center py-8">Se încarcă mesajele...</p>
		{:else if messages.length === 0}
			<p class="text-xs text-slate-400 text-center py-8">
				Nu există încă mesaje. Scrie pentru a stabili detaliile întâlnirii sau bagajele.
			</p>
		{:else}
			{#each messages as msg (msg.id)}
				{@const isOwn = msg.senderId === currentUserId}
				{@const read = isReadByOther(msg)}
				<div class="flex flex-col {isOwn ? 'items-end' : 'items-start'}">
					<div class="flex items-center gap-1.5 mb-1 px-1 text-[11px] text-slate-500">
						<span class="font-medium text-slate-700">{isOwn ? 'Tu' : msg.senderName}</span>
						{#if msg.senderRole === 'driver'}
							<span class="px-1.5 py-0.2 rounded bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-semibold">
								Șofer
							</span>
						{/if}
						<span class="text-slate-400">{formatTime(msg.createdAt)}</span>
					</div>

					<div
						class="max-w-[82%] rounded-xl px-3.5 py-2 text-xs leading-relaxed whitespace-pre-wrap break-words {isOwn
							? 'bg-blue-600 text-white rounded-br-sm'
							: 'bg-white text-slate-800 border border-slate-200 rounded-bl-sm'} {msg._pending
							? 'opacity-70'
							: ''}"
					>
						{msg.content}
					</div>

					{#if isOwn}
						<span class="text-[10px] text-slate-400 mt-0.5 px-1">
							{msg._pending ? 'Se trimite...' : read ? 'Citit' : 'Trimis'}
						</span>
					{/if}
				</div>
			{/each}
		{/if}
	</div>

	{#if typingList.length > 0}
		<div class="px-4 py-1.5 text-[11px] text-slate-500 italic bg-slate-50 border-t border-slate-100 shrink-0">
			{typingList.join(', ')} {typingList.length === 1 ? 'scrie...' : 'scriu...'}
		</div>
	{/if}

	<!-- Composer -->
	<form onsubmit={sendMessage} class="p-3 bg-white border-t border-slate-200 shrink-0">
		{#if !canSend}
			<p class="text-xs text-slate-500 text-center py-1">
				Conversația este închisă deoarece cursa nu mai este deschisă.
			</p>
		{:else}
			<div class="flex items-end gap-2">
				<textarea
					bind:value={draft}
					oninput={handleDraftInput}
					onblur={() => notifyTyping(rideId, false)}
					onkeydown={handleKeydown}
					rows="1"
					maxlength={MAX_CHAT_MESSAGE_LENGTH}
					placeholder="Scrie un mesaj... (Enter pentru trimitere, Shift+Enter linie nouă)"
					class="flex-1 resize-none rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
				></textarea>

				<button
					type="submit"
					disabled={sending || !draft.trim()}
					class="px-4 py-2 rounded-lg text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
				>
					Trimite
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
