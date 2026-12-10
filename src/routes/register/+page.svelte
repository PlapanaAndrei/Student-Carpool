<script lang="ts">
	import { enhance } from '$app/forms';
	import { evaluatePasswordStrength } from '$lib/domain/auth';
	import { resolveUniversityByEmail } from '$lib/domain/university';
	import type { ActionData } from './$types';

	let { form }: { form: ActionData } = $props();

	let emailInput = $state('');
	let passwordInput = $state('');
	let showPassword = $state(false);
	let submitting = $state(false);

	$effect(() => {
		if (form?.values?.email && !emailInput) {
			emailInput = form.values.email;
		}
	});

	let detectedUniversity = $derived(resolveUniversityByEmail(emailInput));
	let strength = $derived(evaluatePasswordStrength(passwordInput));
</script>

<div class="max-w-md mx-auto py-6">
	<div class="bg-white rounded-xl border border-slate-200 shadow-sm p-6 sm:p-8">
		<div class="mb-6">
			<h1 class="text-xl font-bold text-slate-900">Creează cont universitar</h1>
			<p class="text-xs text-slate-500 mt-1">
				Înregistrează-te cu adresa de e-mail instituțională pentru a rezerva sau publica curse.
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
			<div>
				<label for="name" class="block text-xs font-semibold text-slate-700 mb-1.5">
					Nume complet
				</label>
				<input
					id="name"
					name="name"
					type="text"
					required
					autocomplete="name"
					value={form?.values?.name ?? ''}
					placeholder="Ex: Andrei Popescu"
					class="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
				/>
			</div>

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
					bind:value={emailInput}
					placeholder="nume.prenume@s.unibuc.ro"
					class="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
				/>
				{#if detectedUniversity}
					<p class="mt-1.5 text-[11px] font-medium text-emerald-700">
						Universitate recunoscută: {detectedUniversity.name} ({detectedUniversity.city})
					</p>
				{:else}
					<p class="mt-1.5 text-[11px] text-slate-400">
						Acceptă domenii universitare din România (@s.unibuc.ro, @stud.ubbcluj.ro, @stud.acs.upb.ro etc.).
					</p>
				{/if}
			</div>

			<div>
				<label for="faculty" class="block text-xs font-semibold text-slate-700 mb-1.5">
					Facultate <span class="font-normal text-slate-400">(opțional)</span>
				</label>
				<input
					id="faculty"
					name="faculty"
					type="text"
					value={form?.values?.faculty ?? ''}
					placeholder="Ex: Facultatea de Matematică și Informatică"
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
					minlength="8"
					autocomplete="new-password"
					bind:value={passwordInput}
					placeholder="Minim 8 caractere, o literă și o cifră"
					class="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
				/>
				{#if passwordInput.length > 0}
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
						<p class="text-[11px] text-slate-500">
							Putere parolă: <span class="font-semibold">{strength.label}</span>
						</p>
					</div>
				{/if}
			</div>

			<div>
				<label for="confirmPassword" class="block text-xs font-semibold text-slate-700 mb-1.5">
					Confirmă parola
				</label>
				<input
					id="confirmPassword"
					name="confirmPassword"
					type={showPassword ? 'text' : 'password'}
					required
					minlength="8"
					autocomplete="new-password"
					placeholder="Repetă parola"
					class="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
				/>
			</div>

			<button
				type="submit"
				disabled={submitting}
				class="w-full mt-2 px-4 py-2.5 rounded-lg text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 shadow-sm transition-colors disabled:opacity-50"
			>
				{submitting ? 'Se creează contul...' : 'Creează cont'}
			</button>
		</form>

		<p class="mt-6 text-center text-xs text-slate-500">
			Ai deja cont?
			<a href="/login" class="font-semibold text-blue-600 hover:text-blue-700">
				Autentifică-te
			</a>
		</p>
	</div>
</div>
