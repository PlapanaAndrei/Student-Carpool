<script lang="ts">
	import { enhance } from '$app/forms';
	import { startAuthentication } from '@simplewebauthn/browser';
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
				passkeyError = optsData.message || 'Nu s-au putut iniția opțiunile Passkey.';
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
				passkeyError = verifyData.message || 'Autentificarea cu Passkey a eșuat.';
				return;
			}

			window.location.href = data.redirectTo || '/';
		} catch (err) {
			const msg = (err as Error)?.name === 'NotAllowedError'
				? 'Operațiunea Passkey a fost anulată.'
				: (err as Error)?.message || 'Autentificarea cu Passkey a eșuat.';
			passkeyError = msg;
		} finally {
			passkeyBusy = false;
		}
	}
</script>

<div class="max-w-md mx-auto py-8">
	<div class="bg-white rounded-xl border border-slate-200 shadow-sm p-6 sm:p-8">
		<div class="mb-5">
			<h1 class="text-xl font-bold text-slate-900">Autentificare</h1>
			<p class="text-xs text-slate-500 mt-1">
				Conectează-te cu parolă, link magic pe e-mailul universitar sau Passkey.
			</p>
		</div>

		{#if data.resetSuccess}
			<div class="mb-4 p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-800">
				Parola a fost resetată cu succes. Te poți autentifica acum cu parola nouă.
			</div>
		{/if}

		{#if data.bannerError || form?.error || passkeyError}
			<div class="mb-4 p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-xs font-medium text-rose-700">
				{passkeyError || form?.error || data.bannerError}
			</div>
		{/if}

		{#if form?.magicSent}
			<div class="mb-4 p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 leading-relaxed">
				{form.message}
			</div>
		{/if}

		<!-- Mode switch -->
		<div class="grid grid-cols-2 gap-1 bg-slate-100 p-1 rounded-lg text-xs font-semibold text-slate-600 mb-5">
			<button
				type="button"
				onclick={() => (mode = 'password')}
				class="py-1.5 rounded-md transition-all {mode === 'password' ? 'bg-white text-slate-900 shadow-sm' : 'hover:text-slate-900'}"
			>
				Cu parolă
			</button>
			<button
				type="button"
				onclick={() => (mode = 'magic')}
				class="py-1.5 rounded-md transition-all {mode === 'magic' ? 'bg-white text-slate-900 shadow-sm' : 'hover:text-slate-900'}"
			>
				Link Magic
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
					<label for="email" class="block text-xs font-semibold text-slate-700 mb-1.5">
						E-mail instituțional
					</label>
					<input
						id="email"
						name="email"
						type="email"
						required
						autocomplete="username webauthn"
						bind:value={emailInput}
						placeholder="nume.prenume@s.unibuc.ro"
						class="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
					/>
				</div>

				<div>
					<div class="flex items-center justify-between mb-1.5">
						<label for="password" class="block text-xs font-semibold text-slate-700">
							Parolă
						</label>
						<button
							type="button"
							onclick={() => (showPassword = !showPassword)}
							class="text-[11px] font-medium text-blue-600 hover:text-blue-700"
						>
							{showPassword ? 'Ascunde' : 'Arată'}
						</button>
					</div>
					<input
						id="password"
						name="password"
						type={showPassword ? 'text' : 'password'}
						required
						autocomplete="current-password"
						placeholder="Introdu parola"
						class="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
					/>
					<div class="mt-1.5 text-right">
						<a href="/forgot-password" class="text-[11px] font-medium text-blue-600 hover:text-blue-700">
							Ai uitat parola?
						</a>
					</div>
				</div>

				<button
					type="submit"
					disabled={submitting}
					class="w-full px-4 py-2.5 rounded-lg text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 shadow-sm transition-colors disabled:opacity-50"
				>
					{submitting ? 'Se verifică...' : 'Autentificare'}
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
					<label for="magic-email" class="block text-xs font-semibold text-slate-700 mb-1.5">
						E-mail instituțional
					</label>
					<input
						id="magic-email"
						name="email"
						type="email"
						required
						autocomplete="email"
						bind:value={emailInput}
						placeholder="nume.prenume@s.unibuc.ro"
						class="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
					/>
					<p class="mt-1.5 text-[11px] text-slate-400">
						Îți trimitem un link valabil 15 minute pe adresa ta universitară.
					</p>
				</div>

				<button
					type="submit"
					disabled={submitting}
					class="w-full px-4 py-2.5 rounded-lg text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 shadow-sm transition-colors disabled:opacity-50"
				>
					{submitting ? 'Se trimite...' : 'Trimite Link Magic'}
				</button>
			</form>
		{/if}

		<!-- Passkey passwordless login -->
		<div class="relative my-5">
			<div class="absolute inset-0 flex items-center">
				<div class="w-full border-t border-slate-200"></div>
			</div>
			<div class="relative flex justify-center text-[11px]">
				<span class="bg-white px-2 text-slate-400">sau fără parolă</span>
			</div>
		</div>

		<button
			type="button"
			disabled={passkeyBusy}
			onclick={loginWithPasskey}
			class="w-full px-4 py-2.5 rounded-lg text-xs font-semibold text-slate-800 bg-slate-50 hover:bg-slate-100 border border-slate-200 transition-colors disabled:opacity-50"
		>
			{passkeyBusy ? 'Se verifică Passkey...' : 'Autentificare cu Passkey (Biometric / Cheie)'}
		</button>

		<p class="mt-6 text-center text-xs text-slate-500">
			Nu ai încă un cont?
			<a href="/register" class="font-semibold text-blue-600 hover:text-blue-700">
				Creează cont
			</a>
		</p>
	</div>
</div>
