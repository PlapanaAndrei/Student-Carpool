<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import { navigating } from '$app/state';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import Download from '@lucide/svelte/icons/download';
	import Printer from '@lucide/svelte/icons/printer';
	import { realtime } from '$lib/client/realtime.svelte';
	import type { AnalyticsRange, AnalyticsScope } from '$lib/domain/analytics';
	import * as m from '$lib/paraglide/messages';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	let summary = $derived(data.summary);

	// Auto-refresh analytics live when booking/notification events arrive over Socket.IO
	$effect(() => {
		let timer: ReturnType<typeof setTimeout> | null = null;
		const scheduleRefresh = () => {
			if (timer) clearTimeout(timer);
			timer = setTimeout(() => {
				void invalidateAll();
			}, 300);
		};

		const offBooking = realtime.on('booking:updated', scheduleRefresh);
		const offNotif = realtime.on('notification:new', scheduleRefresh);

		return () => {
			if (timer) clearTimeout(timer);
			offBooking();
			offNotif();
		};
	});

	function navigateFilters(
		nextRange: AnalyticsRange,
		nextScope: AnalyticsScope,
		nextUniversity: string | null = summary.university
	) {
		const params = new URLSearchParams({ range: nextRange, scope: nextScope });
		if (nextUniversity) params.set('university', nextUniversity);
		void goto(`/analytics?${params.toString()}`, { keepFocus: true, noScroll: true });
	}

	function exportHref(dataset: 'summary' | 'rides' | 'bookings'): string {
		const params = new URLSearchParams({
			range: summary.range,
			scope: summary.scope,
			dataset
		});
		if (summary.university) params.set('university', summary.university);
		return `/api/analytics/export?${params.toString()}`;
	}

	function formatDelta(value: number | null | undefined, suffix: '%' | 'pp'): string | null {
		if (value === null || value === undefined) return null;
		const sign = value > 0 ? '+' : '';
		return `${sign}${value}${suffix}`;
	}

	function deltaClass(value: number | null | undefined): string {
		if (value === null || value === undefined || value === 0) {
			return 'text-slate-500 dark:text-neutral-400';
		}
		return value > 0
			? 'text-emerald-600 dark:text-emerald-400'
			: 'text-rose-600 dark:text-rose-400';
	}

	let maxDailyValue = $derived(
		Math.max(1, ...summary.timeSeries.map((pt) => Math.max(pt.rides, pt.bookings)))
	);

	let maxPeakRides = $derived(Math.max(1, ...summary.peakHours.map((p) => p.rides)));

	let statusSegments = $derived.by(() => {
		const total = summary.totalBookings;
		const pct = (n: number) => (total > 0 ? Math.round((n / total) * 1000) / 10 : 0);
		return [
			{
				key: 'accepted',
				label: m.analytics_status_accepted(),
				count: summary.acceptedBookings,
				pct: pct(summary.acceptedBookings),
				barClass: 'bg-emerald-500',
				dotClass: 'bg-emerald-500'
			},
			{
				key: 'pending',
				label: m.analytics_status_pending(),
				count: summary.pendingBookings,
				pct: pct(summary.pendingBookings),
				barClass: 'bg-amber-500',
				dotClass: 'bg-amber-500'
			},
			{
				key: 'rejected',
				label: m.analytics_status_rejected(),
				count: summary.rejectedBookings,
				pct: pct(summary.rejectedBookings),
				barClass: 'bg-rose-500',
				dotClass: 'bg-rose-500'
			},
			{
				key: 'cancelled',
				label: m.analytics_status_cancelled(),
				count: summary.cancelledBookings,
				pct: pct(summary.cancelledBookings),
				barClass: 'bg-slate-400 dark:bg-neutral-600',
				dotClass: 'bg-slate-400 dark:bg-neutral-600'
			}
		];
	});

	function shortDate(isoDay: string): string {
		const parts = isoDay.split('-');
		if (parts.length !== 3) return isoDay;
		return `${parts[2]}/${parts[1]}`;
	}
</script>

<svelte:head>
	<title>{m.analytics_title()} — StudentCarpool</title>
</svelte:head>

<div class="space-y-6 transition-opacity {navigating.to ? 'opacity-60' : 'opacity-100'}">
	<!-- Header & Controls -->
	<div class="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
		<div>
			<h1 class="text-2xl font-bold text-slate-900 dark:text-neutral-50">{m.analytics_title()}</h1>
			<p class="text-xs text-slate-500 dark:text-neutral-400 mt-1">{m.analytics_subtitle()}</p>
		</div>

		<div class="no-print flex flex-wrap items-center gap-2 min-w-0">
			<!-- University filter -->
			{#if summary.availableUniversities.length > 0}
				<select
					aria-label={m.analytics_uni_col_name()}
					value={summary.university ?? ''}
					onchange={(e) =>
						navigateFilters(summary.range, summary.scope, e.currentTarget.value || null)}
					class="w-full sm:w-auto sm:max-w-[240px] min-w-0 truncate rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-black px-3 py-1.5 text-base sm:text-xs font-medium text-slate-700 dark:text-neutral-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
				>
					<option value="">{m.analytics_all_universities()}</option>
					{#each summary.availableUniversities as uni (uni)}
						<option value={uni}>{uni}</option>
					{/each}
				</select>
			{/if}

			<!-- Scope toggle -->
			<div class="flex items-center gap-1 bg-slate-100 dark:bg-neutral-900 p-1 rounded-lg text-xs font-semibold text-slate-600 dark:text-neutral-400 max-w-full overflow-x-auto">
				<button
					type="button"
					aria-pressed={summary.scope === 'platform'}
					onclick={() => navigateFilters(summary.range, 'platform')}
					class="px-3 py-1.5 rounded-md whitespace-nowrap transition-colors {summary.scope === 'platform'
						? 'bg-white dark:bg-neutral-950 text-slate-900 dark:text-neutral-50 shadow-sm'
						: 'hover:text-slate-900 dark:hover:text-white'}"
				>
					{m.analytics_scope_platform()}
				</button>
				<button
					type="button"
					aria-pressed={summary.scope === 'mine'}
					onclick={() => navigateFilters(summary.range, 'mine')}
					class="px-3 py-1.5 rounded-md whitespace-nowrap transition-colors {summary.scope === 'mine'
						? 'bg-white dark:bg-neutral-950 text-slate-900 dark:text-neutral-50 shadow-sm'
						: 'hover:text-slate-900 dark:hover:text-white'}"
				>
					{m.analytics_scope_mine()}
				</button>
			</div>

			<!-- Range selector -->
			<div class="flex items-center gap-1 bg-slate-100 dark:bg-neutral-900 p-1 rounded-lg text-xs font-semibold text-slate-600 dark:text-neutral-400 max-w-full overflow-x-auto">
				{#each [
					{ id: '7d', label: m.analytics_range_7d() },
					{ id: '30d', label: m.analytics_range_30d() },
					{ id: '90d', label: m.analytics_range_90d() },
					{ id: 'all', label: m.analytics_range_all() }
				] as r (r.id)}
					<button
						type="button"
						aria-pressed={summary.range === r.id}
						onclick={() => navigateFilters(r.id as AnalyticsRange, summary.scope)}
						class="px-2 sm:px-2.5 py-1.5 rounded-md whitespace-nowrap shrink-0 transition-colors {summary.range === r.id
							? 'bg-white dark:bg-neutral-950 text-slate-900 dark:text-neutral-50 shadow-sm'
							: 'hover:text-slate-900 dark:hover:text-white'}"
					>
						{r.label}
					</button>
				{/each}
			</div>
		</div>
	</div>

	<!-- Export CSV & Print Bar -->
	<div class="no-print bg-white dark:bg-neutral-950 rounded-xl border border-slate-200 dark:border-neutral-800 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
		<span class="text-xs font-semibold text-slate-700 dark:text-neutral-300">
			{m.analytics_export_label()}
		</span>
		<div class="flex flex-wrap items-center gap-2">
			<a
				href={exportHref('summary')}
				download
				class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-neutral-700 bg-white dark:bg-black text-slate-700 dark:text-neutral-200 hover:bg-slate-50 dark:hover:bg-neutral-900 transition-colors"
			>
				<Download class="h-3.5 w-3.5" aria-hidden="true" />
				{m.analytics_export_summary()} (.csv)
			</a>
			<a
				href={exportHref('rides')}
				download
				class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-neutral-700 bg-white dark:bg-black text-slate-700 dark:text-neutral-200 hover:bg-slate-50 dark:hover:bg-neutral-900 transition-colors"
			>
				<Download class="h-3.5 w-3.5" aria-hidden="true" />
				{m.analytics_export_rides()} (.csv)
			</a>
			<a
				href={exportHref('bookings')}
				download
				class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-neutral-700 bg-white dark:bg-black text-slate-700 dark:text-neutral-200 hover:bg-slate-50 dark:hover:bg-neutral-900 transition-colors"
			>
				<Download class="h-3.5 w-3.5" aria-hidden="true" />
				{m.analytics_export_bookings()} (.csv)
			</a>
			<button
				type="button"
				onclick={() => window.print()}
				class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 transition-colors"
			>
				<Printer class="h-3.5 w-3.5" aria-hidden="true" />
				{m.analytics_print_pdf()}
			</button>
		</div>
	</div>

	<!-- KPI Grid -->
	<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 tabular-nums">
		<div class="bg-white dark:bg-neutral-950 rounded-xl border border-slate-200 dark:border-neutral-800 p-4 sm:p-5 shadow-sm">
			<p class="text-xs font-medium text-slate-500 dark:text-neutral-400">{m.analytics_kpi_rides()}</p>
			<div class="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 mt-1">
				<p class="text-2xl font-bold text-slate-900 dark:text-neutral-50">{summary.totalRides}</p>
				{#if formatDelta(summary.deltas?.ridesPct, '%')}
					<span class="text-[11px] font-semibold {deltaClass(summary.deltas?.ridesPct)}">
						{formatDelta(summary.deltas?.ridesPct, '%')} {m.analytics_vs_prev()}
					</span>
				{/if}
			</div>
			<p class="text-[11px] text-slate-500 dark:text-neutral-400 mt-1.5">
				{m.analytics_kpi_rides_sub({ open: String(summary.openRides), completed: String(summary.completedRides) })}
			</p>
		</div>

		<div class="bg-white dark:bg-neutral-950 rounded-xl border border-slate-200 dark:border-neutral-800 p-4 sm:p-5 shadow-sm">
			<p class="text-xs font-medium text-slate-500 dark:text-neutral-400">{m.analytics_kpi_occupancy()}</p>
			<div class="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 mt-1">
				<p class="text-2xl font-bold text-slate-900 dark:text-neutral-50">{summary.occupancyRatePct}%</p>
				{#if formatDelta(summary.deltas?.occupancyPts, 'pp')}
					<span class="text-[11px] font-semibold {deltaClass(summary.deltas?.occupancyPts)}">
						{formatDelta(summary.deltas?.occupancyPts, 'pp')}
					</span>
				{/if}
			</div>
			<p class="text-[11px] text-slate-500 dark:text-neutral-400 mt-1.5">
				{m.analytics_kpi_occupancy_sub({ accepted: String(summary.acceptedBookings), seats: String(summary.totalSeatsOffered) })}
			</p>
		</div>

		<div class="bg-white dark:bg-neutral-950 rounded-xl border border-slate-200 dark:border-neutral-800 p-4 sm:p-5 shadow-sm">
			<p class="text-xs font-medium text-slate-500 dark:text-neutral-400">{m.analytics_kpi_approval()}</p>
			<div class="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 mt-1">
				<p class="text-2xl font-bold text-slate-900 dark:text-neutral-50">{summary.approvalRatePct}%</p>
				{#if formatDelta(summary.deltas?.approvalPts, 'pp')}
					<span class="text-[11px] font-semibold {deltaClass(summary.deltas?.approvalPts)}">
						{formatDelta(summary.deltas?.approvalPts, 'pp')}
					</span>
				{/if}
			</div>
			<p class="text-[11px] text-slate-500 dark:text-neutral-400 mt-1.5">
				{m.analytics_kpi_approval_sub({ accepted: String(summary.acceptedBookings), pending: String(summary.pendingBookings) })}
			</p>
		</div>

		<div class="bg-white dark:bg-neutral-950 rounded-xl border border-slate-200 dark:border-neutral-800 p-4 sm:p-5 shadow-sm">
			<p class="text-xs font-medium text-slate-500 dark:text-neutral-400">{m.analytics_kpi_impact()}</p>
			<div class="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 mt-1">
				<p class="text-2xl font-bold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">{summary.estimatedCo2SavedKg} kg</p>
				{#if formatDelta(summary.deltas?.co2Pct, '%')}
					<span class="text-[11px] font-semibold {deltaClass(summary.deltas?.co2Pct)}">
						{formatDelta(summary.deltas?.co2Pct, '%')}
					</span>
				{/if}
			</div>
			<p class="text-[11px] text-slate-500 dark:text-neutral-400 mt-1.5">
				{m.analytics_kpi_impact_sub({ ron: String(summary.estimatedSharedCostRon), avg: String(summary.avgPricePerSeatRon) })}
			</p>
		</div>
	</div>

	<!-- Charts Row -->
	<div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
		<!-- Daily Activity SVG Bar Chart -->
		<section class="min-w-0 lg:col-span-2 bg-white dark:bg-neutral-950 rounded-xl border border-slate-200 dark:border-neutral-800 p-4 sm:p-5 shadow-sm">
			<div class="flex flex-wrap items-center justify-between gap-2 mb-4">
				<div>
					<h2 class="text-sm font-bold text-slate-900 dark:text-neutral-100">{m.analytics_chart_activity_title()}</h2>
					<p class="text-xs text-slate-500 dark:text-neutral-400">{m.analytics_chart_activity_sub()}</p>
				</div>
				<div class="flex items-center gap-3 text-[11px] text-slate-600 dark:text-neutral-400">
					<span class="inline-flex items-center gap-1.5">
						<span class="w-2.5 h-2.5 rounded-sm bg-blue-600"></span>
						{m.analytics_legend_rides()}
					</span>
					<span class="inline-flex items-center gap-1.5">
						<span class="w-2.5 h-2.5 rounded-sm bg-emerald-500"></span>
						{m.analytics_legend_bookings()}
					</span>
				</div>
			</div>

			{#if summary.timeSeries.length === 0}
				<div class="h-48 flex items-center justify-center text-xs text-slate-500 dark:text-neutral-400">
					{m.analytics_empty()}
				</div>
			{:else}
				{@const plotWidth = Math.max(420, summary.timeSeries.length * 36)}
				{@const axisOffset = 28}
				<div class="w-full overflow-x-auto pb-1">
					<svg
						viewBox="0 0 {plotWidth + axisOffset} 190"
						style="min-width: {Math.max(360, summary.timeSeries.length * 30)}px"
						class="w-full h-48"
						role="img"
						aria-label={m.analytics_chart_activity_title()}
					>
						{#each [0, 0.5, 1] as ratio}
							{@const y = 155 - ratio * 130}
							{@const tickVal = Math.round(maxDailyValue * ratio)}
							<text
								x="22"
								y={y + 3}
								text-anchor="end"
								class="fill-slate-500 dark:fill-neutral-400 text-[9px] tabular-nums"
							>
								{tickVal}
							</text>
							<line
								x1={axisOffset}
								x2={plotWidth + axisOffset}
								y1={y}
								y2={y}
								class="stroke-slate-200 dark:stroke-neutral-800"
								stroke-dasharray="3 3"
								stroke-width="1"
							/>
						{/each}

						{#each summary.timeSeries as pt, idx (pt.date)}
							{@const slotWidth = plotWidth / summary.timeSeries.length}
							{@const x = axisOffset + idx * slotWidth + slotWidth * 0.18}
							{@const barW = Math.max(6, Math.min(14, slotWidth * 0.28))}
							{@const rideH = (pt.rides / maxDailyValue) * 130}
							{@const bookH = (pt.bookings / maxDailyValue) * 130}
							<g class="transition-opacity hover:opacity-80">
								<title>
									{m.analytics_tooltip_day({
										date: pt.date,
										rides: String(pt.rides),
										bookings: String(pt.bookings),
										accepted: String(pt.accepted)
									})}
								</title>
								<rect
									x={x}
									y={155 - rideH}
									width={barW}
									height={Math.max(rideH, pt.rides > 0 ? 3 : 0)}
									rx="2"
									class="fill-blue-600"
								/>
								<rect
									x={x + barW + 3}
									y={155 - bookH}
									width={barW}
									height={Math.max(bookH, pt.bookings > 0 ? 3 : 0)}
									rx="2"
									class="fill-emerald-500"
								/>
								{#if summary.timeSeries.length <= 14 || idx % 2 === 0}
									<text
										x={x + barW + 1}
										y="175"
										text-anchor="middle"
										class="fill-slate-500 dark:fill-neutral-400 text-[9px]"
									>
										{shortDate(pt.date)}
									</text>
								{/if}
							</g>
						{/each}
					</svg>
				</div>
			{/if}
		</section>

		<!-- Booking Outcomes Breakdown -->
		<section class="bg-white dark:bg-neutral-950 rounded-xl border border-slate-200 dark:border-neutral-800 p-5 shadow-sm flex flex-col justify-between">
			<div>
				<h2 class="text-sm font-bold text-slate-900 dark:text-neutral-100">{m.analytics_chart_status_title()}</h2>
				<p class="text-xs text-slate-500 dark:text-neutral-400 mb-5">
					{summary.totalBookings === 1
						? m.analytics_chart_status_sub_one()
						: m.analytics_chart_status_sub({ total: String(summary.totalBookings) })}
				</p>

				{#if summary.totalBookings === 0}
					<p class="text-xs text-slate-500 dark:text-neutral-400 py-8 text-center">{m.analytics_empty()}</p>
				{:else}
					<div class="h-3 w-full rounded-full bg-slate-100 dark:bg-neutral-900 overflow-hidden flex mb-5">
						{#each statusSegments as seg (seg.key)}
							{#if seg.pct > 0}
								<div
									class={seg.barClass}
									style="width: {seg.pct}%"
									title="{seg.label}: {seg.count} ({seg.pct}%)"
								></div>
							{/if}
						{/each}
					</div>

					<div class="space-y-3">
						{#each statusSegments as seg (seg.key)}
							<div class="flex items-center justify-between text-xs">
								<span class="inline-flex items-center gap-2 text-slate-700 dark:text-neutral-300">
									<span class="w-2.5 h-2.5 rounded-full {seg.dotClass}"></span>
									{seg.label}
								</span>
								<span class="font-semibold tabular-nums text-slate-900 dark:text-neutral-100">
									{seg.count} <span class="font-normal text-slate-500 dark:text-neutral-400">({seg.pct}%)</span>
								</span>
							</div>
						{/each}
					</div>
				{/if}
			</div>
		</section>
	</div>

	<!-- Peak Departure Hours -->
	<section class="bg-white dark:bg-neutral-950 rounded-xl border border-slate-200 dark:border-neutral-800 p-5 shadow-sm">
		<div class="mb-4">
			<h2 class="text-sm font-bold text-slate-900 dark:text-neutral-100">{m.analytics_peak_title()}</h2>
			<p class="text-xs text-slate-500 dark:text-neutral-400">{m.analytics_peak_sub()}</p>
		</div>

		{#if summary.totalRides === 0}
			<p class="text-xs text-slate-500 dark:text-neutral-400 py-4 text-center">{m.analytics_empty()}</p>
		{:else}
			<div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
				{#each summary.peakHours as bucket (bucket.slot)}
					{@const pct = Math.round((bucket.rides / maxPeakRides) * 100)}
					<div class="rounded-lg border border-slate-100 dark:border-neutral-800 bg-slate-50/70 dark:bg-black p-3">
						<div class="flex items-center justify-between gap-1 text-xs mb-2">
							<span class="font-semibold text-slate-800 dark:text-neutral-200 whitespace-nowrap">{bucket.slot}</span>
							<span class="text-[11px] tabular-nums text-slate-500 dark:text-neutral-400 whitespace-nowrap">
								{bucket.rides === 1
									? m.analytics_peak_rides_one()
									: m.analytics_peak_rides_count({ count: String(bucket.rides) })}
							</span>
						</div>
						<div class="h-2 w-full rounded-full bg-slate-200 dark:bg-neutral-900 overflow-hidden">
							<div
								class="h-full rounded-full bg-blue-600 transition-all"
								style="width: {pct}%"
							></div>
						</div>
					</div>
				{/each}
			</div>
		{/if}
	</section>

	<!-- Ranked Tables Row -->
	<div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
		<!-- Top Universities -->
		<section class="min-w-0 bg-white dark:bg-neutral-950 rounded-xl border border-slate-200 dark:border-neutral-800 shadow-sm overflow-hidden">
			<div class="px-4 sm:px-5 py-4 border-b border-slate-100 dark:border-neutral-800">
				<h2 id="analytics-uni-table-title" class="text-sm font-bold text-slate-900 dark:text-neutral-100">{m.analytics_uni_title()}</h2>
			</div>
			{#if summary.topUniversities.length === 0}
				<div class="p-6 text-center text-xs text-slate-500 dark:text-neutral-400">{m.analytics_empty()}</div>
			{:else}
				<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
				<div tabindex="0" role="region" aria-labelledby="analytics-uni-table-title" class="overflow-x-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500/40">
					<table class="w-full min-w-[400px] text-left text-xs tabular-nums">
						<thead class="bg-slate-50 dark:bg-neutral-900 text-slate-500 dark:text-neutral-400">
							<tr>
								<th scope="col" class="px-3 sm:px-5 py-2.5 font-semibold whitespace-nowrap">{m.analytics_uni_col_name()}</th>
								<th scope="col" class="px-2.5 sm:px-3 py-2.5 font-semibold text-right whitespace-nowrap">{m.analytics_uni_col_rides()}</th>
								<th scope="col" class="px-2.5 sm:px-3 py-2.5 font-semibold text-right whitespace-nowrap">{m.analytics_uni_col_seats()}</th>
								<th scope="col" class="px-3 sm:px-5 py-2.5 font-semibold text-right whitespace-nowrap">{m.analytics_uni_col_occ()}</th>
							</tr>
						</thead>
						<tbody class="divide-y divide-slate-100 dark:divide-neutral-800">
							{#each summary.topUniversities as uni (uni.university)}
								<tr class="hover:bg-slate-50/70 dark:hover:bg-neutral-900/60">
									<td class="px-3 sm:px-5 py-3 font-medium text-slate-900 dark:text-neutral-100">{uni.university}</td>
									<td class="px-2.5 sm:px-3 py-3 text-right whitespace-nowrap text-slate-600 dark:text-neutral-300">{uni.rides}</td>
									<td class="px-2.5 sm:px-3 py-3 text-right whitespace-nowrap text-slate-600 dark:text-neutral-300">{uni.acceptedSeats}</td>
									<td class="px-3 sm:px-5 py-3 text-right whitespace-nowrap font-semibold text-slate-900 dark:text-neutral-100">{uni.occupancyPct}%</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/if}
		</section>

		<!-- Top Routes -->
		<section class="min-w-0 bg-white dark:bg-neutral-950 rounded-xl border border-slate-200 dark:border-neutral-800 shadow-sm overflow-hidden">
			<div class="px-4 sm:px-5 py-4 border-b border-slate-100 dark:border-neutral-800">
				<h2 id="analytics-routes-table-title" class="text-sm font-bold text-slate-900 dark:text-neutral-100">{m.analytics_routes_title()}</h2>
			</div>
			{#if summary.topRoutes.length === 0}
				<div class="p-6 text-center text-xs text-slate-500 dark:text-neutral-400">{m.analytics_empty()}</div>
			{:else}
				<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
				<div tabindex="0" role="region" aria-labelledby="analytics-routes-table-title" class="overflow-x-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500/40">
					<table class="w-full min-w-[400px] text-left text-xs tabular-nums">
						<thead class="bg-slate-50 dark:bg-neutral-900 text-slate-500 dark:text-neutral-400">
							<tr>
								<th scope="col" class="px-3 sm:px-5 py-2.5 font-semibold whitespace-nowrap">{m.analytics_routes_col_route()}</th>
								<th scope="col" class="px-2.5 sm:px-3 py-2.5 font-semibold text-right whitespace-nowrap">{m.analytics_routes_col_rides()}</th>
								<th scope="col" class="px-2.5 sm:px-3 py-2.5 font-semibold text-right whitespace-nowrap">{m.analytics_routes_col_seats()}</th>
								<th scope="col" class="px-3 sm:px-5 py-2.5 font-semibold text-right whitespace-nowrap">{m.analytics_routes_col_price()}</th>
							</tr>
						</thead>
						<tbody class="divide-y divide-slate-100 dark:divide-neutral-800">
							{#each summary.topRoutes as r (r.route)}
								<tr class="hover:bg-slate-50/70 dark:hover:bg-neutral-900/60">
									<td class="px-3 sm:px-5 py-3 font-medium text-slate-900 dark:text-neutral-100">
										<span class="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
											<span>{r.origin}</span>
											<ArrowRight class="h-3.5 w-3.5 text-slate-400 dark:text-neutral-500 shrink-0" aria-hidden="true" />
											<span>{r.destination}</span>
										</span>
									</td>
									<td class="px-2.5 sm:px-3 py-3 text-right whitespace-nowrap text-slate-600 dark:text-neutral-300">{r.rides}</td>
									<td class="px-2.5 sm:px-3 py-3 text-right whitespace-nowrap text-slate-600 dark:text-neutral-300">{r.acceptedSeats}</td>
									<td class="px-3 sm:px-5 py-3 text-right whitespace-nowrap font-semibold text-slate-900 dark:text-neutral-100">{r.avgPriceRon} RON</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/if}
		</section>
	</div>
</div>
