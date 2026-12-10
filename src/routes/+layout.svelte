<script lang="ts">
	import '../app.css';
	import { invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import type { Snippet } from 'svelte';
	import type { LayoutData } from './$types';

	let { data, children }: { data: LayoutData; children: Snippet } = $props();

	let menuOpen = $state(false);
	let busy = $state(false);
	let loginEmail = $state('');
	let loginError = $state<string | null>(null);
	let menuRef = $state<HTMLDivElement | null>(null);
	let unreadCount = $state(0);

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

	async function handleLogin(event: Event) {
		event.preventDefault();
		if (!loginEmail.trim()) return;

		busy = true;
		loginError = null;

		try {
			const res = await fetch('/api/session', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ action: 'login', email: loginEmail.trim() })
			});

			const body = await res.json().catch(() => ({}));
			if (!res.ok) {
				loginError = body.message || 'Autentificarea a eșuat.';
				return;
			}

			loginEmail = '';
			menuOpen = false;
			await invalidateAll();
		} catch {
			loginError = 'Eroare de conexiune.';
		} finally {
			busy = false;
		}
	}

	// User-level SSE stream for live unread badge and live booking updates
	$effect(() => {
		const userId = data.currentUser?.id;
		if (!userId) {
			unreadCount = 0;
			return;
		}

		const ac = new AbortController();

		const refreshUnread = async () => {
			try {
				const res = await fetch('/api/chat/conversations', { signal: ac.signal });
				if (!res.ok) return;
				const payload = await res.json().catch(() => null);
				if (payload && typeof payload.totalUnread === 'number') {
					unreadCount = payload.totalUnread;
				}
			} catch {
				// Ignore abort/network errors
			}
		};

		const es = new EventSource('/api/chat/stream');

		es.addEventListener('message', () => {
			refreshUnread();
		});

		es.addEventListener('read', () => {
			refreshUnread();
		});

		es.addEventListener('booking_updated', () => {
			invalidateAll();
			refreshUnread();
		});

		return () => {
			ac.abort();
			es.close();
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

<div class="min-h-screen flex flex-col bg-slate-50 text-slate-900 font-sans">
	<!-- Navigation bar -->
	<header class="border-b border-slate-200 bg-white sticky top-0 z-30">
		<div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
			<!-- Logo and App Title -->
			<div class="flex items-center gap-6 sm:gap-8">
				<a href="/" class="flex items-center gap-3 group shrink-0">
					<div class="w-9 h-9 rounded-lg bg-blue-600 flex items-center justify-center text-white font-bold text-base shadow-sm">
						SC
					</div>
					<div class="hidden sm:flex flex-col">
						<span class="font-bold text-base tracking-tight text-slate-900">StudentCarpool</span>
						<span class="text-[11px] font-medium text-slate-500">Rețeaua Universitară din România</span>
					</div>
				</a>

				<!-- Top Navigation Links -->
				<nav class="flex items-center gap-5 sm:gap-6 text-sm font-medium text-slate-600">
					<a
						href="/"
						class="py-5 border-b-2 transition-colors {page.url.pathname === '/'
							? 'text-blue-600 font-semibold border-blue-600'
							: 'border-transparent hover:text-slate-900'}"
					>
						Curse
					</a>
					<a
						href="/chat"
						class="py-5 border-b-2 transition-colors inline-flex items-center gap-2 {page.url.pathname.startsWith('/chat')
							? 'text-blue-600 font-semibold border-blue-600'
							: 'border-transparent hover:text-slate-900'}"
					>
						<span>Chat</span>
						{#if unreadCount > 0}
							<span class="inline-flex items-center justify-center min-w-[1.25rem] h-5 px-1.5 rounded-full text-[11px] font-bold bg-rose-600 text-white">
								{unreadCount > 99 ? '99+' : unreadCount}
							</span>
						{/if}
					</a>
				</nav>
			</div>

			<!-- User profile dropdown -->
			<div class="relative" bind:this={menuRef}>
				{#if data.currentUser}
					<button
						type="button"
						onclick={() => (menuOpen = !menuOpen)}
						aria-haspopup="menu"
						aria-expanded={menuOpen}
						class="flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-slate-100 transition-colors text-left"
					>
						<div class="text-right hidden sm:block">
							<div class="flex items-center justify-end gap-1.5">
								<span class="text-xs font-semibold text-slate-900">{data.currentUser.name}</span>
								{#if data.currentUser.universityShortName}
									<span class="text-[10px] font-semibold bg-blue-50 text-blue-700 px-1.5 py-0.5 rounded border border-blue-200">
										{data.currentUser.universityShortName}
									</span>
								{/if}
							</div>
							<p class="text-[11px] text-slate-500">{data.currentUser.email}</p>
						</div>
						<div class="w-9 h-9 rounded-full bg-slate-100 border border-slate-300 text-slate-700 flex items-center justify-center text-xs font-bold shrink-0">
							{initials(data.currentUser.name)}
						</div>
					</button>

					{#if menuOpen}
						<div
							role="menu"
							class="absolute right-0 mt-2 w-64 rounded-xl bg-white border border-slate-200 shadow-lg py-1.5 z-40"
						>
							<div class="px-3.5 py-2.5 border-b border-slate-100">
								<p class="text-xs font-semibold text-slate-900">{data.currentUser.name}</p>
								<p class="text-[11px] text-slate-500 truncate">{data.currentUser.email}</p>
								{#if data.currentUser.universityName}
									<p class="text-[10px] text-slate-400 mt-0.5 truncate">{data.currentUser.universityName}</p>
								{/if}
							</div>

							<div class="pt-1">
								<button
									type="button"
									role="menuitem"
									disabled={busy}
									onclick={handleLogout}
									class="w-full text-left px-3.5 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 transition-colors disabled:opacity-50"
								>
									Deconectare
								</button>
							</div>
						</div>
					{/if}
				{:else}
					<button
						type="button"
						onclick={() => {
							loginError = null;
							menuOpen = !menuOpen;
						}}
						aria-haspopup="menu"
						aria-expanded={menuOpen}
						class="px-4 py-2 rounded-lg text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 shadow-sm transition-colors"
					>
						Conectare
					</button>

					{#if menuOpen}
						<form
							onsubmit={handleLogin}
							class="absolute right-0 mt-2 w-72 rounded-xl bg-white border border-slate-200 shadow-lg p-3.5 z-40 space-y-3"
						>
							<div>
								<p class="text-xs font-semibold text-slate-900">Autentificare universitară</p>
								<p class="text-[11px] text-slate-500 mt-0.5">
									Introdu adresa ta de e-mail instituțională.
								</p>
							</div>

							<div>
								<input
									type="email"
									required
									bind:value={loginEmail}
									placeholder="nume.prenume@s.unibuc.ro"
									class="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
								/>
							</div>

							{#if loginError}
								<p class="text-[11px] text-rose-600 leading-snug">{loginError}</p>
							{/if}

							<button
								type="submit"
								disabled={busy || !loginEmail.trim()}
								class="w-full px-3 py-2 rounded-lg text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 transition-colors disabled:opacity-50"
							>
								{busy ? 'Se conectează...' : 'Continuă'}
							</button>
						</form>
					{/if}
				{/if}
			</div>
		</div>
	</header>

	<!-- Page Content -->
	<main class="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8">
		{@render children()}
	</main>

	<!-- Minimal Footer -->
	<footer class="border-t border-slate-200 bg-white py-6">
		<div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
			<p>© 2026 StudentCarpool — Rețeaua Națională de Carpooling Universitar din România.</p>
			<p class="text-slate-400">Mobilitate studențească sustenabilă pentru toate universitățile acreditate.</p>
		</div>
	</footer>
</div>
