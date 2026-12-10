<script lang="ts">
	import { enhance } from '$app/forms';
	import { theme, type ThemeMode } from '$lib/client/theme.svelte';
	import type { NotificationPreferences } from '$lib/domain/notifications';
	import * as m from '$lib/paraglide/messages';
	import { getLocale, setLocale } from '$lib/paraglide/runtime';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let saving = $state(false);
	let currentLocale = $derived(getLocale());
	let notifPrefs = $state<NotificationPreferences>({
		bookingRequests: true,
		bookingUpdates: true,
		chatMessages: true,
		rideReminders: true,
		emailAlerts: true,
		pushEnabled: false,
		quietHoursEnabled: false,
		quietHoursStart: '23:00',
		quietHoursEnd: '07:00'
	});
	let notifSaved = $state(false);
	let notifSaving = $state(false);
	let pushError = $state<string | null>(null);

	$effect(() => {
		notifPrefs = { ...data.notificationPreferences };
	});

	function switchLanguage(locale: 'en' | 'ro') {
		if (locale === currentLocale) return;
		setLocale(locale);
	}

	function selectTheme(mode: ThemeMode) {
		theme.setMode(mode);
	}

	async function patchNotifPrefs(patch: Partial<NotificationPreferences>) {
		if (notifSaving) return;
		const previous = { ...notifPrefs };
		notifPrefs = { ...notifPrefs, ...patch };
		notifSaving = true;
		notifSaved = false;
		pushError = null;
		try {
			const res = await fetch('/api/notifications/preferences', {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(patch)
			});
			if (res.ok) {
				const payload = await res.json();
				if (payload.preferences) {
					notifPrefs = payload.preferences;
				}
				notifSaved = true;
			} else {
				notifPrefs = previous;
			}
		} catch {
			notifPrefs = previous;
		} finally {
			notifSaving = false;
		}
	}

	function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
		const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
		const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
		const rawData = atob(base64);
		const buffer = new ArrayBuffer(rawData.length);
		const outputArray = new Uint8Array(buffer);
		for (let i = 0; i < rawData.length; ++i) {
			outputArray[i] = rawData.charCodeAt(i);
		}
		return outputArray;
	}

	async function togglePushNotifications() {
		if (notifSaving) return;
		pushError = null;

		if (typeof window === 'undefined' || !('Notification' in window)) {
			pushError = m.settings_notif_push_unsupported();
			return;
		}

		if (notifPrefs.pushEnabled) {
			notifSaving = true;
			try {
				let endpoint: string | undefined;
				if ('serviceWorker' in navigator) {
					const reg = await navigator.serviceWorker.getRegistration('/sw.js');
					const sub = await reg?.pushManager.getSubscription();
					if (sub) {
						endpoint = sub.endpoint;
						await sub.unsubscribe().catch(() => {});
					}
				}
				const res = await fetch('/api/notifications/push', {
					method: 'DELETE',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ endpoint })
				});
				if (res.ok) {
					const payload = await res.json();
					if (payload.preferences) notifPrefs = payload.preferences;
					else notifPrefs = { ...notifPrefs, pushEnabled: false };
					notifSaved = true;
				}
			} finally {
				notifSaving = false;
			}
			return;
		}

		const permission =
			Notification.permission === 'default'
				? await Notification.requestPermission()
				: Notification.permission;

		if (permission !== 'granted') {
			pushError = m.settings_notif_push_denied();
			return;
		}

		notifSaving = true;
		try {
			const vapidRes = await fetch('/api/notifications/push');
			const vapidData = vapidRes.ok
				? ((await vapidRes.json()) as { configured: boolean; publicKey: string | null })
				: { configured: false, publicKey: null };

			if (vapidData.configured && vapidData.publicKey && 'serviceWorker' in navigator && 'PushManager' in window) {
				const reg = await navigator.serviceWorker.register('/sw.js');
				await navigator.serviceWorker.ready;
				const sub =
					(await reg.pushManager.getSubscription()) ??
					(await reg.pushManager.subscribe({
						userVisibleOnly: true,
						applicationServerKey: urlBase64ToUint8Array(vapidData.publicKey)
					}));
				const jsonSub = sub.toJSON();
				const res = await fetch('/api/notifications/push', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify(jsonSub)
				});
				if (res.ok) {
					const payload = await res.json();
					if (payload.preferences) notifPrefs = payload.preferences;
					notifSaved = true;
					return;
				}
			}

			// Fallback: Browser Notification API enabled without VAPID server keys
			notifSaving = false;
			await patchNotifPrefs({ pushEnabled: true });
		} catch {
			pushError = m.settings_notif_push_unsupported();
		} finally {
			notifSaving = false;
		}
	}
</script>

<div class="max-w-2xl mx-auto space-y-6">
	<div>
		<h1 class="text-2xl font-bold text-slate-900 dark:text-neutral-50">{m.settings_title()}</h1>
		<p class="text-sm text-slate-600 dark:text-neutral-400 mt-1">{m.settings_subtitle()}</p>
	</div>

	<!-- Settings navigation tabs -->
	<div class="flex items-center gap-1 bg-slate-100 dark:bg-neutral-900 p-1 rounded-lg text-xs font-semibold text-slate-600 dark:text-neutral-300 w-fit">
		<a
			href="/settings"
			class="px-3.5 py-1.5 rounded-md bg-white dark:bg-neutral-950 text-slate-900 dark:text-neutral-50 shadow-sm"
		>
			{m.settings_tab_personal()}
		</a>
		<a
			href="/settings/security"
			class="px-3.5 py-1.5 rounded-md hover:text-slate-900 dark:hover:text-white transition-colors"
		>
			{m.settings_tab_security()}
		</a>
	</div>

	<!-- Personal Information -->
	<section class="bg-white dark:bg-neutral-950 rounded-xl border border-slate-200 dark:border-neutral-800 p-6 shadow-sm space-y-5">
		<div>
			<h2 class="text-sm font-bold text-slate-900 dark:text-neutral-100">{m.settings_personal_title()}</h2>
			<p class="text-xs text-slate-500 dark:text-neutral-400 mt-0.5">{m.settings_personal_subtitle()}</p>
		</div>

		{#if form?.error}
			<div class="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs font-medium text-rose-700 dark:text-rose-300">
				{form.error}
			</div>
		{:else if form?.saved}
			<div class="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs font-medium text-emerald-800 dark:text-emerald-300">
				{m.settings_saved_msg()}
			</div>
		{/if}

		<form
			method="POST"
			action="?/saveProfile"
			use:enhance={() => {
				saving = true;
				return async ({ update }) => {
					await update({ reset: false });
					saving = false;
				};
			}}
			class="space-y-4"
		>
			<div>
				<label for="name" class="block text-xs font-semibold text-slate-700 dark:text-neutral-300 mb-1.5">
					{m.auth_name_label()}
				</label>
				<input
					id="name"
					name="name"
					type="text"
					required
					minlength="2"
					maxlength="80"
					value={form?.values?.name ?? data.profile.name}
					class="w-full rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-black px-3 py-2 text-sm text-slate-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
				/>
			</div>

			<div>
				<label for="faculty" class="block text-xs font-semibold text-slate-700 dark:text-neutral-300 mb-1.5">
					{m.auth_faculty_label()} <span class="font-normal text-slate-400">{m.auth_optional()}</span>
				</label>
				<input
					id="faculty"
					name="faculty"
					type="text"
					maxlength="120"
					value={form?.values?.faculty ?? data.profile.faculty}
					placeholder={m.auth_faculty_placeholder()}
					class="w-full rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-black px-3 py-2 text-sm text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
				/>
			</div>

			<div class="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
				<div>
					<span class="block text-xs font-semibold text-slate-700 dark:text-neutral-300 mb-1.5">
						{m.auth_email_label()}
					</span>
					<div class="rounded-lg border border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-black px-3 py-2 text-xs text-slate-600 dark:text-neutral-400 truncate">
						{data.profile.email}
					</div>
				</div>

				<div>
					<span class="block text-xs font-semibold text-slate-700 dark:text-neutral-300 mb-1.5">
						{m.settings_university_readonly()}
					</span>
					<div class="rounded-lg border border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-black px-3 py-2 text-xs text-slate-600 dark:text-neutral-400 truncate">
						{data.profile.universityName}
					</div>
				</div>
			</div>

			<div class="pt-2">
				<button
					type="submit"
					disabled={saving}
					class="px-4 py-2 rounded-lg text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 shadow-sm transition-colors disabled:opacity-50"
				>
					{saving ? m.settings_save_busy() : m.settings_save_btn()}
				</button>
			</div>
		</form>
	</section>

	<!-- Appearance / Dark Theme -->
	<section class="bg-white dark:bg-neutral-950 rounded-xl border border-slate-200 dark:border-neutral-800 p-6 shadow-sm space-y-5">
		<div class="flex items-center justify-between gap-4">
			<div>
				<h2 class="text-sm font-bold text-slate-900 dark:text-neutral-100">{m.settings_theme_title()}</h2>
				<p class="text-xs text-slate-500 dark:text-neutral-400 mt-0.5">{m.settings_theme_subtitle()}</p>
			</div>

			<div class="flex items-center gap-2.5 shrink-0">
				<span class="text-xs font-medium text-slate-700 dark:text-neutral-300">{m.settings_theme_dark_toggle()}</span>
				<button
					type="button"
					role="switch"
					aria-checked={theme.resolved === 'dark'}
					aria-label={m.settings_theme_dark_toggle()}
					onclick={() => theme.toggle()}
					class="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors {theme.resolved === 'dark'
						? 'bg-blue-600'
						: 'bg-slate-200 dark:bg-neutral-800'}"
				>
					<span
						class="inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform {theme.resolved === 'dark'
							? 'translate-x-6'
							: 'translate-x-1'}"
					></span>
				</button>
			</div>
		</div>

		<div class="flex items-center gap-2">
			<button
				type="button"
				onclick={() => selectTheme('light')}
				class="px-4 py-2 rounded-lg text-xs font-semibold border transition-colors {theme.mode === 'light'
					? 'bg-blue-600 text-white border-blue-600 shadow-sm'
					: 'bg-white dark:bg-black text-slate-700 dark:text-neutral-300 border-slate-200 dark:border-neutral-700 hover:bg-slate-50 dark:hover:bg-neutral-900'}"
			>
				{m.settings_theme_light()}
			</button>
			<button
				type="button"
				onclick={() => selectTheme('dark')}
				class="px-4 py-2 rounded-lg text-xs font-semibold border transition-colors {theme.mode === 'dark'
					? 'bg-blue-600 text-white border-blue-600 shadow-sm'
					: 'bg-white dark:bg-black text-slate-700 dark:text-neutral-300 border-slate-200 dark:border-neutral-700 hover:bg-slate-50 dark:hover:bg-neutral-900'}"
			>
				{m.settings_theme_dark()}
			</button>
			<button
				type="button"
				onclick={() => selectTheme('system')}
				class="px-4 py-2 rounded-lg text-xs font-semibold border transition-colors {theme.mode === 'system'
					? 'bg-blue-600 text-white border-blue-600 shadow-sm'
					: 'bg-white dark:bg-black text-slate-700 dark:text-neutral-300 border-slate-200 dark:border-neutral-700 hover:bg-slate-50 dark:hover:bg-neutral-900'}"
			>
				{m.settings_theme_system()}
			</button>
		</div>
	</section>

	<!-- Language Preference -->
	<section class="bg-white dark:bg-neutral-950 rounded-xl border border-slate-200 dark:border-neutral-800 p-6 shadow-sm space-y-4">
		<div>
			<h2 class="text-sm font-bold text-slate-900 dark:text-neutral-100">{m.settings_language_title()}</h2>
			<p class="text-xs text-slate-500 dark:text-neutral-400 mt-0.5">{m.settings_language_subtitle()}</p>
		</div>

		<div class="flex items-center gap-2">
			<button
				type="button"
				onclick={() => switchLanguage('en')}
				class="px-4 py-2 rounded-lg text-xs font-semibold border transition-colors {currentLocale === 'en'
					? 'bg-blue-600 text-white border-blue-600 shadow-sm'
					: 'bg-white dark:bg-black text-slate-700 dark:text-neutral-300 border-slate-200 dark:border-neutral-700 hover:bg-slate-50 dark:hover:bg-neutral-900'}"
			>
				{m.settings_language_en()}
			</button>
			<button
				type="button"
				onclick={() => switchLanguage('ro')}
				class="px-4 py-2 rounded-lg text-xs font-semibold border transition-colors {currentLocale === 'ro'
					? 'bg-blue-600 text-white border-blue-600 shadow-sm'
					: 'bg-white dark:bg-black text-slate-700 dark:text-neutral-300 border-slate-200 dark:border-neutral-700 hover:bg-slate-50 dark:hover:bg-neutral-900'}"
			>
				{m.settings_language_ro()}
			</button>
		</div>
	</section>

	<!-- Notification Preferences -->
	<section class="bg-white dark:bg-neutral-950 rounded-xl border border-slate-200 dark:border-neutral-800 p-6 shadow-sm space-y-5">
		<div>
			<h2 class="text-sm font-bold text-slate-900 dark:text-neutral-100">{m.settings_notif_title()}</h2>
			<p class="text-xs text-slate-500 dark:text-neutral-400 mt-0.5">{m.settings_notif_subtitle()}</p>
		</div>

		{#if pushError}
			<div class="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs font-medium text-rose-700 dark:text-rose-300">
				{pushError}
			</div>
		{/if}

		{#if notifSaved}
			<div class="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs font-medium text-emerald-800 dark:text-emerald-300">
				{m.settings_notif_saved()}
			</div>
		{/if}

		<div class="divide-y divide-slate-100 dark:divide-neutral-800">
			{#each [
				{
					key: 'bookingRequests' as const,
					label: m.settings_notif_booking_requests(),
					desc: m.settings_notif_booking_requests_desc()
				},
				{
					key: 'bookingUpdates' as const,
					label: m.settings_notif_booking_updates(),
					desc: m.settings_notif_booking_updates_desc()
				},
				{
					key: 'chatMessages' as const,
					label: m.settings_notif_chat_messages(),
					desc: m.settings_notif_chat_messages_desc()
				},
				{
					key: 'rideReminders' as const,
					label: m.settings_notif_ride_reminders(),
					desc: m.settings_notif_ride_reminders_desc()
				},
				{
					key: 'emailAlerts' as const,
					label: m.settings_notif_email_alerts(),
					desc: m.settings_notif_email_alerts_desc()
				}
			] as pref (pref.key)}
				<div class="py-3 first:pt-0 flex items-center justify-between gap-4">
					<div>
						<p class="text-xs font-semibold text-slate-800 dark:text-neutral-200">{pref.label}</p>
						<p class="text-[11px] text-slate-500 dark:text-neutral-400 mt-0.5">{pref.desc}</p>
					</div>
					<button
						type="button"
						role="switch"
						aria-checked={notifPrefs[pref.key]}
						aria-label={pref.label}
						disabled={notifSaving}
						onclick={() => patchNotifPrefs({ [pref.key]: !notifPrefs[pref.key] })}
						class="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 {notifPrefs[pref.key]
							? 'bg-blue-600'
							: 'bg-slate-200 dark:bg-neutral-800'}"
					>
						<span
							class="inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform {notifPrefs[pref.key]
								? 'translate-x-6'
								: 'translate-x-1'}"
						></span>
					</button>
				</div>
			{/each}

			<!-- Browser & Web Push switch -->
			<div class="py-3 flex items-center justify-between gap-4">
				<div>
					<p class="text-xs font-semibold text-slate-800 dark:text-neutral-200">{m.settings_notif_push()}</p>
					<p class="text-[11px] text-slate-500 dark:text-neutral-400 mt-0.5">{m.settings_notif_push_desc()}</p>
				</div>
				<button
					type="button"
					role="switch"
					aria-checked={notifPrefs.pushEnabled}
					aria-label={m.settings_notif_push()}
					disabled={notifSaving}
					onclick={togglePushNotifications}
					class="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 {notifPrefs.pushEnabled
						? 'bg-blue-600'
						: 'bg-slate-200 dark:bg-neutral-800'}"
				>
					<span
						class="inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform {notifPrefs.pushEnabled
							? 'translate-x-6'
							: 'translate-x-1'}"
					></span>
				</button>
			</div>

			<!-- Quiet Hours -->
			<div class="pt-3 space-y-3">
				<div class="flex items-center justify-between gap-4">
					<div>
						<p class="text-xs font-semibold text-slate-800 dark:text-neutral-200">{m.settings_notif_quiet_hours()}</p>
						<p class="text-[11px] text-slate-500 dark:text-neutral-400 mt-0.5">{m.settings_notif_quiet_hours_desc()}</p>
					</div>
					<button
						type="button"
						role="switch"
						aria-checked={notifPrefs.quietHoursEnabled}
						aria-label={m.settings_notif_quiet_hours()}
						disabled={notifSaving}
						onclick={() => patchNotifPrefs({ quietHoursEnabled: !notifPrefs.quietHoursEnabled })}
						class="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 {notifPrefs.quietHoursEnabled
							? 'bg-blue-600'
							: 'bg-slate-200 dark:bg-neutral-800'}"
					>
						<span
							class="inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform {notifPrefs.quietHoursEnabled
								? 'translate-x-6'
								: 'translate-x-1'}"
						></span>
					</button>
				</div>

				{#if notifPrefs.quietHoursEnabled}
					<div class="flex flex-wrap items-center gap-3 pt-1">
						<label class="flex items-center gap-2 text-xs text-slate-600 dark:text-neutral-400">
							<span>{m.settings_notif_quiet_start()}</span>
							<input
								type="time"
								value={notifPrefs.quietHoursStart}
								onchange={(e) => patchNotifPrefs({ quietHoursStart: e.currentTarget.value })}
								class="rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-black px-2.5 py-1.5 text-xs text-slate-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
							/>
						</label>
						<label class="flex items-center gap-2 text-xs text-slate-600 dark:text-neutral-400">
							<span>{m.settings_notif_quiet_end()}</span>
							<input
								type="time"
								value={notifPrefs.quietHoursEnd}
								onchange={(e) => patchNotifPrefs({ quietHoursEnd: e.currentTarget.value })}
								class="rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-black px-2.5 py-1.5 text-xs text-slate-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
							/>
						</label>
					</div>
				{/if}
			</div>
		</div>
	</section>
</div>
