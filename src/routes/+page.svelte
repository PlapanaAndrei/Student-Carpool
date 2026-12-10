<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import RideChat from '$lib/components/RideChat.svelte';
	import * as m from '$lib/paraglide/messages';
	import { getLocale } from '$lib/paraglide/runtime';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	let activeTab = $state<'all' | 'my-bookings' | 'my-rides'>('all');
	let openChatRideId = $state<string | null>(null);
	let selectedUniversity = $state<string>('all');
	let searchQuery = $state('');
	let feedback = $state<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);
	let isProcessing = $state(false);

	let activeUniversities = $derived(
		data.universities.filter((u) => data.rides.some((r) => r.driverUniversityId === u.id))
	);

	let hasDriverRides = $derived(
		Boolean(data.currentUser && data.rides.some((r) => r.driverId === data.currentUser?.id))
	);

	// Reset ephemeral UI state when account changes or logs out
	$effect(() => {
		const uid = data.currentUser?.id ?? null;
		openChatRideId = null;
		feedback = null;
		if (!uid) {
			activeTab = 'all';
		} else if (activeTab === 'my-rides' && !hasDriverRides) {
			activeTab = 'all';
		}
	});

	let displayedRides = $derived(
		data.rides.filter((ride) => {
			if (activeTab === 'my-rides') {
				return Boolean(data.currentUser && ride.driverId === data.currentUser.id);
			}

			if (activeTab === 'my-bookings') {
				const userId = data.currentUser?.id;
				if (!userId) return false;
				return ride.bookings.some(
					(b) => b.passengerId === userId && b.status !== 'cancelled'
				);
			}

			if (selectedUniversity !== 'all' && ride.driverUniversityId !== selectedUniversity) {
				return false;
			}

			if (searchQuery.trim()) {
				const query = searchQuery.toLowerCase();
				const destMatch = ride.destination.toLowerCase().includes(query);
				const originMatch = ride.origin.toLowerCase().includes(query);
				const uniMatch = ride.driverUniversity.toLowerCase().includes(query);
				if (!destMatch && !originMatch && !uniMatch) return false;
			}

			return true;
		})
	);

	function formatDate(isoString: string) {
		const date = new Date(isoString);
		const loc = getLocale() === 'ro' ? 'ro-RO' : 'en-US';
		return date.toLocaleDateString(loc, {
			weekday: 'long',
			day: 'numeric',
			month: 'long',
			hour: '2-digit',
			minute: '2-digit'
		});
	}

	async function handleBook(rideId: string) {
		isProcessing = true;
		feedback = null;

		try {
			const res = await fetch(`/api/rides/${rideId}/book`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' }
			});

			const body = await res.json().catch(() => ({}));

			if (res.ok) {
				feedback = { type: 'success', message: m.rides_msg_booked() };
				await invalidateAll();
			} else {
				const errorMsg =
					res.status === 401
						? m.rides_err_auth()
						: body.error === 'ALREADY_BOOKED'
							? m.rides_err_already_booked()
							: body.error === 'RIDE_FULL'
								? m.rides_err_full()
								: body.error === 'DRIVER_CANNOT_BOOK'
									? m.rides_err_driver_self()
									: body.message || m.rides_err_book_generic();
				feedback = { type: 'error', message: errorMsg };
			}
		} catch (err: any) {
			feedback = { type: 'error', message: m.rides_err_network({ message: err.message }) };
		} finally {
			isProcessing = false;
		}
	}

	async function handleCancel(rideId: string) {
		if (!confirm(m.rides_cancel_confirm())) return;

		isProcessing = true;
		feedback = null;

		try {
			const res = await fetch(`/api/rides/${rideId}/cancel`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' }
			});

			const body = await res.json().catch(() => ({}));

			if (res.ok) {
				if (openChatRideId === rideId) {
					openChatRideId = null;
				}
				feedback = { type: 'info', message: m.rides_msg_cancelled() };
				await invalidateAll();
			} else {
				feedback = {
					type: 'error',
					message: body.message || m.rides_err_cancel_generic()
				};
			}
		} catch (err: any) {
			feedback = { type: 'error', message: m.rides_err_network({ message: err.message }) };
		} finally {
			isProcessing = false;
		}
	}

	async function handleDriverDecision(bookingId: string, decision: 'accept' | 'reject') {
		isProcessing = true;
		feedback = null;

		try {
			const res = await fetch(`/api/bookings/${bookingId}/decision`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ decision })
			});

			const body = await res.json().catch(() => ({}));

			if (res.ok) {
				feedback = {
					type: 'success',
					message:
						decision === 'accept'
							? m.rides_msg_decision_accepted()
							: m.rides_msg_decision_rejected()
				};
				await invalidateAll();
			} else {
				feedback = {
					type: 'error',
					message: body.message || m.rides_err_decision_generic()
				};
			}
		} catch (err: any) {
			feedback = { type: 'error', message: m.rides_err_network({ message: err.message }) };
		} finally {
			isProcessing = false;
		}
	}
</script>

<div class="space-y-6">
	<!-- Page Header -->
	<div class="bg-white dark:bg-neutral-950 p-6 rounded-xl border border-slate-200 dark:border-neutral-800 shadow-sm">
		<div class="max-w-3xl">
			<h1 class="text-2xl font-bold text-slate-900 dark:text-neutral-50">{m.rides_title()}</h1>
			<p class="text-sm text-slate-600 dark:text-neutral-400 mt-1.5 leading-relaxed">{m.rides_subtitle()}</p>
		</div>

		<!-- University Hub Selector & Search Bar -->
		<div class="mt-6 pt-6 border-t border-slate-100 dark:border-neutral-800 space-y-4">
			{#if activeTab === 'all'}
				<div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
					<div class="flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0 text-xs font-medium text-slate-600 dark:text-neutral-300">
						<span class="text-slate-400 font-normal shrink-0">{m.rides_university_label()}</span>
						<button
							onclick={() => (selectedUniversity = 'all')}
							class="px-2.5 py-1 rounded-md transition-colors shrink-0 {selectedUniversity === 'all' ? 'bg-blue-600 text-white font-semibold' : 'bg-slate-100 dark:bg-neutral-900 hover:bg-slate-200 dark:hover:bg-neutral-800 text-slate-700 dark:text-neutral-200'}"
						>
							{m.rides_all_universities({ count: data.rides.length })}
						</button>
						{#each activeUniversities as uni (uni.id)}
							<button
								onclick={() => (selectedUniversity = uni.id)}
								class="px-2.5 py-1 rounded-md transition-colors shrink-0 {selectedUniversity === uni.id ? 'bg-blue-600 text-white font-semibold' : 'bg-slate-100 dark:bg-neutral-900 hover:bg-slate-200 dark:hover:bg-neutral-800 text-slate-700 dark:text-neutral-200'}"
							>
								{uni.shortName} ({uni.city})
							</button>
						{/each}
					</div>

					<div class="relative w-full sm:w-64">
						<input
							type="text"
							bind:value={searchQuery}
							placeholder={m.rides_search_placeholder()}
							class="w-full pl-3 pr-8 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-black text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
						/>
						{#if searchQuery}
							<button
								onclick={() => (searchQuery = '')}
								class="absolute right-2.5 top-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-neutral-200 text-xs"
							>
								✕
							</button>
						{/if}
					</div>
				</div>
			{/if}

			<!-- Navigation Tabs -->
			<div class="flex items-center gap-1 bg-slate-100 dark:bg-neutral-900 p-1 rounded-lg text-xs font-semibold text-slate-600 dark:text-neutral-300 w-fit">
				<button
					onclick={() => (activeTab = 'all')}
					class="px-3 py-1.5 rounded-md transition-all {activeTab === 'all' ? 'bg-white dark:bg-neutral-950 text-slate-900 dark:text-neutral-50 shadow-sm' : 'hover:text-slate-900 dark:hover:text-white'}"
				>
					{m.rides_tab_available()}
				</button>
				{#if data.currentUser}
					<button
						onclick={() => (activeTab = 'my-bookings')}
						class="px-3 py-1.5 rounded-md transition-all {activeTab === 'my-bookings' ? 'bg-white dark:bg-neutral-950 text-slate-900 dark:text-neutral-50 shadow-sm' : 'hover:text-slate-900 dark:hover:text-white'}"
					>
						{m.rides_tab_my_bookings()}
					</button>
					{#if hasDriverRides}
						<button
							onclick={() => (activeTab = 'my-rides')}
							class="px-3 py-1.5 rounded-md transition-all {activeTab === 'my-rides' ? 'bg-white dark:bg-neutral-950 text-blue-700 dark:text-blue-400 shadow-sm' : 'hover:text-slate-900 dark:hover:text-white'}"
						>
							{m.rides_tab_my_rides()}
						</button>
					{/if}
				{/if}
			</div>
		</div>
	</div>

	<!-- System feedback message -->
	{#if feedback}
		<div
			class="p-4 rounded-lg text-sm font-medium border {feedback.type === 'success' ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800' : feedback.type === 'error' ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300 border-rose-200 dark:border-rose-800' : 'bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-300 border-blue-200 dark:border-blue-800'}"
		>
			{feedback.message}
		</div>
	{/if}

	<!-- Ride Listings -->
	<div class="space-y-4">
		{#if displayedRides.length === 0}
			<div class="bg-white dark:bg-neutral-950 rounded-xl border border-slate-200 dark:border-neutral-800 p-12 text-center text-slate-500 dark:text-neutral-400 text-sm">
				{m.rides_empty()}
			</div>
		{:else}
			{#each displayedRides as ride (ride.id)}
				{@const isDriverOfRide = Boolean(data.currentUser && data.currentUser.id === ride.driverId)}
				{@const userBooking = data.currentUser
					? ride.bookings.find(
							(b) => b.passengerId === data.currentUser?.id && b.status !== 'cancelled'
						)
					: undefined}
				{@const pendingRequests = ride.bookings.filter((b) => b.status === 'pending')}

				<div class="bg-white dark:bg-neutral-950 rounded-xl border border-slate-200 dark:border-neutral-800 shadow-sm overflow-hidden hover:border-slate-300 dark:hover:border-neutral-700 transition-colors">
					<div class="p-5 sm:p-6">
						<div class="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
							<div class="space-y-1">
								<div class="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-500 dark:text-neutral-400">
									<span class="px-2 py-0.5 rounded bg-slate-100 dark:bg-neutral-900 text-slate-700 dark:text-neutral-200 font-medium border border-slate-200 dark:border-neutral-700">
										{ride.driverUniversity}
									</span>
									{#if isDriverOfRide}
										<span class="px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-semibold border border-blue-200 dark:border-blue-800">
											{m.rides_your_ride()}
										</span>
									{/if}
									<span>•</span>
									<span>{formatDate(ride.departureAt)}</span>
								</div>

								<h2 class="text-lg font-bold text-slate-900 dark:text-neutral-50 flex items-center gap-2 pt-1">
									<span>{ride.origin}</span>
									<span class="text-slate-400 font-normal">→</span>
									<span>{ride.destination}</span>
								</h2>

								<p class="text-xs text-slate-500 dark:text-neutral-400 flex items-center gap-1.5 pt-0.5">
									<span class="font-medium text-slate-700 dark:text-neutral-300">{m.rides_meeting_point()}</span>
									<span>{ride.meetingPoint}</span>
								</p>
							</div>

							<div class="sm:text-right shrink-0">
								<div class="text-xl font-extrabold text-slate-900 dark:text-neutral-50">
									{ride.pricePerSeat} <span class="text-xs font-semibold text-slate-500 dark:text-neutral-400">RON</span>
								</div>
								<div class="text-xs mt-0.5">
									{#if ride.availableSeats > 0}
										<span class="font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded border border-emerald-200 dark:border-emerald-800">
											{ride.availableSeats === 1
												? m.rides_seat_one()
												: m.rides_seat_many({ count: ride.availableSeats })}
										</span>
									{:else}
										<span class="font-medium text-slate-500 dark:text-neutral-400 bg-slate-100 dark:bg-neutral-900 px-2 py-0.5 rounded border border-slate-200 dark:border-neutral-700">
											{m.rides_full()}
										</span>
									{/if}
								</div>
							</div>
						</div>

						<!-- Driver details -->
						<div class="mt-5 pt-4 border-t border-slate-100 dark:border-neutral-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-600 dark:text-neutral-400">
							<div class="flex items-center gap-3">
								<div class="w-8 h-8 rounded-full bg-slate-100 dark:bg-neutral-900 text-slate-700 dark:text-neutral-200 font-bold flex items-center justify-center text-xs border border-slate-200 dark:border-neutral-700">
									{ride.driverName.split(' ').map((n) => n[0]).join('')}
								</div>
								<div>
									<div class="flex items-center gap-2">
										<span class="font-semibold text-slate-800 dark:text-neutral-100">{ride.driverName}</span>
										<span class="text-amber-600 dark:text-amber-400 font-medium">★ {ride.driverRating}</span>
									</div>
									<p class="text-slate-500 dark:text-neutral-400 text-[11px]">{ride.driverFaculty}</p>
								</div>
							</div>

							<div class="text-slate-500 dark:text-neutral-400 text-[11px] sm:text-right">
								<p><span class="text-slate-700 dark:text-neutral-300 font-medium">{m.rides_vehicle()}</span> {ride.carModel} ({ride.carColor})</p>
								<p>{m.rides_capacity({ count: ride.totalSeats })}</p>
							</div>
						</div>

						{#if isDriverOfRide}
							<div class="mt-5 pt-4 border-t border-slate-100 dark:border-neutral-800 space-y-3">
								<div class="flex flex-wrap items-center justify-between gap-3">
									<h3 class="text-xs font-bold text-slate-800 dark:text-neutral-100">
										{m.rides_requests_title({ count: pendingRequests.length })}
									</h3>
									<button
										onclick={() =>
											(openChatRideId = openChatRideId === ride.id ? null : ride.id)}
										class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/50 hover:bg-blue-100 dark:hover:bg-blue-900/50 border border-blue-200 dark:border-blue-800 transition-colors"
									>
										<span>{openChatRideId === ride.id ? m.rides_chat_hide() : m.rides_chat_open()}</span>
										{#if ride.unreadChatCount > 0}
											<span class="inline-flex items-center justify-center min-w-[1.1rem] h-4 px-1 rounded-full text-[10px] font-bold bg-rose-600 text-white">
												{ride.unreadChatCount}
											</span>
										{/if}
									</button>
								</div>

								{#if pendingRequests.length === 0}
									<p class="text-xs text-slate-400 italic">{m.rides_requests_empty()}</p>
								{:else}
									<div class="space-y-2">
										{#each pendingRequests as req}
											<div class="bg-slate-50 dark:bg-black p-3 rounded-lg border border-slate-200 dark:border-neutral-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
												<div>
													<p class="font-semibold text-slate-800 dark:text-neutral-100">
														{m.rides_passenger_label({ name: req.passengerName })}
													</p>
													<p class="text-slate-500 dark:text-neutral-400 text-[11px]">
														{m.rides_request_details({ point: ride.meetingPoint })}
													</p>
												</div>

												<div class="flex items-center gap-2">
													<button
														onclick={() => handleDriverDecision(req.id || '', 'accept')}
														disabled={isProcessing || !req.id}
														class="px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs shadow-sm transition-colors disabled:opacity-50"
													>
														{m.rides_accept()}
													</button>
													<button
														onclick={() => handleDriverDecision(req.id || '', 'reject')}
														disabled={isProcessing || !req.id}
														class="px-3 py-1.5 rounded-md bg-white dark:bg-neutral-950 hover:bg-slate-100 dark:hover:bg-neutral-900 text-slate-700 dark:text-neutral-200 border border-slate-300 dark:border-neutral-700 font-semibold text-xs transition-colors disabled:opacity-50"
													>
														{m.rides_reject()}
													</button>
												</div>
											</div>
										{/each}
									</div>
								{/if}
							</div>
						{:else}
							<div class="mt-5 pt-4 border-t border-slate-100 dark:border-neutral-800 flex flex-wrap items-center justify-between gap-4">
								<div>
									{#if userBooking}
										<div class="flex items-center gap-2 text-xs">
											<span class="font-medium text-slate-700 dark:text-neutral-300">{m.rides_booking_status()}</span>
											<span class="px-2 py-0.5 rounded font-semibold {userBooking.status === 'accepted' ? 'bg-emerald-100 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300' : userBooking.status === 'pending' ? 'bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300' : 'bg-rose-100 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300'}">
												{userBooking.status === 'accepted'
													? m.rides_status_accepted()
													: userBooking.status === 'pending'
														? m.rides_status_pending()
														: m.rides_status_rejected()}
											</span>
										</div>
									{:else}
										<p class="text-[11px] text-slate-400">{m.rides_instant_hint()}</p>
									{/if}
								</div>

								<div class="flex items-center gap-2">
									{#if userBooking && (userBooking.status === 'pending' || userBooking.status === 'accepted')}
										<button
											onclick={() =>
												(openChatRideId = openChatRideId === ride.id ? null : ride.id)}
											class="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/50 hover:bg-blue-100 dark:hover:bg-blue-900/50 border border-blue-200 dark:border-blue-800 transition-colors"
										>
											<span>{openChatRideId === ride.id ? m.rides_chat_hide() : m.rides_chat_open()}</span>
											{#if ride.unreadChatCount > 0}
												<span class="inline-flex items-center justify-center min-w-[1.1rem] h-4 px-1 rounded-full text-[10px] font-bold bg-rose-600 text-white">
													{ride.unreadChatCount}
												</span>
											{/if}
										</button>
										<button
											onclick={() => handleCancel(ride.id)}
											disabled={isProcessing}
											class="px-3.5 py-1.5 rounded-lg text-xs font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-950/60 border border-rose-200 dark:border-rose-800 transition-colors disabled:opacity-50"
										>
											{m.rides_cancel_btn()}
										</button>
									{:else if !userBooking}
										<button
											onclick={() => handleBook(ride.id)}
											disabled={isProcessing || ride.availableSeats <= 0}
											class="px-4 py-2 rounded-lg text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 shadow-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
										>
											{ride.availableSeats > 0 ? m.rides_book_btn() : m.rides_no_seats()}
										</button>
									{/if}
								</div>
							</div>
						{/if}

						{#if openChatRideId === ride.id && data.currentUser}
							<RideChat
								rideId={ride.id}
								rideTitle={`${ride.origin} → ${ride.destination}`}
								currentUserId={data.currentUser.id}
								currentUserName={data.currentUser.name}
								role={isDriverOfRide ? 'driver' : 'passenger'}
								showFullChatLink={true}
								onClose={() => (openChatRideId = null)}
							/>
						{/if}
					</div>
				</div>
			{/each}
		{/if}
	</div>
</div>
