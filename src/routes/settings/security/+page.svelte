<script lang="ts">
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { startRegistration } from '@simplewebauthn/browser';
	import Modal from '$lib/components/Modal.svelte';
	import { localizeApiError } from '$lib/i18n/domainErrors';
	import * as m from '$lib/paraglide/messages';
	import { getLocale } from '$lib/paraglide/runtime';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let passkeyLabel = $state('');
	let passkeyBusy = $state(false);
	let deletingPasskey = $state<{ id: string; name: string } | null>(null);
	let showDeletePasskeyModal = $state(false);
	let deletingPasskeyBusy = $state(false);
	let showRevokeOthersModal = $state(false);
	let sessionBusy = $state(false);
	let feedback = $state<{ type: 'success' | 'error'; message: string } | null>(null);

	function formatDateTime(iso: string): string {
		const d = new Date(iso);
		if (Number.isNaN(d.getTime())) return '—';
		const loc = getLocale() === 'ro' ? 'ro-RO' : 'en-US';
		return d.toLocaleString(loc, {
			day: '2-digit',
			month: 'short',
			hour: '2-digit',
			minute: '2-digit'
		});
	}

	async function registerPasskey() {
		passkeyBusy = true;
		feedback = null;

		try {
			const optsRes = await fetch('/api/auth/passkey/register/options', { method: 'POST' });
			const options = await optsRes.json().catch(() => ({}));
			if (!optsRes.ok) {
				feedback = {
					type: 'error',
					message: localizeApiError(options.error, m.security_passkey_opts_err(), {
						retryAfterSeconds: options.retryAfterSeconds
					})
				};
				return;
			}

			const attestation = await startRegistration({ optionsJSON: options });

			const verifyRes = await fetch('/api/auth/passkey/register/verify', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					response: attestation,
					name: passkeyLabel.trim() || m.security_passkey_default_name()
				})
			});
			const verifyData = await verifyRes.json().catch(() => ({}));
			if (!verifyRes.ok) {
				feedback = {
					type: 'error',
					message: localizeApiError(verifyData.error, m.security_passkey_reg_err())
				};
				return;
			}

			passkeyLabel = '';
			feedback = { type: 'success', message: m.security_passkey_reg_ok() };
			await invalidateAll();
		} catch (err) {
			const msg =
				(err as Error)?.name === 'NotAllowedError'
					? m.auth_passkey_cancelled()
					: m.security_passkey_reg_err();
			feedback = { type: 'error', message: msg };
		} finally {
			passkeyBusy = false;
		}
	}

	async function revokeSession(sessionId: string) {
		sessionBusy = true;
		feedback = null;
		try {
			const res = await fetch('/api/auth/sessions', {
				method: 'DELETE',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ sessionId })
			});
			if (res.ok) {
				feedback = { type: 'success', message: m.security_session_revoked() };
				await invalidateAll();
			} else {
				const body = await res.json().catch(() => ({}));
				feedback = {
					type: 'error',
					message: localizeApiError(body.error, m.security_session_revoke_err())
				};
			}
		} catch {
			feedback = { type: 'error', message: m.sec_err_generic() };
		} finally {
			sessionBusy = false;
		}
	}

	async function revokeOtherSessions() {
		sessionBusy = true;
		feedback = null;
		try {
			const res = await fetch('/api/auth/sessions', {
				method: 'DELETE',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ scope: 'others' })
			});
			if (res.ok) {
				showRevokeOthersModal = false;
				feedback = { type: 'success', message: m.security_other_sessions_revoked() };
				await invalidateAll();
			} else {
				const body = await res.json().catch(() => ({}));
				showRevokeOthersModal = false;
				feedback = {
					type: 'error',
					message: localizeApiError(body.error, m.security_session_revoke_err())
				};
			}
		} catch {
			showRevokeOthersModal = false;
			feedback = { type: 'error', message: m.sec_err_generic() };
		} finally {
			sessionBusy = false;
		}
	}
</script>

<svelte:head>
	<title>{m.security_title()} — StudentCarpool</title>
</svelte:head>

<div class="max-w-3xl mx-auto space-y-6">
	<div>
		<h1 class="text-2xl font-bold text-slate-900 dark:text-neutral-50">{m.security_title()}</h1>
		<p class="text-sm text-slate-600 dark:text-neutral-400 mt-1">{m.security_subtitle()}</p>
	</div>

	<!-- Settings navigation tabs -->
	<div class="flex items-center gap-1 bg-slate-100 dark:bg-neutral-900 p-1 rounded-lg text-xs font-semibold text-slate-600 dark:text-neutral-300 w-fit max-w-full overflow-x-auto">
		<a
			href="/settings"
			class="px-3 sm:px-3.5 py-1.5 rounded-md whitespace-nowrap shrink-0 hover:text-slate-900 dark:hover:text-white transition-colors"
		>
			{m.settings_tab_personal()}
		</a>
		<a
			href="/settings/security"
			aria-current="page"
			class="px-3 sm:px-3.5 py-1.5 rounded-md whitespace-nowrap shrink-0 bg-white dark:bg-neutral-950 text-slate-900 dark:text-neutral-50 shadow-sm"
		>
			{m.settings_tab_security()}
		</a>
	</div>

	{#if feedback || form?.error}
		{@const activeType = feedback ? feedback.type : 'error'}
		{@const activeMsg = feedback ? feedback.message : form?.error}
		<div
			role={activeType === 'error' ? 'alert' : 'status'}
			class="p-3.5 rounded-lg text-xs font-medium border break-words {activeType === 'success'
				? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
				: 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'}"
		>
			{activeMsg}
		</div>
	{/if}

	<!-- Email Verification Status -->
	<section class="bg-white dark:bg-neutral-950 rounded-xl border border-slate-200 dark:border-neutral-800 p-4 sm:p-6 shadow-sm">
		<div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
			<div class="min-w-0">
				<h2 class="text-sm font-bold text-slate-900 dark:text-neutral-100">{m.security_email_title()}</h2>
				<p class="text-xs text-slate-500 dark:text-neutral-400 mt-0.5 break-all">{data.user.email}</p>
			</div>

			{#if data.user.emailVerifiedAt}
				<span class="px-2.5 py-1 rounded-md text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 w-fit shrink-0">
					{m.security_verified()}
				</span>
			{:else}
				<div class="flex flex-wrap items-center gap-2.5 shrink-0">
					<span class="px-2.5 py-1 rounded-md text-xs font-semibold bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
						{m.security_unverified()}
					</span>
					<a
						href="/verify-email"
						class="px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 transition-colors"
					>
						{m.security_verify_now()}
					</a>
				</div>
			{/if}
		</div>
	</section>

	<!-- Passkeys -->
	<section class="bg-white dark:bg-neutral-950 rounded-xl border border-slate-200 dark:border-neutral-800 p-4 sm:p-6 shadow-sm space-y-4">
		<div>
			<h2 class="text-sm font-bold text-slate-900 dark:text-neutral-100">{m.security_passkeys_title()}</h2>
			<p class="text-xs text-slate-500 dark:text-neutral-400 mt-0.5">{m.security_passkeys_subtitle()}</p>
		</div>

		<div class="flex flex-col sm:flex-row gap-2">
			<input
				type="text"
				bind:value={passkeyLabel}
				maxlength="60"
				aria-label={m.security_passkey_placeholder()}
				placeholder={m.security_passkey_placeholder()}
				class="min-w-0 flex-1 rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-black px-3 py-2 text-base sm:text-xs text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
			/>
			<button
				type="button"
				disabled={passkeyBusy}
				onclick={registerPasskey}
				class="px-4 py-2 rounded-lg text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 transition-colors disabled:opacity-50 shrink-0"
			>
				{passkeyBusy ? m.security_passkey_adding() : m.security_passkey_add()}
			</button>
		</div>

		{#if data.passkeys.length === 0}
			<p class="text-xs text-slate-500 dark:text-neutral-400 italic">{m.security_passkey_empty()}</p>
		{:else}
			<div class="divide-y divide-slate-100 dark:divide-neutral-800 border border-slate-200 dark:border-neutral-800 rounded-lg">
				{#each data.passkeys as pk (pk.id)}
					<div class="p-3.5 flex items-center justify-between gap-3 text-xs">
						<div class="min-w-0 flex-1">
							<p class="font-semibold text-slate-900 dark:text-neutral-100 break-words">{pk.name}</p>
							<p class="text-[11px] text-slate-500 dark:text-neutral-400 break-words">
								{m.security_passkey_added({ date: formatDateTime(pk.createdAt) })}
								{#if pk.lastUsedAt}
									• {m.security_passkey_last_used({ date: formatDateTime(pk.lastUsedAt) })}
								{/if}
							</p>
						</div>
						<button
							type="button"
							onclick={() => {
								deletingPasskey = { id: pk.id, name: pk.name };
								showDeletePasskeyModal = true;
							}}
							class="shrink-0 px-2.5 py-1 rounded-md text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 border border-rose-200 dark:border-rose-800 transition-colors"
						>
							{m.security_delete()}
						</button>
					</div>
				{/each}
			</div>
		{/if}
	</section>

	<!-- Active Sessions -->
	<section class="bg-white dark:bg-neutral-950 rounded-xl border border-slate-200 dark:border-neutral-800 p-4 sm:p-6 shadow-sm space-y-4">
		<div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
			<div class="min-w-0">
				<h2 class="text-sm font-bold text-slate-900 dark:text-neutral-100">
					{m.security_sessions_title({ count: data.sessions.length })}
				</h2>
				<p class="text-xs text-slate-500 dark:text-neutral-400 mt-0.5">{m.security_sessions_subtitle()}</p>
			</div>

			{#if data.sessions.length > 1}
				<button
					type="button"
					disabled={sessionBusy}
					onclick={() => (showRevokeOthersModal = true)}
					class="px-3 py-1.5 rounded-lg text-xs font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-950/60 border border-rose-200 dark:border-rose-800 transition-colors disabled:opacity-50 w-fit shrink-0"
				>
					{m.security_revoke_others()}
				</button>
			{/if}
		</div>

		<div class="divide-y divide-slate-100 dark:divide-neutral-800 border border-slate-200 dark:border-neutral-800 rounded-lg">
			{#each data.sessions as sess (sess.id)}
				<div class="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
					<div class="min-w-0 flex-1">
						<div class="flex flex-wrap items-center gap-1.5">
							<p title={sess.userAgent} class="font-semibold text-slate-900 dark:text-neutral-100 truncate max-w-full">{sess.userAgent}</p>
							{#if sess.isCurrent}
								<span class="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 shrink-0">
									{m.security_current_session()}
								</span>
							{/if}
						</div>
						<p class="text-[11px] text-slate-500 dark:text-neutral-400 mt-0.5 break-all">
							{m.security_session_meta({ ip: sess.ipAddress, date: formatDateTime(sess.lastUsedAt) })}
						</p>
					</div>

					{#if !sess.isCurrent}
						<button
							type="button"
							disabled={sessionBusy}
							onclick={() => revokeSession(sess.id)}
							class="px-2.5 py-1 rounded-md text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 border border-rose-200 dark:border-rose-800 transition-colors disabled:opacity-50 shrink-0 w-fit"
						>
							{m.security_revoke()}
						</button>
					{/if}
				</div>
			{/each}
		</div>
	</section>

	<Modal
		bind:open={showDeletePasskeyModal}
		title={m.sec_passkey_delete_title()}
		size="sm"
		onclose={() => (deletingPasskey = null)}
	>
		{#if deletingPasskey}
			<div class="space-y-4">
				<p class="text-sm text-slate-600 dark:text-neutral-300 leading-relaxed break-words">
					{m.sec_passkey_delete_confirm({ name: deletingPasskey.name })}
				</p>
				<form
					method="POST"
					action="?/deletePasskey"
					use:enhance={() => {
						deletingPasskeyBusy = true;
						feedback = null;
						return async ({ update }) => {
							await update();
							deletingPasskeyBusy = false;
							showDeletePasskeyModal = false;
							deletingPasskey = null;
						};
					}}
					class="flex items-center justify-end gap-2 pt-2"
				>
					<input type="hidden" name="passkeyId" value={deletingPasskey.id} />
					<button
						type="button"
						disabled={deletingPasskeyBusy}
						onclick={() => (showDeletePasskeyModal = false)}
						class="px-4 py-2 rounded-lg text-xs font-semibold border border-slate-200 dark:border-neutral-700 text-slate-700 dark:text-neutral-300 hover:bg-slate-50 dark:hover:bg-neutral-800 transition-colors disabled:opacity-50"
					>
						{m.common_cancel()}
					</button>
					<button
						type="submit"
						disabled={deletingPasskeyBusy}
						class="px-4 py-2 rounded-lg text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 shadow-sm transition-colors disabled:opacity-50"
					>
						{m.security_delete()}
					</button>
				</form>
			</div>
		{/if}
	</Modal>

	<Modal bind:open={showRevokeOthersModal} title={m.sec_sessions_revoke_others_title()} size="sm">
		<div class="space-y-4">
			<p class="text-sm text-slate-600 dark:text-neutral-300 leading-relaxed">
				{m.sec_sessions_revoke_others_confirm()}
			</p>
			<div class="flex items-center justify-end gap-2 pt-2">
				<button
					type="button"
					disabled={sessionBusy}
					onclick={() => (showRevokeOthersModal = false)}
					class="px-4 py-2 rounded-lg text-xs font-semibold border border-slate-200 dark:border-neutral-700 text-slate-700 dark:text-neutral-300 hover:bg-slate-50 dark:hover:bg-neutral-800 transition-colors disabled:opacity-50"
				>
					{m.common_cancel()}
				</button>
				<button
					type="button"
					disabled={sessionBusy}
					onclick={revokeOtherSessions}
					class="px-4 py-2 rounded-lg text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 shadow-sm transition-colors disabled:opacity-50"
				>
					{m.security_revoke_others()}
				</button>
			</div>
		</div>
	</Modal>
</div>
