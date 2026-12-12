<script lang="ts">
	import '../app.css';
	import { untrack, type Snippet } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import { fly } from 'svelte/transition';
	import { page } from '$app/state';
	import { realtime } from '$lib/client/realtime.svelte';
	import { theme } from '$lib/client/theme.svelte';
	import NotificationBell from '$lib/components/NotificationBell.svelte';
	import Switch from '$lib/components/Switch.svelte';
	import { getInitials } from '$lib/utils/format';
	import Bell from '@lucide/svelte/icons/bell';
	import LogOut from '@lucide/svelte/icons/log-out';
	import Menu from '@lucide/svelte/icons/menu';
	import Moon from '@lucide/svelte/icons/moon';
	import Settings from '@lucide/svelte/icons/settings';
	import Shield from '@lucide/svelte/icons/shield';
	import Sun from '@lucide/svelte/icons/sun';
	import X from '@lucide/svelte/icons/x';
	import * as m from '$lib/paraglide/messages';
	import type { LayoutData } from './$types';

	let { data, children }: { data: LayoutData; children: Snippet } = $props();

	let menuOpen = $state(false);
	let mobileNavOpen = $state(false);
	let busy = $state(false);
	let menuRef = $state<HTMLDivElement | null>(null);
	let profileBtnRef = $state<HTMLButtonElement | null>(null);
	let mobileMenuBtnRef = $state<HTMLButtonElement | null>(null);
	let headerRef = $state<HTMLElement | null>(null);
	let unreadCount = $state(untrack(() => data.initialUnreadCount));
	let currentUserId = $derived(data.currentUser?.id ?? null);

	$effect(() => {
		theme.init();
	});

	$effect(() => {
		unreadCount = data.initialUnreadCount;
	});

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

		const offRead = realtime.on('chat:read', (payload) => {
			if (payload.userId !== userId) return;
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

	// Close mobile menu on route change
	$effect(() => {
		void page.url.pathname;
		mobileNavOpen = false;
	});

	$effect(() => {
		if (!menuOpen && !mobileNavOpen) return;

		const onKeydown = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				const wasMenu = menuOpen;
				const wasMobile = mobileNavOpen;
				menuOpen = false;
				mobileNavOpen = false;
				if (wasMenu) profileBtnRef?.focus();
				else if (wasMobile) mobileMenuBtnRef?.focus();
			}
		};

		const onPointerDown = (e: PointerEvent) => {
			const target = e.target as Node;
			if (menuOpen && menuRef && !menuRef.contains(target)) {
				menuOpen = false;
			}
			if (mobileNavOpen && headerRef && !headerRef.contains(target)) {
				mobileNavOpen = false;
			}
		};

		window.addEventListener('keydown', onKeydown);
		window.addEventListener('pointerdown', onPointerDown);

		return () => {
			window.removeEventListener('keydown', onKeydown);
			window.removeEventListener('pointerdown', onPointerDown);
		};
	});
</script>

<div class="min-h-dvh flex flex-col bg-slate-50 text-slate-900 dark:bg-black dark:text-neutral-100 font-sans transition-colors">
	<a
		href="#main-content"
		class="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2 focus:rounded-lg focus:bg-blue-600 focus:text-white focus:text-xs focus:font-semibold focus:shadow-lg"
	>
		{m.common_skip_to_content()}
	</a>
	<!-- Navigation bar -->
	<header
		bind:this={headerRef}
		class="border-b border-slate-200 bg-white dark:border-neutral-800 dark:bg-neutral-950 sticky top-0 z-30 transition-colors"
	>
		<div class="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-2 sm:gap-4">
			<!-- Logo and Inline Navigation (md+) -->
			<div class="flex items-center gap-4 md:gap-8 min-w-0">
				<a href="/" class="flex items-center gap-2.5 sm:gap-3 group shrink-0">
					<div class="w-9 h-9 rounded-lg bg-blue-600 flex items-center justify-center text-white font-bold text-base shadow-sm">
						SC
					</div>
					<span class="hidden sm:inline font-bold text-base tracking-tight text-slate-900 dark:text-neutral-50 whitespace-nowrap">
						StudentCarpool
					</span>
				</a>

				<nav
					aria-label={m.nav_menu()}
					class="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-neutral-300 h-16"
				>
					<a
						href="/"
						aria-current={page.url.pathname === '/' ? 'page' : undefined}
						class="h-16 inline-flex items-center border-b-2 transition-colors whitespace-nowrap {page.url.pathname === '/'
							? 'text-blue-600 dark:text-blue-400 font-semibold border-blue-600 dark:border-blue-400'
							: 'border-transparent hover:text-slate-900 dark:hover:text-white'}"
					>
						{m.nav_rides()}
					</a>
					<a
						href="/chat"
						aria-current={page.url.pathname.startsWith('/chat') ? 'page' : undefined}
						class="h-16 inline-flex items-center gap-2 border-b-2 transition-colors whitespace-nowrap {page.url.pathname.startsWith('/chat')
							? 'text-blue-600 dark:text-blue-400 font-semibold border-blue-600 dark:border-blue-400'
							: 'border-transparent hover:text-slate-900 dark:hover:text-white'}"
					>
						<span>{m.nav_chat()}</span>
						{#if unreadCount > 0}
							<span class="inline-flex items-center justify-center min-w-[1.25rem] h-5 px-1.5 rounded-full text-[11px] font-bold tabular-nums bg-rose-600 text-white">
								{unreadCount > 99 ? '99+' : unreadCount}
							</span>
						{/if}
					</a>
					{#if data.currentUser}
						<a
							href="/analytics"
							aria-current={page.url.pathname.startsWith('/analytics') ? 'page' : undefined}
							class="h-16 inline-flex items-center border-b-2 transition-colors whitespace-nowrap {page.url.pathname.startsWith('/analytics')
								? 'text-blue-600 dark:text-blue-400 font-semibold border-blue-600 dark:border-blue-400'
								: 'border-transparent hover:text-slate-900 dark:hover:text-white'}"
						>
							{m.nav_analytics()}
						</a>
					{/if}
				</nav>
			</div>

			<!-- Right controls: Theme switch, Notifications, Profile/Auth, Mobile Menu trigger -->
			<div class="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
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
							bind:this={profileBtnRef}
							type="button"
							onclick={() => {
								mobileNavOpen = false;
								menuOpen = !menuOpen;
							}}
							aria-expanded={menuOpen}
							aria-controls="profile-dropdown-panel"
							aria-label={`${m.common_profile_menu()} — ${data.currentUser.name}`}
							class="flex items-center gap-2.5 rounded-lg p-0.5 lg:px-2 lg:py-1.5 hover:bg-slate-100 dark:hover:bg-neutral-900 transition-colors text-left"
						>
							<div class="text-right hidden lg:block max-w-[180px]">
								<p class="text-xs font-semibold text-slate-900 dark:text-neutral-100 truncate">
									{data.currentUser.name}
								</p>
								<p class="text-[11px] text-slate-500 dark:text-neutral-400 truncate">
									{data.currentUser.email}
								</p>
							</div>
							<div
								aria-hidden="true"
								class="w-9 h-9 rounded-full bg-slate-100 border border-slate-300 text-slate-700 dark:bg-neutral-900 dark:border-neutral-700 dark:text-neutral-200 flex items-center justify-center text-xs font-bold shrink-0"
							>
								{getInitials(data.currentUser.name)}
							</div>
						</button>

						{#if menuOpen}
							<div
								id="profile-dropdown-panel"
								role="region"
								aria-label={data.currentUser.name}
								transition:fly={{ y: -6, duration: 150 }}
								class="fixed inset-x-3 top-[4.5rem] sm:absolute sm:inset-auto sm:right-0 sm:top-full sm:mt-2 sm:w-64 max-h-[calc(100dvh-5.5rem)] overflow-y-auto rounded-xl bg-white border border-slate-200 dark:bg-neutral-900 dark:border-neutral-700 ring-1 ring-black/5 dark:ring-white/10 shadow-xl py-1.5 z-40"
							>
								<div class="px-3.5 py-2.5 border-b border-slate-100 dark:border-neutral-800">
									<p class="text-xs font-semibold text-slate-900 dark:text-neutral-100 truncate">
										{data.currentUser.name}
									</p>
									<p class="text-[11px] text-slate-500 dark:text-neutral-400 truncate">
										{data.currentUser.email}
									</p>
									{#if data.currentUser.universityName}
										<p class="text-[10px] text-slate-500 dark:text-neutral-400 mt-0.5 truncate">
											{data.currentUser.universityName}
										</p>
									{/if}
								</div>

								<div class="py-1 border-b border-slate-100 dark:border-neutral-800">
									<a
										href="/notifications"
										onclick={() => (menuOpen = false)}
										class="flex items-center gap-2.5 w-full text-left px-3.5 py-2 text-xs text-slate-700 dark:text-neutral-200 hover:bg-slate-50 dark:hover:bg-neutral-900 transition-colors"
									>
										<Bell class="h-3.5 w-3.5 text-slate-400 dark:text-neutral-500" aria-hidden="true" />
										{m.nav_notifications()}
									</a>
									<a
										href="/settings"
										onclick={() => (menuOpen = false)}
										class="flex items-center gap-2.5 w-full text-left px-3.5 py-2 text-xs text-slate-700 dark:text-neutral-200 hover:bg-slate-50 dark:hover:bg-neutral-900 transition-colors"
									>
										<Settings class="h-3.5 w-3.5 text-slate-400 dark:text-neutral-500" aria-hidden="true" />
										{m.nav_settings()}
									</a>
									<a
										href="/settings/security"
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
						<div class="hidden sm:flex items-center gap-2">
							<a
								href="/login"
								class="px-3 py-2 rounded-lg text-xs font-semibold whitespace-nowrap text-slate-700 dark:text-neutral-200 hover:bg-slate-100 dark:hover:bg-neutral-900 transition-colors"
							>
								{m.nav_login()}
							</a>
							<a
								href="/register"
								class="px-3 py-2 rounded-lg text-xs font-semibold whitespace-nowrap text-white bg-blue-600 hover:bg-blue-700 shadow-sm transition-colors"
							>
								{m.nav_register()}
							</a>
						</div>
					{/if}
				</div>

				<!-- Mobile navigation toggle (< md) -->
				<button
					bind:this={mobileMenuBtnRef}
					type="button"
					onclick={() => {
						menuOpen = false;
						mobileNavOpen = !mobileNavOpen;
					}}
					aria-expanded={mobileNavOpen}
					aria-controls="mobile-nav-panel"
					aria-label={m.nav_menu()}
					class="md:hidden relative inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-slate-700 dark:text-neutral-200 hover:bg-slate-50 dark:hover:bg-neutral-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
				>
					{#if mobileNavOpen}
						<X class="h-4 w-4" aria-hidden="true" />
					{:else}
						<Menu class="h-4 w-4" aria-hidden="true" />
					{/if}
					{#if !mobileNavOpen && unreadCount > 0}
						<span class="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-rose-600 ring-2 ring-white dark:ring-neutral-950"></span>
					{/if}
				</button>
			</div>
		</div>

		<!-- Collapsible Mobile Navigation Panel (< md) -->
		{#if mobileNavOpen}
			<nav
				id="mobile-nav-panel"
				aria-label={m.nav_menu()}
				transition:fly={{ y: -6, duration: 150 }}
				class="md:hidden border-t border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 px-3 py-3 space-y-1 max-h-[calc(100dvh-4.5rem)] overflow-y-auto shadow-lg"
			>
				<a
					href="/"
					aria-current={page.url.pathname === '/' ? 'page' : undefined}
					onclick={() => (mobileNavOpen = false)}
					class="flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors {page.url.pathname === '/'
						? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-semibold'
						: 'text-slate-700 dark:text-neutral-200 hover:bg-slate-50 dark:hover:bg-neutral-900'}"
				>
					<span>{m.nav_rides()}</span>
				</a>
				<a
					href="/chat"
					aria-current={page.url.pathname.startsWith('/chat') ? 'page' : undefined}
					onclick={() => (mobileNavOpen = false)}
					class="flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors {page.url.pathname.startsWith('/chat')
						? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-semibold'
						: 'text-slate-700 dark:text-neutral-200 hover:bg-slate-50 dark:hover:bg-neutral-900'}"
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
						aria-current={page.url.pathname.startsWith('/analytics') ? 'page' : undefined}
						onclick={() => (mobileNavOpen = false)}
						class="flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors {page.url.pathname.startsWith('/analytics')
							? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-semibold'
							: 'text-slate-700 dark:text-neutral-200 hover:bg-slate-50 dark:hover:bg-neutral-900'}"
					>
						<span>{m.nav_analytics()}</span>
					</a>
				{:else}
					<div class="sm:hidden pt-2 mt-2 border-t border-slate-100 dark:border-neutral-800 grid grid-cols-2 gap-2">
						<a
							href="/login"
							onclick={() => (mobileNavOpen = false)}
							class="px-3 py-2.5 rounded-lg text-xs font-semibold text-center border border-slate-200 dark:border-neutral-700 text-slate-700 dark:text-neutral-200 hover:bg-slate-50 dark:hover:bg-neutral-900 transition-colors"
						>
							{m.nav_login()}
						</a>
						<a
							href="/register"
							onclick={() => (mobileNavOpen = false)}
							class="px-3 py-2.5 rounded-lg text-xs font-semibold text-center text-white bg-blue-600 hover:bg-blue-700 shadow-sm transition-colors"
						>
							{m.nav_register()}
						</a>
					</div>
				{/if}
			</nav>
		{/if}
	</header>

	<!-- Page Content -->
	<main id="main-content" class="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-8">
		{@render children()}
	</main>

	<!-- Minimal Footer -->
	<footer class="border-t border-slate-200 bg-white dark:border-neutral-800 dark:bg-neutral-950 py-5 sm:py-6 transition-colors">
		<div class="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 flex items-center justify-between text-xs text-slate-500 dark:text-neutral-400">
			<p>{m.footer_copy()}</p>
		</div>
	</footer>
</div>
