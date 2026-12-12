<script lang="ts">
	import '../app.css';
	import { invalidateAll } from '$app/navigation';
	import { fly } from 'svelte/transition';
	import { page } from '$app/state';
	import { realtime } from '$lib/client/realtime.svelte';
	import { theme } from '$lib/client/theme.svelte';
	import NotificationBell from '$lib/components/NotificationBell.svelte';
	import Switch from '$lib/components/Switch.svelte';
	import Bell from '@lucide/svelte/icons/bell';
	import LogOut from '@lucide/svelte/icons/log-out';
	import Moon from '@lucide/svelte/icons/moon';
	import Settings from '@lucide/svelte/icons/settings';
	import Shield from '@lucide/svelte/icons/shield';
	import Sun from '@lucide/svelte/icons/sun';
	import * as m from '$lib/paraglide/messages';
	import type { Snippet } from 'svelte';
	import type { LayoutData } from './$types';

	let { data, children }: { data: LayoutData; children: Snippet } = $props();

	let menuOpen = $state(false);
	let busy = $state(false);
	let menuRef = $state<HTMLDivElement | null>(null);
	let unreadCount = $state(0);
	let currentUserId = $derived(data.currentUser?.id ?? null);

	$effect(() => {
		theme.init();
	});

	$effect(() => {
		unreadCount = data.initialUnreadCount;
	});

	function initials(name: string): string {
		return name
			.split(' ')
			.filter(Boolean)
			.slice(0, 2)
			.map((n) => n[0]?.toUpperCase() ?? '')
			.join('');
	}

	async function handleLogout() {
		busy = true;
		try {
			// Unsubscribe this browser's Web Push endpoint before signing out (protects shared devices)
			if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
				try {
					const reg = await navigator.serviceWorker.getRegistration('/sw.js');
					const sub = await reg?.pushManager.getSubscription();
					if (sub) {
						const endpoint = sub.endpoint;
						await sub.unsubscribe().catch(() => {});
						await fetch('/api/notifications/push', {
							method: 'DELETE',
							headers: { 'Content-Type': 'application/json' },
							body: JSON.stringify({ endpoint })
						}).catch(() => {});
					}
				} catch {
					// Best-effort cleanup
				}
			}

			await fetch('/api/session', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ action: 'logout' })
			});
			menuOpen = false;
			unreadCount = 0;
			await invalidateAll();
		} finally {
			busy = false;
		}
	}

	// Single authenticated Socket.IO connection per browser tab
	$effect(() => {
		const userId = currentUserId;
		if (!userId) {
			unreadCount = 0;
			realtime.disconnect();
			return;
		}

		realtime.connect(userId);
		const ac = new AbortController();
		let unreadSeq = 0;
		let unreadTimer: ReturnType<typeof setTimeout> | null = null;

		const refreshUnread = async () => {
			const seq = ++unreadSeq;
			try {
				const res = await fetch('/api/chat/conversations', { signal: ac.signal });
				if (!res.ok || seq !== unreadSeq) return;
				const payload = await res.json().catch(() => null);
				if (seq === unreadSeq && payload && typeof payload.totalUnread === 'number') {
					unreadCount = payload.totalUnread;
				}
			} catch {
				// Ignore abort/network errors
			}
		};

		const scheduleRefreshUnread = (delayMs = 0) => {
			if (unreadTimer) clearTimeout(unreadTimer);
			if (delayMs === 0) {
				void refreshUnread();
				return;
			}
			unreadTimer = setTimeout(() => {
				unreadTimer = null;
				void refreshUnread();
			}, delayMs);
		};

		const offMsg = realtime.on('chat:message', () => {
			// Brief coalesce lets active RideChat markRead() land first, preventing 0 -> 1 -> 0 badge flicker
			scheduleRefreshUnread(120);
		});

		const offRead = realtime.on('chat:read', () => {
			scheduleRefreshUnread(0);
		});

		const offBooking = realtime.on('booking:updated', () => {
			void invalidateAll();
			scheduleRefreshUnread(0);
		});

		return () => {
			if (unreadTimer) clearTimeout(unreadTimer);
			ac.abort();
			offMsg();
			offRead();
			offBooking();
		};
	});

	$effect(() => {
		if (!menuOpen) return;

		const onKeydown = (e: KeyboardEvent) => {
			if (e.key === 'Escape') menuOpen = false;
		};

		const onPointerDown = (e: MouseEvent) => {
			if (menuRef && !menuRef.contains(e.target as Node)) {
				menuOpen = false;
			}
		};

		window.addEventListener('keydown', onKeydown);
		window.addEventListener('mousedown', onPointerDown);

		return () => {
			window.removeEventListener('keydown', onKeydown);
			window.removeEventListener('mousedown', onPointerDown);
		};
	});
</script>

<div class="min-h-screen flex flex-col bg-slate-50 text-slate-900 dark:bg-black dark:text-neutral-100 font-sans transition-colors">
	<!-- Navigation bar -->
	<header class="border-b border-slate-200 bg-white dark:border-neutral-800 dark:bg-neutral-950 sticky top-0 z-30 transition-colors">
		<div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
			<!-- Logo and App Title -->
			<div class="flex items-center gap-6 sm:gap-8">
				<a href="/" class="flex items-center gap-3 group shrink-0">
					<div class="w-9 h-9 rounded-lg bg-blue-600 flex items-center justify-center text-white font-bold text-base shadow-sm">
						SC
					</div>
					<span class="hidden sm:inline font-bold text-base tracking-tight text-slate-900 dark:text-neutral-50">StudentCarpool</span>
				</a>

				<!-- Top Navigation Links -->
				<nav class="flex items-center gap-5 sm:gap-6 text-sm font-medium text-slate-600 dark:text-neutral-300">
					<a
						href="/"
						class="py-5 border-b-2 transition-colors {page.url.pathname === '/'
							? 'text-blue-600 dark:text-blue-400 font-semibold border-blue-600 dark:border-blue-400'
							: 'border-transparent hover:text-slate-900 dark:hover:text-white'}"
					>
						{m.nav_rides()}
					</a>
					<a
						href="/chat"
						class="py-5 border-b-2 transition-colors inline-flex items-center gap-2 {page.url.pathname.startsWith('/chat')
							? 'text-blue-600 dark:text-blue-400 font-semibold border-blue-600 dark:border-blue-400'
							: 'border-transparent hover:text-slate-900 dark:hover:text-white'}"
					>
						<span>{m.nav_chat()}</span>
						{#if unreadCount > 0}
							<span class="inline-flex items-center justify-center min-w-[1.25rem] h-5 px-1.5 rounded-full text-[11px] font-bold bg-rose-600 text-white">
								{unreadCount > 99 ? '99+' : unreadCount}
							</span>
						{/if}
					</a>
					{#if data.currentUser}
						<a
							href="/analytics"
							class="py-5 border-b-2 transition-colors {page.url.pathname.startsWith('/analytics')
								? 'text-blue-600 dark:text-blue-400 font-semibold border-blue-600 dark:border-blue-400'
								: 'border-transparent hover:text-slate-900 dark:hover:text-white'}"
						>
							{m.nav_analytics()}
						</a>
					{/if}
				</nav>
			</div>

			<!-- Right controls: Theme switch + User profile dropdown -->
			<div class="flex items-center gap-2 sm:gap-3">
				<Switch
					variant="icon"
					checked={theme.resolved === 'dark'}
					label={m.theme_toggle_label()}
					title={m.theme_toggle_label()}
					onchange={() => theme.toggle()}
				>
					{#snippet thumb(isDark)}
						{#if isDark}
							<Moon class="h-3.5 w-3.5" aria-hidden="true" />
						{:else}
							<Sun class="h-3.5 w-3.5" aria-hidden="true" />
						{/if}
					{/snippet}
				</Switch>

				{#if currentUserId}
					<NotificationBell
						userId={currentUserId}
						initialItems={data.initialNotifications}
						initialUnreadCount={data.initialNotificationUnreadCount}
						pushEnabled={data.initialPushEnabled}
					/>
				{/if}

				<div class="relative" bind:this={menuRef}>
				{#if data.currentUser}
					<button
						type="button"
						onclick={() => (menuOpen = !menuOpen)}
						aria-haspopup="menu"
						aria-expanded={menuOpen}
						class="flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-slate-100 dark:hover:bg-neutral-900 transition-colors text-left"
					>
						<div class="text-right hidden sm:block">
							<p class="text-xs font-semibold text-slate-900 dark:text-neutral-100">{data.currentUser.name}</p>
							<p class="text-[11px] text-slate-500 dark:text-neutral-400">{data.currentUser.email}</p>
						</div>
						<div class="w-9 h-9 rounded-full bg-slate-100 border border-slate-300 text-slate-700 dark:bg-neutral-900 dark:border-neutral-700 dark:text-neutral-200 flex items-center justify-center text-xs font-bold shrink-0">
							{initials(data.currentUser.name)}
						</div>
					</button>

					{#if menuOpen}
						<div
							role="menu"
							transition:fly={{ y: -6, duration: 150 }}
							class="absolute right-0 mt-2 w-64 rounded-xl bg-white border border-slate-200 dark:bg-neutral-950 dark:border-neutral-800 shadow-lg py-1.5 z-40"
						>
							<div class="px-3.5 py-2.5 border-b border-slate-100 dark:border-neutral-800">
								<p class="text-xs font-semibold text-slate-900 dark:text-neutral-100">{data.currentUser.name}</p>
								<p class="text-[11px] text-slate-500 dark:text-neutral-400 truncate">{data.currentUser.email}</p>
								{#if data.currentUser.universityName}
									<p class="text-[10px] text-slate-400 dark:text-neutral-500 mt-0.5 truncate">{data.currentUser.universityName}</p>
								{/if}
							</div>

							<div class="py-1 border-b border-slate-100 dark:border-neutral-800">
								<a
									href="/notifications"
									role="menuitem"
									onclick={() => (menuOpen = false)}
									class="flex items-center gap-2.5 w-full text-left px-3.5 py-2 text-xs text-slate-700 dark:text-neutral-200 hover:bg-slate-50 dark:hover:bg-neutral-900 transition-colors"
								>
									<Bell class="h-3.5 w-3.5 text-slate-400 dark:text-neutral-500" aria-hidden="true" />
									{m.nav_notifications()}
								</a>
								<a
									href="/settings"
									role="menuitem"
									onclick={() => (menuOpen = false)}
									class="flex items-center gap-2.5 w-full text-left px-3.5 py-2 text-xs text-slate-700 dark:text-neutral-200 hover:bg-slate-50 dark:hover:bg-neutral-900 transition-colors"
								>
									<Settings class="h-3.5 w-3.5 text-slate-400 dark:text-neutral-500" aria-hidden="true" />
									{m.nav_settings()}
								</a>
								<a
									href="/settings/security"
									role="menuitem"
									onclick={() => (menuOpen = false)}
									class="flex items-center gap-2.5 w-full text-left px-3.5 py-2 text-xs text-slate-700 dark:text-neutral-200 hover:bg-slate-50 dark:hover:bg-neutral-900 transition-colors"
								>
									<Shield class="h-3.5 w-3.5 text-slate-400 dark:text-neutral-500" aria-hidden="true" />
									{m.nav_security()}
								</a>
							</div>

							<div class="pt-1">
								<button
									type="button"
									role="menuitem"
									disabled={busy}
									onclick={handleLogout}
									class="flex items-center gap-2.5 w-full text-left px-3.5 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors disabled:opacity-50"
								>
									<LogOut class="h-3.5 w-3.5" aria-hidden="true" />
									{m.nav_logout()}
								</button>
							</div>
						</div>
					{/if}
				{:else}
					<div class="flex items-center gap-2">
						<a
							href="/login"
							class="px-3.5 py-2 rounded-lg text-xs font-semibold text-slate-700 dark:text-neutral-200 hover:bg-slate-100 dark:hover:bg-neutral-900 transition-colors"
						>
							{m.nav_login()}
						</a>
						<a
							href="/register"
							class="px-3.5 py-2 rounded-lg text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 shadow-sm transition-colors"
						>
							{m.nav_register()}
						</a>
					</div>
				{/if}
				</div>
			</div>
		</div>
	</header>

	<!-- Page Content -->
	<main class="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8">
		{@render children()}
	</main>

	<!-- Minimal Footer -->
	<footer class="border-t border-slate-200 bg-white dark:border-neutral-800 dark:bg-neutral-950 py-6 transition-colors">
		<div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center justify-between text-xs text-slate-500 dark:text-neutral-400">
			<p>{m.footer_copy()}</p>
		</div>
	</footer>
</div>
