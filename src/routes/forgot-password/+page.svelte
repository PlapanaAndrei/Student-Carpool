<script lang="ts">
	import { enhance } from '$app/forms';
	import type { ActionData } from './$types';

	let { form }: { form: ActionData } = $props();
	let submitting = $state(false);
</script>

<div class="max-w-md mx-auto py-8">
	<div class="bg-white rounded-xl border border-slate-200 shadow-sm p-6 sm:p-8">
		<div class="mb-6">
			<h1 class="text-xl font-bold text-slate-900">Resetare parolă</h1>
			<p class="text-xs text-slate-500 mt-1">
				Introdu adresa de e-mail instituțională și îți trimitem un link unic pentru resetarea parolei.
			</p>
		</div>

		{#if form?.error}
			<div class="mb-5 p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-xs font-medium text-rose-700">
				{form.error}
			</div>
		{/if}

		{#if form?.submitted}
			<div class="p-4 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 leading-relaxed">
				{form.message}
			</div>
		{:else}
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
						placeholder="nume.prenume@s.unibuc.ro"
						class="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
					/>
				</div>

				<button
					type="submit"
					disabled={submitting}
					class="w-full px-4 py-2.5 rounded-lg text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 shadow-sm transition-colors disabled:opacity-50"
				>
					{submitting ? 'Se trimite...' : 'Trimite link-ul de resetare'}
				</button>
			</form>
		{/if}

		<p class="mt-6 text-center text-xs text-slate-500">
			<a href="/login" class="font-semibold text-blue-600 hover:text-blue-700">
				Înapoi la autentificare
			</a>
		</p>
	</div>
</div>
