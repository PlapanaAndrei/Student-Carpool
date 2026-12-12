<script lang="ts">
	import { enhance } from '$app/forms';
	import { evaluatePasswordStrength } from '$lib/domain/auth';
	import { localizePasswordStrength } from '$lib/i18n/authErrors';
	import { resolveUniversityByEmail } from '$lib/domain/university';
	import * as m from '$lib/paraglide/messages';
	import type { ActionData } from './$types';

	let { form }: { form: ActionData } = $props();

	let emailInput = $state('');
	let passwordInput = $state('');
	let confirmPasswordInput = $state('');
	let showPassword = $state(false);
	let submitting = $state(false);

	$effect(() => {
		if (form?.values?.email && !emailInput) {
			emailInput = form.values.email;
		}
	});

	let detectedUniversity = $derived(resolveUniversityByEmail(emailInput));
	let strength = $derived(evaluatePasswordStrength(passwordInput));
	let passwordMismatch = $derived(
		confirmPasswordInput.length > 0 && confirmPasswordInput !== passwordInput
	);
</script>

<svelte:head>
	<title>{m.auth_register_title()} — StudentCarpool</title>
</svelte:head>

<div class="max-w-md mx-auto py-2 sm:py-6">
	<div class="bg-white dark:bg-neutral-950 rounded-xl border border-slate-200 dark:border-neutral-800 shadow-sm p-5 sm:p-8">
		<div class="mb-6">
			<h1 class="text-xl font-bold text-slate-900 dark:text-neutral-50">{m.auth_register_title()}</h1>
			<p class="text-xs text-slate-500 dark:text-neutral-400 mt-1">{m.auth_register_subtitle()}</p>
		</div>

		{#if form?.error}
			<div role="alert" class="mb-5 p-3.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs font-medium text-rose-700 dark:text-rose-300 break-words">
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
				<label for="name" class="block text-xs font-semibold text-slate-700 dark:text-neutral-300 mb-1.5">
					{m.auth_name_label()}
				</label>
				<input
					id="name"
					name="name"
					type="text"
					required
					autocomplete="name"
					value={form?.values?.name ?? ''}
					placeholder={m.auth_name_placeholder()}
					class="w-full rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-black px-3 py-2 text-base sm:text-sm text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
				/>
			</div>

			<div>
				<label for="email" class="block text-xs font-semibold text-slate-700 dark:text-neutral-300 mb-1.5">
					{m.auth_email_label()}
				</label>
				<input
					id="email"
					name="email"
					type="email"
					required
					autocomplete="email"
					bind:value={emailInput}
					placeholder={m.auth_email_placeholder()}
					class="w-full rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-black px-3 py-2 text-base sm:text-sm text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
				/>
				{#if detectedUniversity}
					<p role="status" class="mt-1.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
						{m.auth_uni_detected({ name: detectedUniversity.name, city: detectedUniversity.city })}
					</p>
				{:else}
					<p class="mt-1.5 text-[11px] text-slate-500 dark:text-neutral-400">{m.auth_uni_hint()}</p>
				{/if}
			</div>

			<div>
				<label for="faculty" class="block text-xs font-semibold text-slate-700 dark:text-neutral-300 mb-1.5">
					{m.auth_faculty_label()} <span class="font-normal text-slate-500 dark:text-neutral-400">{m.auth_optional()}</span>
				</label>
				<input
					id="faculty"
					name="faculty"
					type="text"
					value={form?.values?.faculty ?? ''}
					placeholder={m.auth_faculty_placeholder()}
					class="w-full rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-black px-3 py-2 text-base sm:text-sm text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
				/>
			</div>

			<div>
				<div class="flex items-center justify-between mb-1.5">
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
					minlength="8"
					autocomplete="new-password"
					bind:value={passwordInput}
					placeholder={m.auth_password_new_placeholder()}
					class="w-full rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-black px-3 py-2 text-base sm:text-sm text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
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
										: 'bg-slate-200 dark:bg-neutral-900'}"
								></div>
							{/each}
						</div>
						<p class="text-[11px] text-slate-500 dark:text-neutral-400">
							{m.auth_password_strength()} <span class="font-semibold">{localizePasswordStrength(strength.score)}</span>
						</p>
					</div>
				{/if}
			</div>

			<div>
				<label for="confirmPassword" class="block text-xs font-semibold text-slate-700 dark:text-neutral-300 mb-1.5">
					{m.auth_confirm_password_label()}
				</label>
				<input
					id="confirmPassword"
					name="confirmPassword"
					type={showPassword ? 'text' : 'password'}
					required
					minlength="8"
					autocomplete="new-password"
					bind:value={confirmPasswordInput}
					aria-invalid={passwordMismatch}
					placeholder={m.auth_confirm_password_placeholder()}
					class="w-full rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-black px-3 py-2 text-base sm:text-sm text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
				/>
				{#if passwordMismatch}
					<p role="alert" class="mt-1.5 text-[11px] font-medium text-rose-600 dark:text-rose-400">
						{m.auth_err_password_mismatch()}
					</p>
				{/if}
			</div>

			<button
				type="submit"
				disabled={submitting}
				class="w-full mt-2 px-4 py-2.5 rounded-lg text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 shadow-sm transition-colors disabled:opacity-50"
			>
				{submitting ? m.auth_register_busy() : m.auth_register_btn()}
			</button>
		</form>

		<p class="mt-6 text-center text-xs text-slate-500 dark:text-neutral-400">
			{m.auth_have_account()}
			<a href="/login" class="font-semibold text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300">
				{m.nav_login()}
			</a>
		</p>
	</div>
</div>
