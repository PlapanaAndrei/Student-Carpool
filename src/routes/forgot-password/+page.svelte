<script lang="ts">
	import { enhance } from '$app/forms';
	import * as m from '$lib/paraglide/messages';
	import type { ActionData } from './$types';

	let { form }: { form: ActionData } = $props();
	let submitting = $state(false);
</script>

<svelte:head>
	<title>{m.auth_forgot_title()} — StudentCarpool</title>
</svelte:head>

<div class="max-w-md mx-auto py-2 sm:py-8">
	<div class="bg-white dark:bg-neutral-950 rounded-xl border border-slate-200 dark:border-neutral-800 shadow-sm p-5 sm:p-8">
		<div class="mb-6">
			<h1 class="text-xl font-bold text-slate-900 dark:text-neutral-50">{m.auth_forgot_title()}</h1>
			<p class="text-xs text-slate-500 dark:text-neutral-400 mt-1">{m.auth_forgot_subtitle()}</p>
		</div>

		{#if form?.error}
			<div
				role="alert"
				class="mb-5 p-3.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs font-medium text-rose-700 dark:text-rose-300 break-words"
			>
				{form.error}
			</div>
		{/if}

		{#if form?.submitted}
			<div
				role="status"
				class="p-4 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-300 leading-relaxed break-words"
			>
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
					<label for="email" class="block text-xs font-semibold text-slate-700 dark:text-neutral-300 mb-1.5">
						{m.auth_email_label()}
					</label>
					<input
						id="email"
						name="email"
						type="email"
						required
						autocomplete="email"
						placeholder={m.auth_email_placeholder()}
						class="w-full rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-black px-3 py-2 text-base sm:text-sm text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
					/>
				</div>

				<button
					type="submit"
					disabled={submitting}
					class="w-full px-4 py-2.5 rounded-lg text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 shadow-sm transition-colors disabled:opacity-50"
				>
					{submitting ? m.auth_magic_busy() : m.auth_forgot_btn()}
				</button>
			</form>
		{/if}

		<p class="mt-6 text-center text-xs text-slate-500 dark:text-neutral-400">
			<a href="/login" class="font-semibold text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300">
				{m.auth_back_to_login()}
			</a>
		</p>
	</div>
</div>
