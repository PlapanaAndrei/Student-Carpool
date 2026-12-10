<script lang="ts">
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { startRegistration } from '@simplewebauthn/browser';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	let passkeyLabel = $state('');
	let passkeyBusy = $state(false);
	let sessionBusy = $state(false);
	let feedback = $state<{ type: 'success' | 'error'; message: string } | null>(null);

	function formatDateTime(iso: string): string {
		const d = new Date(iso);
		if (Number.isNaN(d.getTime())) return '—';
		return d.toLocaleString('ro-RO', {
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
				feedback = { type: 'error', message: options.message || 'Nu s-au putut genera opțiunile Passkey.' };
				return;
			}

			const attestation = await startRegistration({ optionsJSON: options });

			const verifyRes = await fetch('/api/auth/passkey/register/verify', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					response: attestation,
					name: passkeyLabel.trim() || 'Dispozitiv curent'
				})
			});
			const verifyData = await verifyRes.json().catch(() => ({}));
			if (!verifyRes.ok) {
				feedback = { type: 'error', message: verifyData.message || 'Înregistrarea Passkey-ului a eșuat.' };
				return;
			}

			passkeyLabel = '';
			feedback = { type: 'success', message: 'Passkey înregistrat cu succes.' };
			await invalidateAll();
		} catch (err) {
			const msg =
				(err as Error)?.name === 'NotAllowedError'
					? 'Înregistrarea Passkey-ului a fost anulată.'
					: (err as Error)?.message || 'Eroare la înregistrarea Passkey-ului.';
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
				feedback = { type: 'success', message: 'Sesiunea a fost revocată.' };
				await invalidateAll();
			} else {
				const body = await res.json().catch(() => ({}));
				feedback = { type: 'error', message: body.message || 'Nu s-a putut revoca sesiunea.' };
			}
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
				feedback = {
					type: 'success',
					message: 'Toate celelalte dispozitive au fost deconectate.'
				};
				await invalidateAll();
			}
		} finally {
			sessionBusy = false;
		}
	}
</script>

<div class="max-w-3xl mx-auto space-y-6">
	<div>
		<h1 class="text-2xl font-bold text-slate-900">Securitate & Sesiuni</h1>
		<p class="text-sm text-slate-600 mt-1">
			Gestionează verificarea adresei universitare, dispozitivele Passkey și sesiunile active.
		</p>
	</div>

	{#if feedback}
		<div
			class="p-3.5 rounded-lg text-xs font-medium border {feedback.type === 'success'
				? 'bg-emerald-50 text-emerald-800 border-emerald-200'
				: 'bg-rose-50 text-rose-700 border-rose-200'}"
		>
			{feedback.message}
		</div>
	{/if}

	<!-- Email Verification Status -->
	<section class="bg-white rounded-xl border border-slate-200 p-6 shadow-sm">
		<div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
			<div>
				<h2 class="text-sm font-bold text-slate-900">Adresă instituțională</h2>
				<p class="text-xs text-slate-500 mt-0.5">{data.user.email}</p>
			</div>

			{#if data.user.emailVerifiedAt}
				<span class="px-2.5 py-1 rounded-md text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 w-fit">
					Verificată
				</span>
			{:else}
				<div class="flex items-center gap-3">
					<span class="px-2.5 py-1 rounded-md text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200">
						Neverificată
					</span>
					<a
						href="/verify-email"
						class="px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 transition-colors"
					>
						Verifică acum
					</a>
				</div>
			{/if}
		</div>
	</section>

	<!-- Passkeys (WebAuthn) -->
	<section class="bg-white rounded-xl border border-slate-200 p-6 shadow-sm space-y-4">
		<div>
			<h2 class="text-sm font-bold text-slate-900">Passkeys (Autentificare fără parolă)</h2>
			<p class="text-xs text-slate-500 mt-0.5">
				Autentifică-te rapid cu amprentă, Face ID, Windows Hello sau cheie hardware FIDO2.
			</p>
		</div>

		<div class="flex flex-col sm:flex-row gap-2">
			<input
				type="text"
				bind:value={passkeyLabel}
				maxlength="60"
				placeholder="Nume dispozitiv (ex: Laptop personal)"
				class="flex-1 rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
			/>
			<button
				type="button"
				disabled={passkeyBusy}
				onclick={registerPasskey}
				class="px-4 py-2 rounded-lg text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 transition-colors disabled:opacity-50 shrink-0"
			>
				{passkeyBusy ? 'Se înregistrează...' : 'Adaugă Passkey'}
			</button>
		</div>

		{#if data.passkeys.length === 0}
			<p class="text-xs text-slate-400 italic">Nu ai încă niciun Passkey configurat.</p>
		{:else}
			<div class="divide-y divide-slate-100 border border-slate-200 rounded-lg">
				{#each data.passkeys as pk (pk.id)}
					<div class="p-3.5 flex items-center justify-between gap-3 text-xs">
						<div>
							<p class="font-semibold text-slate-900">{pk.name}</p>
							<p class="text-[11px] text-slate-500">
								Adăugat: {formatDateTime(pk.createdAt)}
								{#if pk.lastUsedAt}
									• Ultima utilizare: {formatDateTime(pk.lastUsedAt)}
								{/if}
							</p>
						</div>
						<form method="POST" action="?/deletePasskey" use:enhance>
							<input type="hidden" name="passkeyId" value={pk.id} />
							<button
								type="submit"
								class="px-2.5 py-1 rounded-md text-xs font-semibold text-rose-600 hover:bg-rose-50 border border-rose-200 transition-colors"
							>
								Șterge
							</button>
						</form>
					</div>
				{/each}
			</div>
		{/if}
	</section>

	<!-- Active Sessions -->
	<section class="bg-white rounded-xl border border-slate-200 p-6 shadow-sm space-y-4">
		<div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
			<div>
				<h2 class="text-sm font-bold text-slate-900">Sesiuni active ({data.sessions.length})</h2>
				<p class="text-xs text-slate-500 mt-0.5">
					Dispozitivele conectate în acest moment la contul tău.
				</p>
			</div>

			{#if data.sessions.length > 1}
				<button
					type="button"
					disabled={sessionBusy}
					onclick={revokeOtherSessions}
					class="px-3 py-1.5 rounded-lg text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 transition-colors disabled:opacity-50 w-fit"
				>
					Deconectează celelalte dispozitive
				</button>
			{/if}
		</div>

		<div class="divide-y divide-slate-100 border border-slate-200 rounded-lg">
			{#each data.sessions as sess (sess.id)}
				<div class="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
					<div class="min-w-0">
						<div class="flex items-center gap-2">
							<p class="font-semibold text-slate-900 truncate">{sess.userAgent}</p>
							{#if sess.isCurrent}
								<span class="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
									Sesiunea curentă
								</span>
							{/if}
						</div>
						<p class="text-[11px] text-slate-500 mt-0.5">
							IP: {sess.ipAddress} • Activ: {formatDateTime(sess.lastUsedAt)}
						</p>
					</div>

					{#if !sess.isCurrent}
						<button
							type="button"
							disabled={sessionBusy}
							onclick={() => revokeSession(sess.id)}
							class="px-2.5 py-1 rounded-md text-xs font-semibold text-rose-600 hover:bg-rose-50 border border-rose-200 transition-colors disabled:opacity-50 shrink-0 w-fit"
						>
							Revocă
						</button>
					{/if}
				</div>
			{/each}
		</div>
	</section>
</div>
