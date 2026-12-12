<script lang="ts">
	import type { Snippet } from 'svelte';
	import X from '@lucide/svelte/icons/x';
	import * as m from '$lib/paraglide/messages';

	type ModalSize = 'sm' | 'md' | 'lg';

	let {
		open = $bindable(false),
		title,
		subtitle,
		size = 'md',
		dismissible = true,
		onclose,
		children,
		footer
	}: {
		open: boolean;
		title: string;
		subtitle?: string;
		size?: ModalSize;
		dismissible?: boolean;
		onclose?: () => void;
		children: Snippet;
		footer?: Snippet;
	} = $props();

	const uid = $props.id();
	const titleId = `modal-title-${uid}`;
	let dialogEl = $state<HTMLDialogElement | null>(null);
	let pressedOutside = false;
	let previouslyFocused: HTMLElement | null = null;
	let supportsDisplayTransition: boolean | undefined;

	function canTransitionDisplay(): boolean {
		if (supportsDisplayTransition !== undefined) return supportsDisplayTransition;
		if (
			typeof window === 'undefined' ||
			!window.CSS?.supports?.('transition-behavior', 'allow-discrete') ||
			!document.body
		) {
			return false;
		}
		const probe = document.createElement('div');
		probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
		document.body.appendChild(probe);
		getComputedStyle(probe).display;
		probe.style.display = 'none';
		supportsDisplayTransition = getComputedStyle(probe).display === 'block';
		probe.remove();
		return supportsDisplayTransition;
	}

	function supportsTopLayerExit(): boolean {
		return (
			typeof window !== 'undefined' &&
			Boolean(window.CSS?.supports?.('overlay', 'auto')) &&
			canTransitionDisplay()
		);
	}

	async function closeWithAnimation(el: HTMLDialogElement) {
		if (!el.open) return;
		if (!supportsTopLayerExit()) {
			el.setAttribute('data-closing', '');
			const animations = el.getAnimations({ subtree: true });
			if (animations.length > 0) {
				await Promise.race([
					Promise.allSettled(animations.map((a) => a.finished)),
					new Promise((r) => setTimeout(r, 400))
				]);
			}
			if (!el.hasAttribute('data-closing')) return;
			el.removeAttribute('data-closing');
		}
		el.close();
	}

	const sizeClasses: Record<ModalSize, string> = {
		sm: 'max-w-md',
		md: 'max-w-lg',
		lg: 'max-w-2xl'
	};

	$effect(() => {
		const el = dialogEl;
		if (!el) return;

		if (open && !el.open) {
			previouslyFocused =
				typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
					? document.activeElement
					: null;
			el.removeAttribute('data-closing');
			el.showModal();
		} else if (!open && el.open) {
			void closeWithAnimation(el);
		}
	});

	function isOutside(e: PointerEvent, el: HTMLDialogElement): boolean {
		const r = el.getBoundingClientRect();
		return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
	}

	function handlePointerDown(e: PointerEvent) {
		if (!dismissible || !dialogEl || 'closedBy' in HTMLDialogElement.prototype) return;
		pressedOutside = isOutside(e, dialogEl);
	}

	function handlePointerUp(e: PointerEvent) {
		if (!dismissible || !dialogEl || 'closedBy' in HTMLDialogElement.prototype) return;
		if (pressedOutside && isOutside(e, dialogEl)) {
			void closeWithAnimation(dialogEl);
		}
		pressedOutside = false;
	}

	function handleCancel(e: Event) {
		if (!dismissible) {
			e.preventDefault();
			return;
		}
		if (!dialogEl || supportsTopLayerExit()) return;
		e.preventDefault();
		void closeWithAnimation(dialogEl);
	}

	function handleNativeClose() {
		if (dialogEl) {
			dialogEl.removeAttribute('data-closing');
			dialogEl.returnValue = '';
		}
		if (open) {
			open = false;
		}
		const target = previouslyFocused;
		previouslyFocused = null;
		onclose?.();
		if (target && target.isConnected) {
			requestAnimationFrame(() => target.focus());
		}
	}

	function closeModal() {
		if (dialogEl) void closeWithAnimation(dialogEl);
	}
</script>

<dialog
	bind:this={dialogEl}
	aria-labelledby={titleId}
	{...({ closedby: dismissible ? 'any' : 'none' } as Record<string, string>)}
	oncancel={handleCancel}
	onclose={handleNativeClose}
	onpointerdown={handlePointerDown}
	onpointerup={handlePointerUp}
	class="m-auto w-[calc(100%-1rem)] sm:w-[calc(100%-2rem)] {sizeClasses[size]} max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-2rem)] rounded-2xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-slate-900 dark:text-neutral-100 p-0 shadow-2xl ring-1 ring-black/5 dark:ring-white/10 overflow-y-auto overflow-x-hidden"
>
	<div class="sticky top-0 z-10 flex items-start justify-between gap-3 sm:gap-4 border-b border-slate-100 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-4 sm:px-6 py-3.5 sm:py-4">
		<div class="min-w-0">
			<h2 id={titleId} class="text-base font-bold text-slate-900 dark:text-neutral-50 break-words">
				{title}
			</h2>
			{#if subtitle}
				<p class="text-xs text-slate-500 dark:text-neutral-400 mt-0.5 break-words">{subtitle}</p>
			{/if}
		</div>
		{#if dismissible}
			<button
				type="button"
				onclick={closeModal}
				aria-label={m.common_close()}
				class="shrink-0 inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 dark:text-neutral-400 hover:bg-slate-100 dark:hover:bg-neutral-800 hover:text-slate-800 dark:hover:text-neutral-100 transition-colors"
			>
				<X class="h-4 w-4" aria-hidden="true" />
			</button>
		{/if}
	</div>

	<div class="px-4 sm:px-6 py-4 sm:py-5">
		{@render children()}
	</div>

	{#if footer}
		<div class="border-t border-slate-100 dark:border-neutral-800 px-4 sm:px-6 py-3.5 sm:py-4 flex flex-wrap items-center justify-end gap-2">
			{@render footer()}
		</div>
	{/if}
</dialog>
