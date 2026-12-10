<script lang="ts">
	import { enhance } from '$app/forms';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();
	let sending = $state(false);
</script>

<div class="max-w-md mx-auto py-10">
	<div class="bg-white rounded-xl border border-slate-200 shadow-sm p-6 sm:p-8 text-center space-y-4">
		{#if data.status === 'verified' || data.status === 'already_verified'}
			<div class="w-11 h-11 rounded-full bg-emerald-100 text-emerald-700 font-bold flex items-center justify-center mx-auto text-lg">
				✓
			</div>
			<h1 class="text-lg font-bold text-slate-900">E-mail instituțional confirmat</h1>
			<p class="text-xs text-slate-600 leading-relaxed">
				Adresa ta universitară a fost verificată cu succes. Poți folosi toate funcționalitățile platformei.
			</p>
			<a
				href="/"
				class="inline-block px-4 py-2 rounded-lg text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 transition-colors"
			>
				Mergi la curse
			</a>
		{:else if data.status === 'invalid'}
			<h1 class="text-lg font-bold text-slate-900">Link de verificare invalid sau expirat</h1>
			<p class="text-xs text-slate-600 leading-relaxed">
				Link-ul a expirat sau a fost deja folosit. Poți solicita unul nou din contul tău.
			</p>
			{#if data.user}
				<form
					method="POST"
					action="?/resend"
					use:enhance={() => {
						sending = true;
						return async ({ update }) => {
							await update();
							sending = false;
						};
					}}
				>
					<button
						type="submit"
						disabled={sending}
						class="px-4 py-2 rounded-lg text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 transition-colors disabled:opacity-50"
					>
						{sending ? 'Se trimite...' : 'Retrimite link-ul de verificare'}
					</button>
				</form>
			{:else}
				<a
					href="/login"
					class="inline-block px-4 py-2 rounded-lg text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 transition-colors"
				>
					Autentificare
				</a>
			{/if}
		{:else}
			<h1 class="text-lg font-bold text-slate-900">Verifică adresa de e-mail</h1>
			<p class="text-xs text-slate-600 leading-relaxed">
				Ți-am trimis un link de confirmare pe adresa ta instituțională. Verifică Inbox-ul (sau Spam).
			</p>
			{#if data.user}
				<form
					method="POST"
					action="?/resend"
					use:enhance={() => {
						sending = true;
						return async ({ update }) => {
							await update();
							sending = false;
						};
					}}
				>
					<button
						type="submit"
						disabled={sending}
						class="px-4 py-2 rounded-lg text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 transition-colors disabled:opacity-50"
					>
						{sending ? 'Se trimite...' : 'Retrimite e-mailul de verificare'}
					</button>
				</form>
			{/if}
		{/if}

		{#if form?.error}
			<p class="text-xs text-rose-600 font-medium">{form.error}</p>
		{:else if form?.message}
			<p class="text-xs text-emerald-700 font-medium">{form.message}</p>
		{/if}
	</div>
</div>
