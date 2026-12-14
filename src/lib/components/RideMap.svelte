<script lang="ts">
	import { onMount } from 'svelte';
	import type { Map as LeafletMap, LayerGroup } from 'leaflet';
	import 'leaflet/dist/leaflet.css';
	import type { Coordinates } from '$lib/domain/geo';

	interface Props {
		markers?: (Coordinates & { label: string })[];
		selected?: Coordinates | null;
		radiusKm?: number;
		onpick: (point: Coordinates) => void;
	}

	let { markers = [], selected = null, radiusKm, onpick }: Props = $props();

	const BUCHAREST: [number, number] = [44.4355, 26.1006];

	let container: HTMLDivElement;
	let leaflet = $state<typeof import('leaflet') | null>(null);
	let map: LeafletMap;
	let layer: LayerGroup;

	onMount(() => {
		let destroyed = false;
		let resizeObserver: ResizeObserver | undefined;

		void import('leaflet').then((L) => {
			if (destroyed) return;
			map = L.map(container).setView(selected ? [selected.lat, selected.lng] : BUCHAREST, 12);
			L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
				maxZoom: 19,
				attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
			}).addTo(map);
			layer = L.layerGroup().addTo(map);
			map.on('click', (e) => {
				const { lat, lng } = e.latlng.wrap();
				onpick({ lat, lng });
			});
			resizeObserver = new ResizeObserver(() => map.invalidateSize());
			resizeObserver.observe(container);
			leaflet = L;
		});

		return () => {
			destroyed = true;
			resizeObserver?.disconnect();
			map?.remove();
		};
	});

	$effect(() => {
		if (!leaflet) return;
		layer.clearLayers();

		for (const marker of markers) {
			const popup = document.createElement('span');
			popup.textContent = marker.label;
			leaflet
				.circleMarker([marker.lat, marker.lng], { radius: 8, color: '#2563eb', fillOpacity: 0.7 })
				.bindPopup(popup)
				.addTo(layer);
		}

		if (selected) {
			const center: [number, number] = [selected.lat, selected.lng];
			leaflet.circleMarker(center, { radius: 7, color: '#e11d48', fillOpacity: 1 }).addTo(layer);
			if (radiusKm) {
				leaflet.circle(center, { radius: radiusKm * 1000, color: '#e11d48' }).addTo(layer);
			}
		}
	});
</script>

<div
	bind:this={container}
	class="relative z-0 h-64 w-full rounded-lg border border-slate-200 dark:border-neutral-700"
></div>