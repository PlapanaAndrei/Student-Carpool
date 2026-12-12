<script lang="ts">
	import { enhance } from '$app/forms';
	import Check from '@lucide/svelte/icons/check';
	import * as m from '$lib/paraglide/messages';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();
	let sending = $state(false);
</script>

<svelte:head>
	<title>{m.verify_pending_title()} — StudentCarpool</title>
</svelte:head>

<div class="max-w-md mx-auto py-2 sm:py-10">
	<div class="bg-white dark:bg-neutral-950 rounded-xl border border-slate-200 dark:border-neutral-800 shadow-sm p-5 sm:p-8 text-center space-y-4">
		{#if data.status === 'verified' || data.status === 'already_verified'}
			<div class="w-11 h-11 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 flex items-center justify-center mx-auto">
				<Check class="h-5 w-5" aria-hidden="true" />
			</div>
			<h1 class="text-lg font-bold text-slate-900 dark:text-neutral-50">{m.verify_confirmed_title()}</h1>
			<p class="text-xs text-slate-600 dark:text-neutral-400 leading-relaxed">{m.verify_confirmed_subtitle()}</p>
			<a
				href="/"
				class="inline-block px-4 py-2 rounded-lg text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 transition-colors"
			>
				{m.verify_go_rides()}
			</a>
		{:else if data.status === 'invalid'}
			<h1 class="text-lg font-bold text-slate-900 dark:text-neutral-50">{m.verify_invalid_title()}</h1>
			<p class="text-xs text-slate-600 dark:text-neutral-400 leading-relaxed">{m.verify_invalid_subtitle()}</p>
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
						{sending ? m.verify_resend_busy() : m.verify_resend_btn()}
					</button>
				</form>
			{:else}
				<a
					href="/login"
					class="inline-block px-4 py-2 rounded-lg text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 transition-colors"
				>
					{m.nav_login()}
				</a>
			{/if}
		{:else}
			<h1 class="text-lg font-bold text-slate-900 dark:text-neutral-50">{m.verify_pending_title()}</h1>
			<p class="text-xs text-slate-600 dark:text-neutral-400 leading-relaxed">{m.verify_pending_subtitle()}</p>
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
						{sending ? m.verify_resend_busy() : m.verify_resend_btn()}
					</button>
				</form>
			{:else}
				<a
					href="/login"
					class="inline-block px-4 py-2 rounded-lg text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 transition-colors"
				>
					{m.nav_login()}
				</a>
			{/if}
		{/if}

		{#if form?.error}
			<p role="alert" class="text-xs text-rose-600 dark:text-rose-400 font-medium break-words">{form.error}</p>
		{:else if form?.message}
			<p role="status" class="text-xs text-emerald-700 dark:text-emerald-400 font-medium break-words">{form.message}</p>
		{/if}
	</div>
</div>
