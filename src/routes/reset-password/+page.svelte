<script lang="ts">
	import { enhance } from '$app/forms';
	import { evaluatePasswordStrength } from '$lib/domain/auth';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let password = $state('');
	let showPassword = $state(false);
	let submitting = $state(false);

	let strength = $derived(evaluatePasswordStrength(password));
</script>

<div class="max-w-md mx-auto py-8">
	<div class="bg-white rounded-xl border border-slate-200 shadow-sm p-6 sm:p-8">
		{#if !data.valid}
			<div class="text-center space-y-4">
				<h1 class="text-lg font-bold text-slate-900">Link de resetare invalid sau expirat</h1>
				<p class="text-xs text-slate-600">
					Acest link a expirat sau a fost deja utilizat. Solicită un nou link de resetare.
				</p>
				<a
					href="/forgot-password"
					class="inline-block px-4 py-2 rounded-lg text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 transition-colors"
				>
					Solicită un link nou
				</a>
			</div>
		{:else}
			<div class="mb-6">
				<h1 class="text-xl font-bold text-slate-900">Setează o parolă nouă</h1>
				<p class="text-xs text-slate-500 mt-1">
					La salvarea parolei noi, toate sesiunile active vor fi deconectate automat.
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
				<input type="hidden" name="token" value={data.token} />

				<div>
					<div class="flex items-center justify-between mb-1.5">
						<label for="password" class="block text-xs font-semibold text-slate-700">
							Parolă nouă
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
						minlength="8"
						autocomplete="new-password"
						bind:value={password}
						placeholder="Minim 8 caractere, o literă și o cifră"
						class="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
					/>
					{#if password.length > 0}
						<div class="mt-2 space-y-1">
							<div class="grid grid-cols-4 gap-1">
								{#each [1, 2, 3, 4] as level}
									<div
										class="h-1 rounded-full transition-colors {strength.score >= level
											? strength.score <= 1
												? 'bg-rose-500'
												: strength.score === 2
													? 'bg-amber-500'
													: 'bg-emerald-500'
											: 'bg-slate-200'}"
									></div>
								{/each}
							</div>
							<p class="text-[11px] text-slate-500">Putere parolă: <span class="font-semibold">{strength.label}</span></p>
						</div>
					{/if}
				</div>

				<div>
					<label for="confirmPassword" class="block text-xs font-semibold text-slate-700 mb-1.5">
						Confirmă parola nouă
					</label>
					<input
						id="confirmPassword"
						name="confirmPassword"
						type={showPassword ? 'text' : 'password'}
						required
						minlength="8"
						autocomplete="new-password"
						placeholder="Repetă parola nouă"
						class="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
					/>
				</div>

				<button
					type="submit"
					disabled={submitting}
					class="w-full px-4 py-2.5 rounded-lg text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 shadow-sm transition-colors disabled:opacity-50"
				>
					{submitting ? 'Se salvează...' : 'Salvează parola nouă'}
				</button>
			</form>
		{/if}
	</div>
</div>
