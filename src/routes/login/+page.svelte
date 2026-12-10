<script lang="ts">
	import { enhance } from '$app/forms';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let submitting = $state(false);
</script>

<div class="max-w-md mx-auto py-8">
	<div class="bg-white rounded-xl border border-slate-200 shadow-sm p-6 sm:p-8">
		<div class="mb-6">
			<h1 class="text-xl font-bold text-slate-900">Autentificare</h1>
			<p class="text-xs text-slate-500 mt-1">
				Conectează-te cu adresa de e-mail instituțională și parola contului tău.
			</p>
		</div>

		{#if form?.error}
			<div class="mb-5 p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-xs font-medium text-rose-700">
				{form.error}
			</div>
		{/if}

		<form
			method="POST"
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
					autocomplete="email"
					value={form?.values?.email ?? ''}
					placeholder="nume.prenume@s.unibuc.ro"
					class="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
				/>
			</div>

			<div>
				<label for="password" class="block text-xs font-semibold text-slate-700 mb-1.5">
					Parolă
				</label>
				<input
					id="password"
					name="password"
					type="password"
					required
					autocomplete="current-password"
					placeholder="Introdu parola"
					class="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
				/>
			</div>

			<button
				type="submit"
				disabled={submitting}
				class="w-full mt-2 px-4 py-2.5 rounded-lg text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 shadow-sm transition-colors disabled:opacity-50"
			>
				{submitting ? 'Se verifică...' : 'Autentificare'}
			</button>
		</form>

		<p class="mt-6 text-center text-xs text-slate-500">
			Nu ai încă un cont?
			<a href="/register" class="font-semibold text-blue-600 hover:text-blue-700">
				Creează cont
			</a>
		</p>
	</div>
</div>
