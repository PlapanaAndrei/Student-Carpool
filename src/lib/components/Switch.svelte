<script lang="ts">
	import type { Snippet } from 'svelte';

	let {
		checked = false,
		disabled = false,
		label,
		title,
		variant = 'default',
		onchange,
		thumb
	}: {
		checked: boolean;
		disabled?: boolean;
		label: string;
		title?: string;
		variant?: 'default' | 'icon';
		onchange: () => void;
		thumb?: Snippet<[boolean]>;
	} = $props();
</script>

{#if variant === 'icon'}
	<button
		type="button"
		role="switch"
		aria-checked={checked}
		aria-label={label}
		{title}
		{disabled}
		onclick={onchange}
		class="relative inline-flex h-8 w-14 shrink-0 items-center rounded-full border border-slate-200 bg-slate-100 p-1 transition-colors hover:border-slate-300 dark:border-neutral-700 dark:bg-neutral-900 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
	>
		<span class="sr-only">{label}</span>
		<span
			class="flex h-6 w-6 items-center justify-center rounded-full bg-white text-slate-700 shadow-sm transition-transform dark:bg-black dark:text-amber-300 {checked
				? 'translate-x-6'
				: 'translate-x-0'}"
		>
			{#if thumb}
				{@render thumb(checked)}
			{/if}
		</span>
	</button>
{:else}
	<button
		type="button"
		role="switch"
		aria-checked={checked}
		aria-label={label}
		{title}
		{disabled}
		onclick={onchange}
		class="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 {checked
			? 'bg-blue-600'
			: 'bg-slate-200 dark:bg-neutral-800'}"
	>
		<span
			class="inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform {checked
				? 'translate-x-6'
				: 'translate-x-1'}"
		></span>
	</button>
{/if}
