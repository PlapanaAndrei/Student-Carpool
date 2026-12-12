<script lang="ts">
	import { enhance } from '$app/forms';
	import { startAuthentication } from '@simplewebauthn/browser';
	import { localizeApiError } from '$lib/i18n/domainErrors';
	import * as m from '$lib/paraglide/messages';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let mode = $state<'password' | 'magic'>('password');
	let emailInput = $state('');
	let showPassword = $state(false);
	let submitting = $state(false);
	let passkeyBusy = $state(false);
	let passkeyError = $state<string | null>(null);

	$effect(() => {
		if (form?.values?.email && !emailInput) {
			emailInput = form.values.email;
		}
	});

	async function loginWithPasskey() {
		passkeyBusy = true;
		passkeyError = null;

		try {
			const optsRes = await fetch('/api/auth/passkey/login/options', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ email: emailInput.trim() || undefined })
			});
			const optsData = await optsRes.json().catch(() => ({}));
			if (!optsRes.ok) {
				passkeyError = localizeApiError(optsData.error, m.auth_err_passkey_opts(), {
					retryAfterSeconds: optsData.retryAfterSeconds
				});
				return;
			}

			const assertion = await startAuthentication({ optionsJSON: optsData.options });

			const verifyRes = await fetch('/api/auth/passkey/login/verify', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ challengeId: optsData.challengeId, response: assertion })
			});
			const verifyData = await verifyRes.json().catch(() => ({}));
			if (!verifyRes.ok) {
				passkeyError = localizeApiError(verifyData.error, m.auth_err_passkey_failed(), {
					retryAfterSeconds: verifyData.retryAfterSeconds
				});
				return;
			}

			window.location.href = data.redirectTo || '/';
		} catch (err) {
			const msg =
				(err as Error)?.name === 'NotAllowedError'
					? m.auth_passkey_cancelled()
					: m.auth_err_passkey_failed();
			passkeyError = msg;
		} finally {
			passkeyBusy = false;
		}
	}
</script>

<svelte:head>
	<title>{m.auth_login_title()} — StudentCarpool</title>
</svelte:head>

<div class="max-w-md mx-auto py-2 sm:py-8">
	<div class="bg-white dark:bg-neutral-950 rounded-xl border border-slate-200 dark:border-neutral-800 shadow-sm p-5 sm:p-8">
		<div class="mb-5">
			<h1 class="text-xl font-bold text-slate-900 dark:text-neutral-50">{m.auth_login_title()}</h1>
			<p class="text-xs text-slate-500 dark:text-neutral-400 mt-1">{m.auth_login_subtitle()}</p>
		</div>

		{#if data.resetSuccess}
			<div role="status" class="mb-4 p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs font-medium text-emerald-800 dark:text-emerald-300">
				{m.auth_reset_success()}
			</div>
		{/if}

		{#if data.bannerError || form?.error || passkeyError}
			<div role="alert" class="mb-4 p-3.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs font-medium text-rose-700 dark:text-rose-300 break-words">
				{passkeyError || form?.error || data.bannerError}
			</div>
		{/if}

		{#if form?.magicSent}
			<div role="status" class="mb-4 p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-300 leading-relaxed break-words">
				{form.message}
			</div>
		{/if}

		<!-- Mode switch -->
		<div
			role="tablist"
			aria-label={m.auth_login_title()}
			class="grid grid-cols-2 gap-1 bg-slate-100 dark:bg-neutral-900 p-1 rounded-lg text-xs font-semibold text-slate-600 dark:text-neutral-400 mb-5"
		>
			<button
				type="button"
				role="tab"
				aria-selected={mode === 'password'}
				onclick={() => (mode = 'password')}
				class="py-1.5 rounded-md transition-all {mode === 'password' ? 'bg-white dark:bg-neutral-950 text-slate-900 dark:text-neutral-100 shadow-sm' : 'hover:text-slate-900 dark:hover:text-neutral-200'}"
			>
				{m.auth_tab_password()}
			</button>
			<button
				type="button"
				role="tab"
				aria-selected={mode === 'magic'}
				onclick={() => (mode = 'magic')}
				class="py-1.5 rounded-md transition-all {mode === 'magic' ? 'bg-white dark:bg-neutral-950 text-slate-900 dark:text-neutral-100 shadow-sm' : 'hover:text-slate-900 dark:hover:text-neutral-200'}"
			>
				{m.auth_tab_magic()}
			</button>
		</div>

		{#if mode === 'password'}
			<form
				method="POST"
				action="?/password"
				use:enhance={() => {
					submitting = true;
					return async ({ update }) => {
						await update();
						submitting = false;
					};
				}}
				class="space-y-4"
			>
				<input type="hidden" name="redirectTo" value={data.redirectTo} />

				<div>
					<label for="email" class="block text-xs font-semibold text-slate-700 dark:text-neutral-300 mb-1.5">
						{m.auth_email_label()}
					</label>
					<input
						id="email"
						name="email"
						type="email"
						required
						autocomplete="username webauthn"
						bind:value={emailInput}
						placeholder={m.auth_email_placeholder()}
						class="w-full rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-black px-3 py-2 text-base sm:text-sm text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
					/>
				</div>

				<div>
					<div class="flex items-center justify-between mb-1">
						<label for="password" class="block text-xs font-semibold text-slate-700 dark:text-neutral-300">
							{m.auth_password_label()}
						</label>
						<button
							type="button"
							aria-pressed={showPassword}
							onclick={() => (showPassword = !showPassword)}
							class="text-xs font-medium px-1.5 py-0.5 rounded text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300"
						>
							{showPassword ? m.auth_hide() : m.auth_show()}
						</button>
					</div>
					<input
						id="password"
						name="password"
						type={showPassword ? 'text' : 'password'}
						required
						autocomplete="current-password"
						placeholder={m.auth_password_placeholder()}
						class="w-full rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-black px-3 py-2 text-base sm:text-sm text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
					/>
					<div class="mt-1.5 text-right">
						<a href="/forgot-password" class="inline-block py-0.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300">
							{m.auth_forgot_link()}
						</a>
					</div>
				</div>

				<button
					type="submit"
					disabled={submitting}
					class="w-full px-4 py-2.5 rounded-lg text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 shadow-sm transition-colors disabled:opacity-50"
				>
					{submitting ? m.auth_login_busy() : m.auth_login_btn()}
				</button>
			</form>
		{:else}
			<form
				method="POST"
				action="?/magicLink"
				use:enhance={() => {
					submitting = true;
					return async ({ update }) => {
						await update();
						submitting = false;
					};
				}}
				class="space-y-4"
			>
				<div>
					<label for="magic-email" class="block text-xs font-semibold text-slate-700 dark:text-neutral-300 mb-1.5">
						{m.auth_email_label()}
					</label>
					<input
						id="magic-email"
						name="email"
						type="email"
						required
						autocomplete="email"
						bind:value={emailInput}
						placeholder={m.auth_email_placeholder()}
						class="w-full rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-black px-3 py-2 text-base sm:text-sm text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
					/>
					<p class="mt-1.5 text-[11px] text-slate-500 dark:text-neutral-400">{m.auth_magic_hint()}</p>
				</div>

				<button
					type="submit"
					disabled={submitting}
					class="w-full px-4 py-2.5 rounded-lg text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 shadow-sm transition-colors disabled:opacity-50"
				>
					{submitting ? m.auth_magic_busy() : m.auth_magic_btn()}
				</button>
			</form>
		{/if}

		<!-- Passkey passwordless login -->
		<div class="relative my-5">
			<div class="absolute inset-0 flex items-center">
				<div class="w-full border-t border-slate-200 dark:border-neutral-800"></div>
			</div>
			<div class="relative flex justify-center text-[11px]">
				<span class="bg-white dark:bg-neutral-950 px-2 text-slate-500 dark:text-neutral-400">{m.auth_or_passwordless()}</span>
			</div>
		</div>

		<button
			type="button"
			disabled={passkeyBusy}
			onclick={loginWithPasskey}
			class="w-full px-4 py-2.5 rounded-lg text-xs font-semibold text-slate-800 dark:text-neutral-200 bg-slate-50 dark:bg-neutral-900 hover:bg-slate-100 dark:hover:bg-neutral-800 border border-slate-200 dark:border-neutral-700 transition-colors disabled:opacity-50"
		>
			{passkeyBusy ? m.auth_passkey_busy() : m.auth_passkey_btn()}
		</button>

		<p class="mt-6 text-center text-xs text-slate-500 dark:text-neutral-400">
			{m.auth_no_account()}
			<a href="/register" class="font-semibold text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300">
				{m.auth_create_account()}
			</a>
		</p>
	</div>
</div>
