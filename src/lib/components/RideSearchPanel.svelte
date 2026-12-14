<script lang="ts">
	import RideMap from './RideMap.svelte';
	import type { Coordinates } from '$lib/domain/geo';
	import { DEFAULT_RADIUS_KM, type RideSearchFilters, type RideSort } from '$lib/domain/rideSearch';
	import * as m from '$lib/paraglide/messages';

	interface Props {
		filters: RideSearchFilters;
		sort: RideSort;
		markers: (Coordinates & { label: string })[];
	}

	let { filters = $bindable(), sort = $bindable(), markers }: Props = $props();

	let showMap = $state(false);
	let locationError = $state(false);

	const inputClass =
		'mt-1 w-full rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-black px-2.5 py-1.5 text-base sm:text-xs text-slate-900 dark:text-neutral-100';
	const buttonClass =
		'px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-neutral-700 text-slate-700 dark:text-neutral-200 hover:bg-slate-50 dark:hover:bg-neutral-900';

	function searchAround(point: Coordinates | undefined) {
		filters.near = point;
		filters.radiusKm = point ? (filters.radiusKm ?? DEFAULT_RADIUS_KM) : undefined;
		sort = point ? 'distance' : 'soonest';
		locationError = false;
	}

	// The passenger's position stays in the browser: it is never sent or stored
	function useMyLocation() {
		if (!navigator.geolocation) {
			locationError = true;
			return;
		}
		navigator.geolocation.getCurrentPosition(
			({ coords }) => {
				searchAround({ lat: coords.latitude, lng: coords.longitude });
				showMap = true;
			},
			() => (locationError = true),
			{ timeout: 10_000 }
		);
	}
</script>

<div class="space-y-3 text-xs font-medium text-slate-600 dark:text-neutral-300">
	<div class="grid grid-cols-2 lg:grid-cols-6 gap-2">
		<label>
			{m.rides_filter_from()}
			<input type="text" bind:value={filters.origin} class={inputClass} />
		</label>
		<label>
			{m.rides_filter_to()}
			<input type="text" bind:value={filters.destination} class={inputClass} />
		</label>
		<label>
			{m.rides_filter_date()}
			<input type="date" bind:value={filters.date} class={inputClass} />
		</label>
		<label>
			{m.rides_filter_time_from()}
			<input type="time" bind:value={filters.timeFrom} class={inputClass} />
		</label>
		<label>
			{m.rides_filter_time_to()}
			<input type="time" bind:value={filters.timeTo} class={inputClass} />
		</label>
		<label>
			{m.rides_filter_max_price()}
			<input
				type="number"
				min="0"
				bind:value={() => filters.maxPrice, (value) => (filters.maxPrice = value ?? undefined)}
				class={inputClass}
			/>
		</label>
	</div>

	<div class="flex flex-wrap items-center gap-2">
		<button type="button" class={buttonClass} onclick={useMyLocation}>{m.rides_near_me()}</button>
		<button type="button" class={buttonClass} onclick={() => (showMap = !showMap)}>
			{showMap ? m.rides_hide_map() : m.rides_show_map()}
		</button>
		{#if filters.near}
			<label class="inline-flex items-center gap-2">
				{m.rides_filter_radius()}
				<input type="range" min="1" max="30" bind:value={filters.radiusKm} />
				<span class="tabular-nums">{filters.radiusKm}</span>
			</label>
			<button type="button" class={buttonClass} onclick={() => searchAround(undefined)}>
				{m.rides_map_clear()}
			</button>
		{/if}
	</div>

	{#if locationError}
		<p role="alert" class="text-rose-700 dark:text-rose-300">{m.rides_location_denied()}</p>
	{/if}

	{#if showMap}
		<p>{m.rides_map_search_hint()}</p>
		<RideMap
			{markers}
			selected={filters.near ?? null}
			radiusKm={filters.radiusKm}
			onpick={searchAround}
		/>
	{/if}
</div>