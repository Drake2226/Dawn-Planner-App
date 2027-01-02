<template>
  <div class="grocery-map-shell">
    <div ref="mapEl" class="grocery-map" :style="{ height }" role="application" aria-label="Interactive grocery store map"></div>
    <div class="grocery-map-overlay">
      <button type="button" class="grocery-map-btn" aria-label="Recenter map on search location" title="Recenter map" @click="recenter">
        <LocateFixed :size="16" /> Center
      </button>
      <button type="button" class="grocery-map-btn" aria-label="Fit all visible stores" title="Show all stores" :disabled="!stores.length" @click="fitStores">
        <Maximize2 :size="16" /> Fit stores
      </button>
    </div>
    <p v-if="!center" class="grocery-map-hint">Choose a location first. Map tiles need internet; cached store locations and manual coordinates work offline.</p>
    <p v-else-if="allowCenterClick" class="grocery-map-hint">Tap the map to move the search center, or select a store marker.</p>
  </div>
</template>

<script setup>
import { ref, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { LocateFixed, Maximize2 } from 'lucide-vue-next'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { MAP_ATTRIBUTION, MAP_TILE_URL } from 'src/services/LocationSearchService'
import { ESTABLISHMENT_META } from 'src/utils/shopping/constants'

const props = defineProps({
  center: { type: Object, default: null },
  stores: { type: Array, default: () => [] },
  selectedIds: { type: Array, default: () => [] },
  radiusMeters: { type: Number, default: 5000 },
  height: { type: String, default: '340px' },
  allowCenterClick: { type: Boolean, default: false },
  focusBranchId: { type: [Number, String], default: null }
})
const emit = defineEmits(['toggle-store', 'update:center'])

const mapEl = ref(null)
let map = null
let tileLayer = null
let centerMarker = null
let radiusCircle = null
let storesLayer = null
let lastCenterKey = ''
const markerById = new Map()

function hasCoords(lat, lng) {
  return lat !== null && lat !== undefined && lng !== null && lng !== undefined &&
    Number.isFinite(Number(lat)) && Number.isFinite(Number(lng)) &&
    Math.abs(Number(lat)) <= 90 && Math.abs(Number(lng)) <= 180
}

function centerCoords() {
  if (!props.center || !hasCoords(props.center.latitude, props.center.longitude)) return null
  return [Number(props.center.latitude), Number(props.center.longitude)]
}

function selectedSet() {
  return new Set((props.selectedIds || []).map(id => String(id)))
}

function categoryColor(key) {
  return ESTABLISHMENT_META[key]?.color || '#E3DEE2'
}

function markerInitial(store) {
  const key = store.category_key
  if (key === 'sm_supermarket') return 'SM'
  if (key === 'robinsons_supermarket') return 'R'
  if (key === 'puregold') return 'P'
  return String(store.name || 'G').trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase().slice(0, 2) || 'G'
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]))
}

function storeIcon(store, selected) {
  const color = categoryColor(store.category_key)
  const label = escapeHtml(markerInitial(store))
  return L.divIcon({
    className: 'grocery-marker-wrapper',
    html: `<span class="grocery-marker-pin${selected ? ' grocery-marker-pin--selected' : ''}" style="background:${color}"><span class="grocery-marker-pin__label">${label}</span></span>`,
    iconSize: [34, 34],
    iconAnchor: [17, 17],
    popupAnchor: [0, -16]
  })
}

function priceAvailabilityText(store) {
  const status = store.price_sync_status || 'unavailable'
  if (status === 'live') return 'Live retailer price feed available'
  if (status === 'available') return 'Price source available'
  if (status === 'community_only') return 'Community/manual observations only (not live retailer feed)'
  if (status === 'reference_only') return 'Reference data only (not branch price)'
  return 'No authorized price source configured — price unavailable unless observed later'
}

function createPopup(store) {
  const selected = selectedSet().has(String(store.id))
  const root = document.createElement('div')
  root.className = 'grocery-popup'
  const title = document.createElement('strong')
  title.textContent = store.name || 'Grocery store'
  root.appendChild(title)
  const meta = document.createElement('p')
  meta.className = 'grocery-popup__meta'
  meta.textContent = `${ESTABLISHMENT_META[store.category_key]?.label || 'Other Grocery Stores'}${store.branch_name ? ` · ${store.branch_name}` : ''}`
  root.appendChild(meta)
  const rows = []
  if (store.address) rows.push(['Address', store.address])
  if (store.distance_km !== null && store.distance_km !== undefined) rows.push(['Distance', `${Number(store.distance_km).toFixed(1)} km (straight-line)`])
  if (store.opening_hours) rows.push(['Hours', `${store.opening_hours}${store.opening_hours_source ? ` (${store.opening_hours_source})` : ''}`])
  rows.push(['Pricing', priceAvailabilityText(store)])
  if (store.last_price_sync_at) rows.push(['Last price sync', String(store.last_price_sync_at).slice(0, 10)])
  if (store.address === '' && !store.opening_hours) rows.push(['Details', 'Some business details are not present in OpenStreetMap; nothing was guessed.'])
  for (const [label, value] of rows) {
    const line = document.createElement('p')
    line.className = 'grocery-popup__row'
    const strong = document.createElement('span')
    strong.className = 'grocery-popup__label'
    strong.textContent = `${label}: `
    line.appendChild(strong)
    line.appendChild(document.createTextNode(value))
    root.appendChild(line)
  }
  const button = document.createElement('button')
  button.type = 'button'
  button.className = `grocery-popup__select${selected ? ' is-selected' : ''}`
  button.textContent = selected ? 'Selected ✓ (tap to deselect)' : 'Select This Store'
  button.addEventListener('click', () => emit('toggle-store', store))
  root.appendChild(button)
  return root
}

function addStoreMarker(store) {
  if (!hasCoords(store.latitude, store.longitude)) return
  const selected = selectedSet().has(String(store.id))
  const marker = L.marker([Number(store.latitude), Number(store.longitude)], {
    icon: storeIcon(store, selected),
    zIndexOffset: selected ? 500 : 0
  })
  marker.bindPopup(createPopup(store), { minWidth: 220, maxWidth: 280 })
  marker.on('click', () => marker.openPopup())
  marker.addTo(storesLayer)
  markerById.set(String(store.id), marker)
}

function addClusterMarker(group) {
  const lat = group.reduce((sum, store) => sum + Number(store.latitude), 0) / group.length
  const lng = group.reduce((sum, store) => sum + Number(store.longitude), 0) / group.length
  const icon = L.divIcon({
    className: 'grocery-marker-wrapper',
    html: `<span class="grocery-cluster-pin">${group.length}</span>`,
    iconSize: [38, 38],
    iconAnchor: [19, 19]
  })
  const marker = L.marker([lat, lng], { icon })
  marker.on('click', () => {
    const bounds = L.latLngBounds(group.map(store => [Number(store.latitude), Number(store.longitude)]))
    try {
      map.fitBounds(bounds.pad(0.25), { maxZoom: 16 })
    } catch {
      map.setView([lat, lng], Math.min(17, map.getZoom() + 2))
    }
  })
  marker.addTo(storesLayer)
}

function renderStores() {
  if (!map || !storesLayer) return
  storesLayer.clearLayers()
  markerById.clear()
  const stores = (props.stores || []).filter(store => hasCoords(store.latitude, store.longitude))
  const selected = selectedSet()
  const zoom = map.getZoom()
  const cell = zoom >= 15 ? 0 : zoom >= 13 ? 0.012 : zoom >= 11 ? 0.03 : 0.08
  const grouped = new Map()
  // Selected stores always render individually so selection state is obvious.
  for (const store of stores) {
    if (selected.has(String(store.id))) {
      addStoreMarker(store)
      continue
    }
    const key = cell > 0
      ? `${Math.floor(Number(store.latitude) / cell)}:${Math.floor(Number(store.longitude) / cell)}`
      : `single:${store.id}`
    if (!grouped.has(key)) grouped.set(key, [])
    grouped.get(key).push(store)
  }
  for (const group of grouped.values()) {
    if (group.length === 1) addStoreMarker(group[0])
    else addClusterMarker(group)
  }
  if (props.focusBranchId !== null && props.focusBranchId !== undefined) focusStore(props.focusBranchId)
}

function upsertCenter() {
  if (!map) return
  const coords = centerCoords()
  if (!coords) {
    if (centerMarker) { map.removeLayer(centerMarker); centerMarker = null }
    if (radiusCircle) { map.removeLayer(radiusCircle); radiusCircle = null }
    lastCenterKey = ''
    return
  }
  if (!centerMarker) {
    centerMarker = L.circleMarker(coords, {
      radius: 8, color: '#a97862', weight: 3, fillColor: '#f1d9cb', fillOpacity: 0.95
    }).addTo(map)
    radiusCircle = L.circle(coords, {
      radius: Math.max(100, Number(props.radiusMeters) || 5000),
      color: '#a97862', weight: 1.5, fillColor: '#a97862', fillOpacity: 0.08, dashArray: '5 6'
    }).addTo(map)
  } else {
    centerMarker.setLatLng(coords)
    radiusCircle.setLatLng(coords)
    radiusCircle.setRadius(Math.max(100, Number(props.radiusMeters) || 5000))
  }
  const key = `${coords[0].toFixed(5)},${coords[1].toFixed(5)}`
  if (key !== lastCenterKey) {
    lastCenterKey = key
    map.setView(coords, Math.max(map.getZoom(), 12))
  }
}

function recenter() {
  if (!map) return
  const coords = centerCoords()
  if (coords) map.setView(coords, Math.max(map.getZoom(), 13))
  else map.setView([12.8797, 121.774], 5)
}

function fitStores() {
  if (!map) return
  const stores = (props.stores || []).filter(store => hasCoords(store.latitude, store.longitude))
  if (!stores.length) return
  const bounds = L.latLngBounds(stores.map(store => [Number(store.latitude), Number(store.longitude)]))
  if (centerCoords()) bounds.extend(centerCoords())
  try {
    map.fitBounds(bounds.pad(0.2), { maxZoom: 15 })
  } catch {
    // Ignore invalid bounds.
  }
}

function focusStore(id) {
  if (!map) return
  const marker = markerById.get(String(id))
  if (!marker) return
  map.panTo(marker.getLatLng())
  marker.openPopup()
}

function handleMapClick(event) {
  if (!props.allowCenterClick) return
  const latitude = Math.round(event.latlng.lat * 1000000) / 1000000
  const longitude = Math.round(event.latlng.lng * 1000000) / 1000000
  emit('update:center', { latitude, longitude, label: `Map pin (${latitude.toFixed(4)}, ${longitude.toFixed(4)})`, source: 'map' })
}

function onZoomEnd() {
  renderStores()
}

onMounted(async () => {
  if (!mapEl.value) return
  try {
    const coords = centerCoords()
    map = L.map(mapEl.value, {
      zoomControl: true,
      attributionControl: true,
      worldCopyJump: true
    }).setView(coords || [12.8797, 121.774], coords ? 13 : 5)
    tileLayer = L.tileLayer(MAP_TILE_URL, { attribution: MAP_ATTRIBUTION, maxZoom: 19 }).addTo(map)
    storesLayer = L.layerGroup().addTo(map)
    map.on('click', handleMapClick)
    map.on('zoomend', onZoomEnd)
    upsertCenter()
    renderStores()
    await nextTick()
    setTimeout(() => {
      try { map?.invalidateSize() } catch { /* ignore */ }
    }, 160)
  } catch (error) {
    console.warn('[Dawn Planner] Grocery map could not be initialized:', error)
  }
})

watch(() => [props.center?.latitude, props.center?.longitude], () => {
  upsertCenter()
})

watch(() => props.radiusMeters, radius => {
  if (radiusCircle) radiusCircle.setRadius(Math.max(100, Number(radius) || 5000))
})

watch(() => props.stores, () => {
  renderStores()
}, { deep: true })

watch(() => props.selectedIds, () => {
  renderStores()
}, { deep: true })

watch(() => props.focusBranchId, id => {
  if (id !== null && id !== undefined) nextTick(() => focusStore(id))
})

watch(() => props.allowCenterClick, () => {})

onBeforeUnmount(() => {
  markerById.clear()
  if (map) {
    try {
      map.off('click', handleMapClick)
      map.off('zoomend', onZoomEnd)
      map.remove()
    } catch {
      // Map already disposed.
    }
  }
  map = null
  tileLayer = null
  centerMarker = null
  radiusCircle = null
  storesLayer = null
})
</script>

<style>
.grocer-map-shell,
.grocery-map-shell {
  position: relative;
  border-radius: 20px;
  overflow: hidden;
  background: var(--surface-muted);
  box-shadow: var(--clay-inset);
}
.grocery-map {
  width: 100%;
  min-height: 240px;
  z-index: 0;
}
.grocery-map-overlay {
  position: absolute;
  top: 10px;
  right: 10px;
  z-index: 500;
  display: flex;
  gap: 6px;
}
.grocery-map-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  border: 0;
  border-radius: 999px;
  padding: 6px 10px;
  font: inherit;
  font-size: 0.68rem;
  font-weight: 800;
  color: var(--text);
  background: color-mix(in srgb, var(--surface) 92%, transparent);
  box-shadow: var(--clay-shadow-sm);
  cursor: pointer;
}
.grocery-map-btn:disabled {
  opacity: 0.55;
}
.grocery-map-hint {
  margin: 0;
  padding: 7px 11px;
  font-size: 0.68rem;
  line-height: 1.4;
  color: var(--text-soft);
  background: var(--surface);
}
.grocery-marker-wrapper {
  background: transparent;
  border: 0;
}
.grocery-marker-pin,
.grocery-cluster-pin {
  width: 34px;
  height: 34px;
  border-radius: 50% 50% 50% 6px;
  transform: rotate(-45deg);
  display: grid;
  place-items: center;
  color: #45434a;
  font-size: 0.64rem;
  font-weight: 900;
  border: 2px solid rgba(255, 255, 255, 0.85);
  box-shadow: 0 3px 8px rgba(60, 40, 30, 0.28);
}
.grocery-marker-pin__label {
  transform: rotate(45deg);
  display: block;
  line-height: 1;
}
.grocery-marker-pin {
  line-height: 1;
  text-indent: 0;
}
.grocery-marker-pin--selected {
  border-color: #8f614e;
  box-shadow: 0 0 0 4px rgba(169, 120, 98, 0.35), 0 3px 10px rgba(60, 40, 30, 0.35);
  z-index: 999;
}
.grocery-cluster-pin {
  background: var(--lavender);
  border-radius: 50%;
  transform: none;
  font-size: 0.72rem;
  color: var(--tone-ink, #45434a);
}
.grocery-popup {
  font-family: inherit;
  color: #45434a;
  min-width: 200px;
}
.grocery-popup strong {
  display: block;
  font-size: 0.86rem;
  line-height: 1.3;
  margin-bottom: 2px;
}
.grocery-popup__meta {
  margin: 0 0 6px;
  font-size: 0.68rem;
  font-weight: 700;
  color: #88818a;
}
.grocery-popup__row {
  margin: 3px 0;
  font-size: 0.7rem;
  line-height: 1.4;
}
.grocery-popup__label {
  font-weight: 800;
}
.grocery-popup__select {
  margin-top: 8px;
  width: 100%;
  border: 0;
  border-radius: 12px;
  padding: 7px 10px;
  font: inherit;
  font-size: 0.72rem;
  font-weight: 800;
  color: #fffdf9;
  background: #8f614e;
  cursor: pointer;
}
.grocery-popup__select.is-selected {
  background: #2f7a59;
}
</style>
