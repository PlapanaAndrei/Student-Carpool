<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { fade } from 'svelte/transition';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import Calculator from '@lucide/svelte/icons/calculator';
	import Calendar from '@lucide/svelte/icons/calendar';
	import Car from '@lucide/svelte/icons/car';
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';
	import Loader2 from '@lucide/svelte/icons/loader-2';
	import MapPin from '@lucide/svelte/icons/map-pin';
	import MessageCircle from '@lucide/svelte/icons/message-circle';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Plus from '@lucide/svelte/icons/plus';
	import Search from '@lucide/svelte/icons/search';
	import Star from '@lucide/svelte/icons/star';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import X from '@lucide/svelte/icons/x';
	import Modal from '$lib/components/Modal.svelte';
	import RideMap from '$lib/components/RideMap.svelte';
	import RideSearchPanel from '$lib/components/RideSearchPanel.svelte';
	import type { Coordinates } from '$lib/domain/geo';
	import { estimateCostPerPassenger } from '$lib/domain/costEstimator';
	import {
		distanceFromRide,
		matchesFilters,
		sortRides,
		type RideSearchFilters,
		type RideSort
	} from '$lib/domain/rideSearch';
	import { realtime } from '$lib/client/realtime.svelte';
	import { localizeApiError } from '$lib/i18n/domainErrors';
	import { getInitials, normalizeForSearch } from '$lib/utils/format';
	import * as m from '$lib/paraglide/messages';
	import { getLocale } from '$lib/paraglide/runtime';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	let activeTab = $state<'all' | 'my-bookings' | 'my-rides'>('all');
	let selectedUniversity = $state<string>('all');
	let searchQuery = $state('');
	let sortBy = $state<RideSort>('soonest');
	let filters = $state<RideSearchFilters>({});
	let meetingLocation = $state<Coordinates | null>(null);
	let onlyAvailable = $state(false);
	let feedback = $state<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);
	let busyAction = $state<{ key: string; kind: 'book' | 'accept' | 'reject' } | null>(null);
	let showPublishForm = $state(false);
	let editingRideId = $state<string | null>(null);
	let editingMinSeats = $state(1);
	let publishing = $state(false);
	let publishError = $state<string | null>(null);

	let showDeleteModal = $state(false);
	let deletingRide = $state<{
		id: string;
		origin: string;
		destination: string;
		activePassengersCount: number;
	} | null>(null);
	let deleting = $state(false);
	let deleteError = $state<string | null>(null);

	let showCancelModal = $state(false);
	let cancellingRide = $state<{ id: string; origin: string; destination: string } | null>(null);
	let cancelling = $state(false);
	let cancelError = $state<string | null>(null);

	let showCostEstimator = $state(false);
	let estDistanceKm = $state<number | ''>('');
	let estConsumption = $state<number | ''>('');
	let estFuelPrice = $state<number | ''>('');

	let completingRideId = $state<string | null>(null);

	let showReviewModal = $state(false);
	let reviewingRide = $state<{
		id: string;
		driverName: string;
		origin: string;
		destination: string;
	} | null>(null);
	let reviewRating = $state(5);
	let reviewComment = $state('');
	let submittingReview = $state(false);
	let reviewError = $state<string | null>(null);

	function toLocalDateTimeInput(d: Date): string {
		const pad = (n: number) => String(n).padStart(2, '0');
		return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
	}

	function minDepartureLocal(): string {
		return toLocalDateTimeInput(new Date(Date.now() + 5 * 60_000));
	}

	function defaultDepartureLocal(): string {
		const d = new Date(Date.now() + 2 * 60 * 60 * 1000);
		d.setMinutes(0, 0, 0);
		return toLocalDateTimeInput(d);
	}

	function isRideDeparted(iso: string): boolean {
		const t = new Date(iso).getTime();
		return Number.isNaN(t) || t <= Date.now();
	}

	function formatVehicle(model: string | null | undefined, color: string | null | undefined): string {
		const mVal = model?.trim() ?? '';
		const cVal = color?.trim() ?? '';
		if (mVal && cVal) return `${mVal} (${cVal})`;
		return mVal || cVal;
	}

	let rideOrigin = $state('');
	let rideDestination = $state('');
	let rideMeetingPoint = $state('');
	let rideDeparture = $state(defaultDepartureLocal());
	let rideSeats = $state(3);
	let ridePrice = $state(10);
	let rideCarModel = $state('');
	let rideCarColor = $state('');

	let costEstimate = $derived(
		estimateCostPerPassenger({
			distanceKm: Number(estDistanceKm),
			fuelLPer100Km: Number(estConsumption),
			fuelPriceRon: Number(estFuelPrice),
			seats: Number(rideSeats)
		})
	);

	let openUpcomingRides = $derived(
		data.rides.filter((r) => r.status === 'open' && !isRideDeparted(r.departureAt))
	);

	let activeUniversities = $derived(
		data.universities.filter((u) => openUpcomingRides.some((r) => r.driverUniversityId === u.id))
	);

	let hasActiveFilters = $derived(
		selectedUniversity !== 'all' ||
			searchQuery.trim().length > 0 ||
			onlyAvailable ||
			Object.values(filters).some((value) => value !== undefined && value !== '')
	);

	// Reset ephemeral UI state when account changes or logs out
	$effect(() => {
		const uid = data.currentUser?.id ?? null;
		feedback = null;
		if (!uid) {
			activeTab = 'all';
			showPublishForm = false;
			editingRideId = null;
			showDeleteModal = false;
			deletingRide = null;
			showCancelModal = false;
			cancellingRide = null;
			showReviewModal = false;
			reviewingRide = null;
		}
	});

	// Keep per-ride unread chat badges on Home live without full page refresh
	$effect(() => {
		const uid = data.currentUser?.id;
		if (!uid) return;

		let refreshTimer: ReturnType<typeof setTimeout> | null = null;
		const scheduleRefresh = () => {
			if (refreshTimer) clearTimeout(refreshTimer);
			refreshTimer = setTimeout(() => {
				refreshTimer = null;
				void invalidateAll();
			}, 150);
		};

		const offMsg = realtime.on('chat:message', (incoming) => {
			if (incoming.senderId !== uid) {
				scheduleRefresh();
			}
		});
		const offRead = realtime.on('chat:read', (payload) => {
			if (payload.userId === uid) {
				scheduleRefresh();
			}
		});
		const offBooking = realtime.on('booking:updated', () => {
			scheduleRefresh();
		});

		return () => {
			if (refreshTimer) clearTimeout(refreshTimer);
			offMsg();
			offRead();
			offBooking();
		};
	});

	let displayedRides = $derived.by(() => {
		const filtered = data.rides.filter((ride) => {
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

			// Available Rides feed only displays open, upcoming rides
			if (ride.status !== 'open' || isRideDeparted(ride.departureAt)) {
				return false;
			}

			if (onlyAvailable && ride.availableSeats <= 0) {
				return false;
			}

			if (selectedUniversity !== 'all' && ride.driverUniversityId !== selectedUniversity) {
				return false;
			}

			if (searchQuery.trim()) {
				const query = normalizeForSearch(searchQuery);
				const destMatch = normalizeForSearch(ride.destination).includes(query);
				const originMatch = normalizeForSearch(ride.origin).includes(query);
				const uniMatch = normalizeForSearch(ride.driverUniversity).includes(query);
				const meetingMatch = normalizeForSearch(ride.meetingPoint).includes(query);
				if (!destMatch && !originMatch && !uniMatch && !meetingMatch) return false;
			}

			return matchesFilters(ride, filters);
		});

		if (activeTab !== 'all') return filtered;

		return sortRides(filtered, sortBy, filters.near);
	});

	let mapMarkers = $derived(
		displayedRides.flatMap((r) =>
			r.meetingLat === null || r.meetingLng === null
				? []
				: [
						{
							lat: r.meetingLat,
							lng: r.meetingLng,
							label: `${r.origin} → ${r.destination} · ${r.pricePerSeat} RON`
						}
					]
		)
	);

	function clearFilters() {
		selectedUniversity = 'all';
		searchQuery = '';
		onlyAvailable = false;
		sortBy = 'soonest';
		filters = {};
	}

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
		if (busyAction) return;
		busyAction = { key: rideId, kind: 'book' };
		feedback = null;

		try {
			const res = await fetch(`/api/rides/${encodeURIComponent(rideId)}/book`, {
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
						: localizeApiError(body.error, m.rides_err_book_generic(), {
								retryAfterSeconds: body.retryAfterSeconds
							});
				feedback = { type: 'error', message: errorMsg };
			}
		} catch (err: any) {
			feedback = { type: 'error', message: m.rides_err_network({ message: err.message }) };
		} finally {
			busyAction = null;
		}
	}

	function openCancelModal(ride: PageData['rides'][number]) {
		cancellingRide = { id: ride.id, origin: ride.origin, destination: ride.destination };
		cancelError = null;
		showCancelModal = true;
	}

	async function handleCancelBooking() {
		if (!cancellingRide || cancelling) return;
		cancelling = true;
		cancelError = null;
		feedback = null;

		try {
			const res = await fetch(`/api/rides/${encodeURIComponent(cancellingRide.id)}/cancel`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' }
			});

			const body = await res.json().catch(() => ({}));

			if (res.ok) {
				showCancelModal = false;
				cancellingRide = null;
				feedback = { type: 'info', message: m.rides_msg_cancelled() };
				await invalidateAll();
			} else {
				cancelError = localizeApiError(body.error, m.rides_err_cancel_generic(), {
					retryAfterSeconds: body.retryAfterSeconds
				});
			}
		} catch (err: any) {
			cancelError = m.rides_err_network({ message: err.message });
		} finally {
			cancelling = false;
		}
	}

	async function handleDriverDecision(bookingId: string, decision: 'accept' | 'reject') {
		if (!bookingId || busyAction) return;
		busyAction = { key: bookingId, kind: decision };
		feedback = null;

		try {
			const res = await fetch(`/api/bookings/${encodeURIComponent(bookingId)}/decision`, {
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
					message: localizeApiError(body.error, m.rides_err_decision_generic())
				};
			}
		} catch (err: any) {
			feedback = { type: 'error', message: m.rides_err_network({ message: err.message }) };
		} finally {
			busyAction = null;
		}
	}

	function openCreateModal() {
		editingRideId = null;
		editingMinSeats = 1;
		publishError = null;
		rideOrigin = '';
		rideDestination = '';
		rideMeetingPoint = '';
		meetingLocation = null;
		rideDeparture = defaultDepartureLocal();
		rideSeats = 3;
		ridePrice = 10;
		rideCarModel = '';
		rideCarColor = '';
		showPublishForm = true;
	}

	function openEditModal(ride: PageData['rides'][number]) {
		const occupiedCount = ride.bookings.filter(
			(b) => b.status === 'pending' || b.status === 'accepted'
		).length;
		editingRideId = ride.id;
		editingMinSeats = Math.max(1, occupiedCount);
		publishError = null;
		rideOrigin = ride.origin;
		rideDestination = ride.destination;
		rideMeetingPoint = ride.meetingPoint;
		meetingLocation =
			ride.meetingLat === null || ride.meetingLng === null
				? null
				: { lat: ride.meetingLat, lng: ride.meetingLng };
		const dep = new Date(ride.departureAt);
		rideDeparture = Number.isNaN(dep.getTime()) ? defaultDepartureLocal() : toLocalDateTimeInput(dep);
		rideSeats = ride.totalSeats;
		ridePrice = ride.pricePerSeat;
		rideCarModel = ride.carModel ?? '';
		rideCarColor = ride.carColor ?? '';
		showPublishForm = true;
	}

	function openDeleteModal(ride: PageData['rides'][number]) {
		const activePassengersCount = ride.bookings.filter(
			(b) => b.status === 'pending' || b.status === 'accepted'
		).length;
		deletingRide = {
			id: ride.id,
			origin: ride.origin,
			destination: ride.destination,
			activePassengersCount
		};
		deleteError = null;
		showDeleteModal = true;
	}

	async function handleSaveRide(e: SubmitEvent) {
		e.preventDefault();
		if (publishing) return;

		if (
			rideOrigin.trim().length >= 2 &&
			rideOrigin.trim().toLowerCase() === rideDestination.trim().toLowerCase()
		) {
			publishError = m.rides_err_same_route();
			return;
		}

		const parsedDeparture = new Date(rideDeparture);
		if (Number.isNaN(parsedDeparture.getTime())) {
			publishError = m.rides_err_invalid_departure();
			return;
		}

		publishing = true;
		publishError = null;
		feedback = null;

		const isEdit = Boolean(editingRideId);
		const url = isEdit ? `/api/rides/${encodeURIComponent(editingRideId!)}` : '/api/rides';
		const method = isEdit ? 'PATCH' : 'POST';

		try {
			const res = await fetch(url, {
				method,
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					origin: rideOrigin,
					destination: rideDestination,
					meetingPoint: rideMeetingPoint,
					meetingLat: meetingLocation?.lat ?? null,
					meetingLng: meetingLocation?.lng ?? null,
					departureAt: parsedDeparture.toISOString(),
					totalSeats: Number(rideSeats),
					pricePerSeat: Number(ridePrice),
					carModel: rideCarModel,
					carColor: rideCarColor
				})
			});
			const body = await res.json().catch(() => ({}));
			if (res.ok) {
				showPublishForm = false;
				editingRideId = null;
				editingMinSeats = 1;
				if (!isEdit) {
					activeTab = 'my-rides';
				}
				feedback = {
					type: 'success',
					message: isEdit ? m.rides_msg_updated() : m.rides_msg_published()
				};
				await invalidateAll();
			} else {
				publishError = localizeApiError(
					body.error,
					isEdit ? m.rides_err_update_generic() : m.rides_err_publish_generic(),
					{ retryAfterSeconds: body.retryAfterSeconds }
				);
			}
		} catch (err: any) {
			publishError = m.rides_err_network({ message: err.message });
		} finally {
			publishing = false;
		}
	}

	async function handleDeleteRide() {
		if (!deletingRide || deleting) return;
		deleting = true;
		deleteError = null;
		feedback = null;

		try {
			const res = await fetch(`/api/rides/${encodeURIComponent(deletingRide.id)}`, {
				method: 'DELETE'
			});
			const body = await res.json().catch(() => ({}));
			if (res.ok) {
				showDeleteModal = false;
				deletingRide = null;
				feedback = { type: 'info', message: m.rides_msg_deleted() };
				await invalidateAll();
			} else {
				deleteError = localizeApiError(body.error, m.rides_err_delete_generic());
			}
		} catch (err: any) {
			deleteError = m.rides_err_network({ message: err.message });
		} finally {
			deleting = false;
		}
	}

	async function handleCompleteRide(rideId: string) {
		if (completingRideId) return;
		completingRideId = rideId;
		feedback = null;

		try {
			const res = await fetch(`/api/rides/${encodeURIComponent(rideId)}/complete`, {
				method: 'POST'
			});
			const body = await res.json().catch(() => ({}));
			if (res.ok) {
				feedback = { type: 'success', message: m.rides_complete_success() };
				await invalidateAll();
			} else {
				feedback = {
					type: 'error',
					message: localizeApiError(body.error, m.rides_err_publish_generic(), {
						retryAfterSeconds: body.retryAfterSeconds
					})
				};
			}
		} catch (err: any) {
			feedback = { type: 'error', message: m.rides_err_network({ message: err.message }) };
		} finally {
			completingRideId = null;
		}
	}

	function openReviewModal(ride: {
		id: string;
		driverName: string;
		origin: string;
		destination: string;
	}) {
		reviewingRide = {
			id: ride.id,
			driverName: ride.driverName,
			origin: ride.origin,
			destination: ride.destination
		};
		reviewRating = 5;
		reviewComment = '';
		reviewError = null;
		showReviewModal = true;
	}

	async function handleSubmitReview(event: SubmitEvent) {
		event.preventDefault();
		if (!reviewingRide || submittingReview) return;
		submittingReview = true;
		reviewError = null;
		feedback = null;

		try {
			const res = await fetch(`/api/rides/${encodeURIComponent(reviewingRide.id)}/reviews`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ rating: reviewRating, comment: reviewComment })
			});
			const body = await res.json().catch(() => ({}));
			if (res.ok) {
				showReviewModal = false;
				reviewingRide = null;
				feedback = { type: 'success', message: m.review_submit_success() };
				await invalidateAll();
			} else {
				reviewError = localizeApiError(body.error, m.rides_err_publish_generic(), {
					retryAfterSeconds: body.retryAfterSeconds
				});
			}
		} catch (err: any) {
			reviewError = m.rides_err_network({ message: err.message });
		} finally {
			submittingReview = false;
		}
	}
</script>

<svelte:head>
	<title>{m.nav_rides()} — StudentCarpool</title>
</svelte:head>

<div class="space-y-6">
	<!-- Page Header -->
	<div class="bg-white dark:bg-neutral-950 p-4 sm:p-6 rounded-xl border border-slate-200 dark:border-neutral-800 shadow-sm">
		<div class="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
			<div class="max-w-3xl min-w-0">
				<h1 class="text-xl sm:text-2xl font-bold text-slate-900 dark:text-neutral-50">{m.rides_title()}</h1>
				<p class="text-sm text-slate-600 dark:text-neutral-400 mt-1.5 leading-relaxed">{m.rides_subtitle()}</p>
			</div>

			{#if data.currentUser}
				<button
					type="button"
					onclick={openCreateModal}
					class="shrink-0 self-start sm:self-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 shadow-sm transition-colors"
				>
					<Plus class="h-3.5 w-3.5" aria-hidden="true" />
					{m.rides_publish_btn()}
				</button>
			{/if}
		</div>

		<!-- University Hub Selector & Search Bar -->
		<div class="mt-5 sm:mt-6 pt-5 sm:pt-6 border-t border-slate-100 dark:border-neutral-800 space-y-4">
			{#if activeTab === 'all'}
				<div class="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
					<div class="min-w-0 flex-1 flex items-center gap-2 overflow-x-auto pb-1 lg:pb-0 text-xs font-medium text-slate-600 dark:text-neutral-300">
						<span class="text-slate-500 dark:text-neutral-400 font-normal shrink-0">{m.rides_university_label()}</span>
						<button
							type="button"
							aria-pressed={selectedUniversity === 'all'}
							onclick={() => (selectedUniversity = 'all')}
							class="px-2.5 py-1 rounded-md transition-colors shrink-0 whitespace-nowrap {selectedUniversity === 'all' ? 'bg-blue-600 text-white font-semibold' : 'bg-slate-100 dark:bg-neutral-900 hover:bg-slate-200 dark:hover:bg-neutral-800 text-slate-700 dark:text-neutral-200'}"
						>
							{m.rides_all_universities({ count: openUpcomingRides.length })}
						</button>
						{#each activeUniversities as uni (uni.id)}
							<button
								type="button"
								aria-pressed={selectedUniversity === uni.id}
								onclick={() => (selectedUniversity = uni.id)}
								class="px-2.5 py-1 rounded-md transition-colors shrink-0 whitespace-nowrap {selectedUniversity === uni.id ? 'bg-blue-600 text-white font-semibold' : 'bg-slate-100 dark:bg-neutral-900 hover:bg-slate-200 dark:hover:bg-neutral-800 text-slate-700 dark:text-neutral-200'}"
							>
								{uni.shortName} ({uni.city})
							</button>
						{/each}
					</div>

					<div class="flex flex-col sm:flex-row sm:items-center gap-2 shrink-0">
						<div class="relative w-full sm:w-56">
							<Search class="pointer-events-none absolute left-2.5 top-2.5 sm:top-2 h-3.5 w-3.5 text-slate-400 dark:text-neutral-500" aria-hidden="true" />
							<input
								type="text"
								bind:value={searchQuery}
								aria-label={m.rides_search_placeholder()}
								placeholder={m.rides_search_placeholder()}
								class="w-full pl-8 pr-8 py-1.5 text-base sm:text-xs rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-black text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
							/>
							{#if searchQuery}
								<button
									type="button"
									onclick={() => (searchQuery = '')}
									aria-label={m.common_clear_search()}
									class="absolute right-1 top-1/2 -translate-y-1/2 inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-500 dark:text-neutral-400 hover:text-slate-700 dark:hover:text-neutral-200"
								>
									<X class="h-3.5 w-3.5" aria-hidden="true" />
								</button>
							{/if}
						</div>

						<div class="flex items-center gap-2">
							<button
								type="button"
								aria-pressed={onlyAvailable}
								onclick={() => (onlyAvailable = !onlyAvailable)}
								class="px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap {onlyAvailable
									? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
									: 'bg-white dark:bg-black text-slate-600 dark:text-neutral-300 border-slate-200 dark:border-neutral-700 hover:bg-slate-50 dark:hover:bg-neutral-900'}"
							>
								{m.rides_only_available()}
							</button>

							<select
								bind:value={sortBy}
								aria-label={m.rides_sort_label()}
								class="rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-black px-2.5 py-1.5 text-base sm:text-xs font-medium text-slate-700 dark:text-neutral-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
							>
								<option value="soonest">{m.rides_sort_soonest()}</option>
								<option value="price">{m.rides_sort_price()}</option>
								<option value="seats">{m.rides_sort_seats()}</option>
								{#if filters.near}
									<option value="distance">{m.rides_sort_distance()}</option>
								{/if}
							</select>
						</div>
					</div>
				</div>
				<RideSearchPanel bind:filters bind:sort={sortBy} markers={mapMarkers} />
			{/if}

			<!-- Navigation Tabs -->
			<div
				role="tablist"
				aria-label={m.nav_rides()}
				class="flex items-center gap-1 bg-slate-100 dark:bg-neutral-900 p-1 rounded-lg text-xs font-semibold text-slate-600 dark:text-neutral-300 w-fit max-w-full overflow-x-auto"
			>
				<button
					type="button"
					role="tab"
					aria-selected={activeTab === 'all'}
					onclick={() => (activeTab = 'all')}
					class="px-3 py-1.5 rounded-md transition-all whitespace-nowrap shrink-0 {activeTab === 'all' ? 'bg-white dark:bg-neutral-950 text-slate-900 dark:text-neutral-50 shadow-sm' : 'hover:text-slate-900 dark:hover:text-white'}"
				>
					{m.rides_tab_available()}
				</button>
				{#if data.currentUser}
					<button
						type="button"
						role="tab"
						aria-selected={activeTab === 'my-bookings'}
						onclick={() => (activeTab = 'my-bookings')}
						class="px-3 py-1.5 rounded-md transition-all whitespace-nowrap shrink-0 {activeTab === 'my-bookings' ? 'bg-white dark:bg-neutral-950 text-slate-900 dark:text-neutral-50 shadow-sm' : 'hover:text-slate-900 dark:hover:text-white'}"
					>
						{m.rides_tab_my_bookings()}
					</button>
					<button
						type="button"
						role="tab"
						aria-selected={activeTab === 'my-rides'}
						onclick={() => (activeTab = 'my-rides')}
						class="px-3 py-1.5 rounded-md transition-all whitespace-nowrap shrink-0 {activeTab === 'my-rides' ? 'bg-white dark:bg-neutral-950 text-blue-700 dark:text-blue-400 shadow-sm' : 'hover:text-slate-900 dark:hover:text-white'}"
					>
						{m.rides_tab_my_rides()}
					</button>
				{/if}
			</div>
		</div>
	</div>

	<!-- Publish / Edit Ride Modal -->
	{#if data.currentUser}
		<Modal
			bind:open={showPublishForm}
			title={editingRideId ? m.rides_edit_title() : m.rides_publish_title()}
			subtitle={editingRideId ? m.rides_edit_subtitle() : m.rides_publish_subtitle()}
			size="lg"
			onclose={() => {
				publishError = null;
				editingRideId = null;
				editingMinSeats = 1;
			}}
		>
			{#if publishError}
				<div
					role="alert"
					class="mb-4 p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs font-medium text-rose-700 dark:text-rose-300"
				>
					{publishError}
				</div>
			{/if}

			<form onsubmit={handleSaveRide} class="space-y-4">
				<div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
					<div>
						<label for="ride-origin" class="block text-xs font-semibold text-slate-700 dark:text-neutral-300 mb-1.5">
							{m.rides_publish_origin()}
						</label>
						<!-- svelte-ignore a11y_autofocus -->
						<input
							id="ride-origin"
							type="text"
							required
							autofocus
							minlength="2"
							maxlength="120"
							bind:value={rideOrigin}
							placeholder={m.rides_publish_origin_placeholder()}
							class="w-full rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-black px-3 py-2 text-base sm:text-sm text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
						/>
					</div>

					<div>
						<label for="ride-destination" class="block text-xs font-semibold text-slate-700 dark:text-neutral-300 mb-1.5">
							{m.rides_publish_destination()}
						</label>
						<input
							id="ride-destination"
							type="text"
							required
							minlength="2"
							maxlength="120"
							bind:value={rideDestination}
							placeholder={m.rides_publish_destination_placeholder()}
							class="w-full rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-black px-3 py-2 text-base sm:text-sm text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
						/>
					</div>
				</div>

				<div>
					<label for="ride-meeting" class="block text-xs font-semibold text-slate-700 dark:text-neutral-300 mb-1.5">
						{m.rides_publish_meeting()}
					</label>
					<input
						id="ride-meeting"
						type="text"
						required
						minlength="2"
						maxlength="160"
						bind:value={rideMeetingPoint}
						placeholder={m.rides_publish_meeting_placeholder()}
						class="w-full rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-black px-3 py-2 text-base sm:text-sm text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
					/>
				</div>

				<div class="space-y-1.5">
					<p class="text-xs text-slate-500 dark:text-neutral-400">{m.rides_map_pick_hint()}</p>
					{#if showPublishForm}
						<RideMap selected={meetingLocation} onpick={(point) => (meetingLocation = point)} />
					{/if}
					{#if meetingLocation}
						<button
							type="button"
							onclick={() => (meetingLocation = null)}
							class="text-xs font-semibold text-rose-700 dark:text-rose-300"
						>
							{m.rides_map_clear()}
						</button>
					{/if}
				</div>

				<div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
					<div class="sm:col-span-2 min-w-0">
						<label for="ride-departure" class="block text-xs font-semibold text-slate-700 dark:text-neutral-300 mb-1.5">
							{m.rides_publish_departure()}
						</label>
						<input
							id="ride-departure"
							type="datetime-local"
							required
							min={minDepartureLocal()}
							bind:value={rideDeparture}
							class="w-full max-w-full rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-black px-3 py-2 text-base sm:text-sm text-slate-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
						/>
					</div>

					<div class="min-w-0">
						<label for="ride-seats" class="block text-xs font-semibold text-slate-700 dark:text-neutral-300 mb-1.5">
							{m.rides_publish_seats()}
						</label>
						<input
							id="ride-seats"
							type="number"
							required
							min={editingMinSeats}
							max="8"
							bind:value={rideSeats}
							class="w-full rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-black px-3 py-2 text-base sm:text-sm text-slate-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
						/>
					</div>

					<div class="min-w-0">
						<label for="ride-price" class="block text-xs font-semibold text-slate-700 dark:text-neutral-300 mb-1.5">
							{m.rides_publish_price()}
						</label>
						<input
							id="ride-price"
							type="number"
							required
							min="0"
							max="500"
							bind:value={ridePrice}
							class="w-full rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-black px-3 py-2 text-base sm:text-sm text-slate-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
						/>
					</div>
				</div>

				<!-- Optional Cost-Per-Passenger Estimator (US-11) -->
				<div class="rounded-lg border border-slate-200 dark:border-neutral-800 bg-slate-50/70 dark:bg-black/60 p-3 space-y-2.5">
					<button
						type="button"
						onclick={() => (showCostEstimator = !showCostEstimator)}
						aria-expanded={showCostEstimator}
						class="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300"
					>
						<Calculator class="h-3.5 w-3.5" aria-hidden="true" />
						<span>{m.rides_cost_estimator_toggle()}</span>
					</button>

					{#if showCostEstimator}
						<div class="grid grid-cols-3 gap-2 pt-1">
							<div>
								<label for="est-distance" class="block text-[11px] font-medium text-slate-600 dark:text-neutral-400 mb-1">
									{m.rides_cost_distance_label()}
								</label>
								<input
									id="est-distance"
									type="number"
									min="1"
									max="2000"
									bind:value={estDistanceKm}
									placeholder="60"
									class="w-full rounded-md border border-slate-200 dark:border-neutral-700 bg-white dark:bg-black px-2 py-1 text-base sm:text-xs text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500"
								/>
							</div>
							<div>
								<label for="est-consumption" class="block text-[11px] font-medium text-slate-600 dark:text-neutral-400 mb-1">
									{m.rides_cost_consumption_label()}
								</label>
								<input
									id="est-consumption"
									type="number"
									min="1"
									max="30"
									step="0.5"
									bind:value={estConsumption}
									placeholder="7"
									class="w-full rounded-md border border-slate-200 dark:border-neutral-700 bg-white dark:bg-black px-2 py-1 text-base sm:text-xs text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500"
								/>
							</div>
							<div>
								<label for="est-fuel-price" class="block text-[11px] font-medium text-slate-600 dark:text-neutral-400 mb-1">
									{m.rides_cost_fuel_price_label()}
								</label>
								<input
									id="est-fuel-price"
									type="number"
									min="1"
									max="30"
									step="0.1"
									bind:value={estFuelPrice}
									placeholder="7.5"
									class="w-full rounded-md border border-slate-200 dark:border-neutral-700 bg-white dark:bg-black px-2 py-1 text-base sm:text-xs text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500"
								/>
							</div>
						</div>
						{#if costEstimate}
							<div class="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
								<span class="text-slate-600 dark:text-neutral-300 tabular-nums">
									{m.rides_cost_result({
										total: costEstimate.totalFuelCostRon,
										perSeat: costEstimate.suggestedPerSeatRon
									})}
								</span>
								<button
									type="button"
									onclick={() => (ridePrice = costEstimate!.suggestedPerSeatRon)}
									class="px-2.5 py-1 rounded-md text-[11px] font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/50 hover:bg-blue-100 dark:hover:bg-blue-900/50 border border-blue-200 dark:border-blue-800 transition-colors"
								>
									{m.rides_cost_apply_btn({ price: costEstimate.suggestedPerSeatRon })}
								</button>
							</div>
						{/if}
					{/if}
				</div>

				<div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
					<div>
						<label for="ride-car-model" class="block text-xs font-semibold text-slate-700 dark:text-neutral-300 mb-1.5">
							{m.rides_publish_car_model()}
						</label>
						<input
							id="ride-car-model"
							type="text"
							maxlength="80"
							bind:value={rideCarModel}
							placeholder={m.rides_publish_car_model_placeholder()}
							class="w-full rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-black px-3 py-2 text-base sm:text-sm text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
						/>
					</div>

					<div>
						<label for="ride-car-color" class="block text-xs font-semibold text-slate-700 dark:text-neutral-300 mb-1.5">
							{m.rides_publish_car_color()}
						</label>
						<input
							id="ride-car-color"
							type="text"
							maxlength="40"
							bind:value={rideCarColor}
							placeholder={m.rides_publish_car_color_placeholder()}
							class="w-full rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-black px-3 py-2 text-base sm:text-sm text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
						/>
					</div>
				</div>

				<div class="flex items-center justify-end gap-2 pt-2">
					<button
						type="button"
						onclick={() => (showPublishForm = false)}
						class="px-4 py-2 rounded-lg text-xs font-semibold border border-slate-200 dark:border-neutral-700 text-slate-700 dark:text-neutral-300 hover:bg-slate-50 dark:hover:bg-neutral-900 transition-colors"
					>
						{m.rides_publish_cancel()}
					</button>
					<button
						type="submit"
						disabled={publishing}
						class="px-4 py-2 rounded-lg text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 shadow-sm transition-colors disabled:opacity-50"
					>
						{#if editingRideId}
							{publishing ? m.rides_edit_busy() : m.rides_edit_submit()}
						{:else}
							{publishing ? m.rides_publish_busy() : m.rides_publish_submit()}
						{/if}
					</button>
				</div>
			</form>
		</Modal>

		<!-- Delete Ride Confirmation Modal -->
		<Modal
			bind:open={showDeleteModal}
			title={m.rides_delete_title()}
			size="sm"
			onclose={() => {
				deleteError = null;
				deletingRide = null;
			}}
		>
			{#if deletingRide}
				<div class="space-y-4">
					{#if deleteError}
						<div
							role="alert"
							class="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs font-medium text-rose-700 dark:text-rose-300"
						>
							{deleteError}
						</div>
					{/if}

					<p class="text-sm text-slate-600 dark:text-neutral-300 leading-relaxed break-words">
						{m.rides_delete_confirm({
							origin: deletingRide.origin,
							destination: deletingRide.destination
						})}
					</p>

					{#if deletingRide.activePassengersCount > 0}
						<div class="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs font-medium text-amber-800 dark:text-amber-300">
							{deletingRide.activePassengersCount === 1
								? m.rides_delete_passengers_warning_one()
								: m.rides_delete_passengers_warning({ count: deletingRide.activePassengersCount })}
						</div>
					{/if}

					<div class="flex items-center justify-end gap-2 pt-2">
						<button
							type="button"
							onclick={() => (showDeleteModal = false)}
							disabled={deleting}
							class="px-4 py-2 rounded-lg text-xs font-semibold border border-slate-200 dark:border-neutral-700 text-slate-700 dark:text-neutral-300 hover:bg-slate-50 dark:hover:bg-neutral-800 transition-colors disabled:opacity-50"
						>
							{m.rides_publish_cancel()}
						</button>
						<button
							type="button"
							onclick={handleDeleteRide}
							disabled={deleting}
							class="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 shadow-sm transition-colors disabled:opacity-50"
						>
							{#if deleting}
								<Loader2 class="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
							{/if}
							{deleting ? m.rides_delete_busy() : m.rides_delete_submit()}
						</button>
					</div>
				</div>
			{/if}
		</Modal>

		<!-- Cancel Passenger Booking Confirmation Modal -->
		<Modal
			bind:open={showCancelModal}
			title={m.rides_cancel_modal_title()}
			size="sm"
			onclose={() => {
				cancelError = null;
				cancellingRide = null;
			}}
		>
			{#if cancellingRide}
				<div class="space-y-4">
					{#if cancelError}
						<div
							role="alert"
							class="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs font-medium text-rose-700 dark:text-rose-300"
						>
							{cancelError}
						</div>
					{/if}

					<p class="text-sm text-slate-600 dark:text-neutral-300 leading-relaxed break-words">
						{m.rides_cancel_modal_body({
							origin: cancellingRide.origin,
							destination: cancellingRide.destination
						})}
					</p>

					<div class="flex items-center justify-end gap-2 pt-2">
						<button
							type="button"
							onclick={() => (showCancelModal = false)}
							disabled={cancelling}
							class="px-4 py-2 rounded-lg text-xs font-semibold border border-slate-200 dark:border-neutral-700 text-slate-700 dark:text-neutral-300 hover:bg-slate-50 dark:hover:bg-neutral-800 transition-colors disabled:opacity-50"
						>
							{m.common_cancel()}
						</button>
						<button
							type="button"
							onclick={handleCancelBooking}
							disabled={cancelling}
							class="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 shadow-sm transition-colors disabled:opacity-50"
						>
							{#if cancelling}
								<Loader2 class="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
							{/if}
							{cancelling ? m.rides_cancel_busy() : m.rides_cancel_btn()}
						</button>
					</div>
				</div>
			{/if}
		</Modal>

		<!-- Post-Ride Driver Rating Modal (US-12) -->
		<Modal
			bind:open={showReviewModal}
			title={m.review_modal_title()}
			size="sm"
			onclose={() => {
				reviewError = null;
				reviewingRide = null;
			}}
		>
			{#if reviewingRide}
				<form onsubmit={handleSubmitReview} class="space-y-4">
					{#if reviewError}
						<div
							role="alert"
							class="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs font-medium text-rose-700 dark:text-rose-300"
						>
							{reviewError}
						</div>
					{/if}

					<p class="text-xs text-slate-600 dark:text-neutral-300 leading-relaxed break-words">
						{m.review_modal_subtitle({
							driver: reviewingRide.driverName,
							origin: reviewingRide.origin,
							destination: reviewingRide.destination
						})}
					</p>

					<div>
						<span class="block text-xs font-semibold text-slate-700 dark:text-neutral-300 mb-2">
							{m.review_rating_label()}
						</span>
						<div role="radiogroup" aria-label={m.review_rating_label()} class="flex items-center gap-1.5">
							{#each [1, 2, 3, 4, 5] as star (star)}
								<button
									type="button"
									role="radio"
									aria-checked={reviewRating === star}
									aria-label="{star} / 5"
									onclick={() => (reviewRating = star)}
									class="p-1.5 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/50 {star <= reviewRating ? 'text-amber-500 dark:text-amber-400' : 'text-slate-300 dark:text-neutral-700 hover:text-amber-400'}"
								>
									<Star class="h-6 w-6 {star <= reviewRating ? 'fill-current' : ''}" aria-hidden="true" />
								</button>
							{/each}
							<span class="ml-2 text-xs font-bold tabular-nums text-slate-700 dark:text-neutral-200">
								{reviewRating}/5
							</span>
						</div>
					</div>

					<div>
						<label for="review-comment" class="block text-xs font-semibold text-slate-700 dark:text-neutral-300 mb-1.5">
							{m.review_comment_label()} <span class="font-normal text-slate-500 dark:text-neutral-400">{m.auth_optional()}</span>
						</label>
						<textarea
							id="review-comment"
							rows="3"
							maxlength="300"
							bind:value={reviewComment}
							placeholder={m.review_comment_placeholder()}
							class="w-full rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-black px-3 py-2 text-base sm:text-sm text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
						></textarea>
					</div>

					<div class="flex items-center justify-end gap-2 pt-2">
						<button
							type="button"
							onclick={() => (showReviewModal = false)}
							disabled={submittingReview}
							class="px-4 py-2 rounded-lg text-xs font-semibold border border-slate-200 dark:border-neutral-700 text-slate-700 dark:text-neutral-300 hover:bg-slate-50 dark:hover:bg-neutral-800 transition-colors disabled:opacity-50"
						>
							{m.common_cancel()}
						</button>
						<button
							type="submit"
							disabled={submittingReview}
							class="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 shadow-sm transition-colors disabled:opacity-50"
						>
							{#if submittingReview}
								<Loader2 class="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
							{/if}
							{submittingReview ? m.review_submit_busy() : m.review_submit_btn()}
						</button>
					</div>
				</form>
			{/if}
		</Modal>
	{/if}

	<!-- System feedback message -->
	{#if feedback}
		<div
			role={feedback.type === 'error' ? 'alert' : 'status'}
			transition:fade={{ duration: 150 }}
			class="p-4 rounded-lg text-sm font-medium border {feedback.type === 'success' ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800' : feedback.type === 'error' ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300 border-rose-200 dark:border-rose-800' : 'bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-300 border-blue-200 dark:border-blue-800'}"
		>
			{feedback.message}
		</div>
	{/if}

	<!-- Ride Listings -->
	<div class="space-y-4">
		{#if displayedRides.length === 0}
			<div class="bg-white dark:bg-neutral-950 rounded-xl border border-slate-200 dark:border-neutral-800 p-12 text-center space-y-3">
				<p class="text-slate-500 dark:text-neutral-400 text-sm">
					{activeTab === 'my-rides'
						? m.rides_empty_driver()
						: activeTab === 'my-bookings'
							? m.rides_empty_bookings()
							: m.rides_empty()}
				</p>
				{#if activeTab === 'my-rides' && data.currentUser}
					<button
						type="button"
						onclick={openCreateModal}
						class="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 shadow-sm transition-colors"
					>
						<Plus class="h-3.5 w-3.5" aria-hidden="true" />
						{m.rides_publish_btn()}
					</button>
				{:else if activeTab === 'my-bookings'}
					<button
						type="button"
						onclick={() => (activeTab = 'all')}
						class="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 shadow-sm transition-colors"
					>
						{m.rides_browse_available()}
					</button>
				{:else if activeTab === 'all' && hasActiveFilters}
					<button
						type="button"
						onclick={clearFilters}
						class="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold border border-slate-200 dark:border-neutral-700 text-slate-700 dark:text-neutral-200 hover:bg-slate-50 dark:hover:bg-neutral-900 transition-colors"
					>
						{m.rides_clear_filters()}
					</button>
				{/if}
			</div>
		{:else}
			{#each displayedRides as ride (ride.id)}
				{@const isDriverOfRide = Boolean(data.currentUser && data.currentUser.id === ride.driverId)}
				{@const departed = isRideDeparted(ride.departureAt)}
				{@const activeUserBooking = data.currentUser
					? ride.bookings.find(
							(b) =>
								b.passengerId === data.currentUser?.id &&
								(b.status === 'pending' || b.status === 'accepted')
						)
					: undefined}
				{@const rejectedUserBooking =
					!activeUserBooking && data.currentUser
						? ride.bookings.find(
								(b) => b.passengerId === data.currentUser?.id && b.status === 'rejected'
							)
						: undefined}
				{@const userBooking = activeUserBooking ?? rejectedUserBooking}
				{@const pendingRequests = ride.bookings.filter((b) => b.status === 'pending')}
				{@const acceptedPassengers = ride.bookings.filter((b) => b.status === 'accepted')}
				{@const vehicleText = formatVehicle(ride.carModel, ride.carColor)}

				<div class="bg-white dark:bg-neutral-950 rounded-xl border border-slate-200 dark:border-neutral-800 shadow-sm overflow-hidden hover:border-slate-300 dark:hover:border-neutral-700 hover:shadow-md transition-all duration-150">
					<div class="p-4 sm:p-6">
						<div class="flex flex-col sm:flex-row sm:items-start justify-between gap-3 sm:gap-4">
							<div class="space-y-1 min-w-0">
								<div class="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-500 dark:text-neutral-400">
									<span class="px-2 py-0.5 rounded bg-slate-100 dark:bg-neutral-900 text-slate-700 dark:text-neutral-200 font-medium border border-slate-200 dark:border-neutral-700">
										{ride.driverUniversity}
									</span>
									{#if isDriverOfRide}
										<span class="px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-semibold border border-blue-200 dark:border-blue-800">
											{m.rides_your_ride()}
										</span>
									{/if}
									{#if ride.status === 'completed'}
										<span class="px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 font-semibold border border-emerald-200 dark:border-emerald-800">
											{m.rides_completed_badge()}
										</span>
									{:else if departed}
										<span class="px-2 py-0.5 rounded bg-slate-100 dark:bg-neutral-900 text-slate-600 dark:text-neutral-400 font-semibold border border-slate-200 dark:border-neutral-700">
											{m.rides_departed_badge()}
										</span>
									{/if}
									<span class="inline-flex items-center gap-1">
										<Calendar class="h-3.5 w-3.5 text-slate-400 dark:text-neutral-500 shrink-0" aria-hidden="true" />
										<span>{formatDate(ride.departureAt)}</span>
									</span>
								</div>

								<h2 class="text-base sm:text-lg font-bold text-slate-900 dark:text-neutral-50 flex flex-wrap items-center gap-x-2 gap-y-0.5 pt-1 break-words">
									<span>{ride.origin}</span>
									<ArrowRight class="h-4 w-4 text-slate-400 dark:text-neutral-500 shrink-0" aria-hidden="true" />
									<span>{ride.destination}</span>
								</h2>

								<p class="text-xs text-slate-500 dark:text-neutral-400 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 pt-0.5 break-words">
									<MapPin class="h-3.5 w-3.5 text-slate-400 dark:text-neutral-500 shrink-0" aria-hidden="true" />
									<span class="font-medium text-slate-700 dark:text-neutral-300 shrink-0">{m.rides_meeting_point()}</span>
									<span>{ride.meetingPoint}</span>
									{#if filters.near}
										{@const distance = distanceFromRide(ride, filters.near)}
										{#if distance !== null}
											<span>· {m.rides_distance_away({ km: distance.toFixed(1) })}</span>
										{/if}
									{/if}
								</p>
							</div>

							<div class="sm:text-right shrink-0">
								<div class="text-xl font-extrabold tabular-nums text-slate-900 dark:text-neutral-50">
									{ride.pricePerSeat} <span class="text-xs font-semibold text-slate-500 dark:text-neutral-400">RON</span>
								</div>
								<p class="text-[11px] text-slate-500 dark:text-neutral-400 tabular-nums">
									{m.rides_est_per_passenger({ price: ride.pricePerSeat })}
								</p>
								<div class="text-xs mt-1">
									{#if ride.status === 'completed'}
										<span class="font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded border border-emerald-200 dark:border-emerald-800">
											{m.rides_completed_badge()}
										</span>
									{:else if departed}
										<span class="font-medium text-slate-500 dark:text-neutral-400 bg-slate-100 dark:bg-neutral-900 px-2 py-0.5 rounded border border-slate-200 dark:border-neutral-700">
											{m.rides_departed_badge()}
										</span>
									{:else if ride.availableSeats > 0}
										<span class="font-medium tabular-nums text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded border border-emerald-200 dark:border-emerald-800">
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
							<div class="flex items-center gap-3 min-w-0">
								<div
									aria-hidden="true"
									class="w-8 h-8 rounded-full shrink-0 bg-slate-100 dark:bg-neutral-900 text-slate-700 dark:text-neutral-200 font-bold flex items-center justify-center text-xs border border-slate-200 dark:border-neutral-700"
								>
									{getInitials(ride.driverName)}
								</div>
								<div class="min-w-0">
									<div class="flex flex-wrap items-center gap-2">
										<span class="font-semibold text-slate-800 dark:text-neutral-100 truncate">{ride.driverName}</span>
										<span class="inline-flex items-center gap-1 tabular-nums text-amber-600 dark:text-amber-400 font-medium shrink-0">
											<Star class="h-3.5 w-3.5 fill-current" aria-hidden="true" />
											{#if ride.driverReviewCount > 0}
												<span>{ride.driverRating.toFixed(1)}</span>
												<span class="text-slate-500 dark:text-neutral-400 font-normal">
													{m.rides_rating_count({ count: ride.driverReviewCount })}
												</span>
											{:else}
												<span class="text-slate-500 dark:text-neutral-400 font-normal">
													{m.rides_rating_new()}
												</span>
											{/if}
										</span>
									</div>
									{#if ride.driverFaculty}
										<p class="text-slate-500 dark:text-neutral-400 text-[11px] break-words">{ride.driverFaculty}</p>
									{/if}
								</div>
							</div>

							<div class="text-slate-500 dark:text-neutral-400 text-[11px] sm:text-right space-y-0.5">
								{#if vehicleText}
									<p class="inline-flex sm:justify-end items-center gap-1">
										<Car class="h-3.5 w-3.5 text-slate-400 dark:text-neutral-500 shrink-0" aria-hidden="true" />
										<span class="text-slate-700 dark:text-neutral-300 font-medium">{m.rides_vehicle()}</span>
										<span>{vehicleText}</span>
									</p>
								{/if}
								<p>
									{ride.totalSeats === 1
										? m.rides_capacity_one()
										: m.rides_capacity({ count: ride.totalSeats })}
								</p>
							</div>
						</div>

						{#if isDriverOfRide}
							<div class="mt-5 pt-4 border-t border-slate-100 dark:border-neutral-800 space-y-3">
								<div class="flex flex-wrap items-center justify-between gap-3">
									<h3 class="text-xs font-bold text-slate-800 dark:text-neutral-100">
										{m.rides_requests_title({ count: pendingRequests.length })}
									</h3>
									<div class="flex flex-wrap items-center gap-2">
										<a
											href="/chat?ride={encodeURIComponent(ride.id)}"
											class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/50 hover:bg-blue-100 dark:hover:bg-blue-900/50 border border-blue-200 dark:border-blue-800 transition-colors"
										>
											<MessageCircle class="h-3.5 w-3.5" aria-hidden="true" />
											<span>{m.rides_chat_open()}</span>
											{#if ride.unreadChatCount > 0}
												<span class="inline-flex items-center justify-center min-w-[1.1rem] h-4 px-1 rounded-full text-[10px] font-bold tabular-nums bg-rose-600 text-white">
													{ride.unreadChatCount}
												</span>
											{/if}
										</a>
										{#if ride.status === 'open'}
											<button
												type="button"
												onclick={() => handleCompleteRide(ride.id)}
												disabled={completingRideId === ride.id}
												class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 transition-colors disabled:opacity-50"
											>
												{#if completingRideId === ride.id}
													<Loader2 class="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
												{:else}
													<CheckCircle2 class="h-3.5 w-3.5" aria-hidden="true" />
												{/if}
												<span>
													{completingRideId === ride.id
														? m.rides_complete_busy()
														: m.rides_complete_btn()}
												</span>
											</button>
										{/if}
										{#if !departed && ride.status === 'open'}
											<button
												type="button"
												onclick={() => openEditModal(ride)}
												class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-700 dark:text-neutral-200 bg-white dark:bg-neutral-950 hover:bg-slate-50 dark:hover:bg-neutral-900 border border-slate-200 dark:border-neutral-700 transition-colors"
											>
												<Pencil class="h-3.5 w-3.5" aria-hidden="true" />
												<span>{m.rides_edit_btn()}</span>
											</button>
											<button
												type="button"
												onclick={() => openDeleteModal(ride)}
												class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-950/60 border border-rose-200 dark:border-rose-800 transition-colors"
											>
												<Trash2 class="h-3.5 w-3.5" aria-hidden="true" />
												<span>{m.rides_delete_btn()}</span>
											</button>
										{/if}
									</div>
								</div>

								{#if acceptedPassengers.length > 0}
									<div class="flex flex-wrap items-center gap-2 pt-0.5">
										<span class="text-[11px] font-semibold text-slate-600 dark:text-neutral-400">
											{m.rides_confirmed_passengers_title({ count: acceptedPassengers.length })}:
										</span>
										{#each acceptedPassengers as acc (acc.id ?? acc.passengerId)}
											<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
												<CheckCircle2 class="h-3 w-3 shrink-0" aria-hidden="true" />
												{acc.passengerName}
											</span>
										{/each}
									</div>
								{/if}

								{#if pendingRequests.length === 0}
									<p class="text-xs text-slate-500 dark:text-neutral-400 italic">{m.rides_requests_empty()}</p>
								{:else}
									<div class="space-y-2">
										{#each pendingRequests as req (req.id ?? req.passengerId)}
											{@const isAccepting =
												busyAction?.key === req.id && busyAction?.kind === 'accept'}
											{@const isRejecting =
												busyAction?.key === req.id && busyAction?.kind === 'reject'}
											<div class="bg-slate-50 dark:bg-black p-3 rounded-lg border border-slate-200 dark:border-neutral-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
												<div>
													<p class="font-semibold text-slate-800 dark:text-neutral-100">
														{m.rides_passenger_label({ name: req.passengerName })}
													</p>
													<p class="text-slate-500 dark:text-neutral-400 text-[11px]">
														{m.rides_request_details({ point: ride.meetingPoint })}
													</p>
												</div>

												{#if !departed && ride.status === 'open'}
													<div class="flex items-center gap-2">
														<button
															type="button"
															onclick={() => handleDriverDecision(req.id || '', 'accept')}
															disabled={Boolean(busyAction) || !req.id}
															class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs shadow-sm transition-colors disabled:opacity-50"
														>
															{#if isAccepting}
																<Loader2 class="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
															{/if}
															{m.rides_accept()}
														</button>
														<button
															type="button"
															onclick={() => handleDriverDecision(req.id || '', 'reject')}
															disabled={Boolean(busyAction) || !req.id}
															class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white dark:bg-neutral-950 hover:bg-slate-100 dark:hover:bg-neutral-900 text-slate-700 dark:text-neutral-200 border border-slate-300 dark:border-neutral-700 font-semibold text-xs transition-colors disabled:opacity-50"
														>
															{#if isRejecting}
																<Loader2 class="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
															{/if}
															{m.rides_reject()}
														</button>
													</div>
												{/if}
											</div>
										{/each}
									</div>
								{/if}
							</div>
						{:else}
							<div class="mt-5 pt-4 border-t border-slate-100 dark:border-neutral-800 flex flex-wrap items-center justify-between gap-4">
								<div class="min-w-0">
									{#if userBooking}
										<div class="flex flex-wrap items-center gap-2 text-xs">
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
										<p class="text-[11px] text-slate-500 dark:text-neutral-400">{m.rides_instant_hint()}</p>
									{/if}
								</div>

								<div class="flex flex-wrap items-center gap-2">
									{#if activeUserBooking}
										<a
											href="/chat?ride={encodeURIComponent(ride.id)}"
											class="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/50 hover:bg-blue-100 dark:hover:bg-blue-900/50 border border-blue-200 dark:border-blue-800 transition-colors"
										>
											<MessageCircle class="h-3.5 w-3.5" aria-hidden="true" />
											<span>{m.rides_chat_open()}</span>
											{#if ride.unreadChatCount > 0}
												<span class="inline-flex items-center justify-center min-w-[1.1rem] h-4 px-1 rounded-full text-[10px] font-bold tabular-nums bg-rose-600 text-white">
													{ride.unreadChatCount}
												</span>
											{/if}
										</a>
										{#if !departed && ride.status === 'open'}
											<button
												type="button"
												onclick={() => openCancelModal(ride)}
												class="px-3.5 py-1.5 rounded-lg text-xs font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-950/60 border border-rose-200 dark:border-rose-800 transition-colors"
											>
												{m.rides_cancel_btn()}
											</button>
										{/if}
										{#if activeUserBooking.status === 'accepted' && (ride.status === 'completed' || departed)}
											{#if ride.myReview}
												<span class="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 tabular-nums">
													<Star class="h-3.5 w-3.5 fill-current" aria-hidden="true" />
													{m.review_rated_badge({ rating: ride.myReview.rating })}
												</span>
											{:else}
												<button
													type="button"
													onclick={() => openReviewModal(ride)}
													class="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 dark:hover:bg-amber-900/50 border border-amber-200 dark:border-amber-800 transition-colors"
												>
													<Star class="h-3.5 w-3.5" aria-hidden="true" />
													<span>{m.review_leave_btn()}</span>
												</button>
											{/if}
										{/if}
									{:else if !departed && ride.status === 'open'}
										{@const isBooking =
											busyAction?.key === ride.id && busyAction.kind === 'book'}
										<button
											type="button"
											onclick={() => handleBook(ride.id)}
											disabled={Boolean(busyAction) || ride.availableSeats <= 0}
											class="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 shadow-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
										>
											{#if isBooking}
												<Loader2 class="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
												{m.rides_book_busy()}
											{:else if ride.availableSeats <= 0}
												{m.rides_no_seats()}
											{:else if rejectedUserBooking}
												{m.rides_rebook_btn()}
											{:else}
												{m.rides_book_btn()}
											{/if}
										</button>
									{/if}
								</div>
							</div>
						{/if}

					</div>
				</div>
			{/each}
		{/if}
	</div>
</div>