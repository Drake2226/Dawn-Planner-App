<template>
  <div class="nearby-panel stack-sm">
    <ClayCard padding="sm">
      <div class="row-between" style="gap: 8px; flex-wrap: wrap; margin-bottom: 8px">
        <div class="grow" style="min-width: 0">
          <p class="eyebrow">Shopping location</p>
          <p class="strong" style="font-size: 0.86rem; line-height: 1.35">{{ location ? location.label || 'Selected location' : 'No location selected yet' }}</p>
          <p v-if="location" class="tiny">{{ Number(location.latitude).toFixed(4) }}, {{ Number(location.longitude).toFixed(4) }} · radius {{ radiusKm }} km · source: {{ location.source || 'selected' }}</p>
        </div>
        <button type="button" class="btn btn-primary btn-sm" :disabled="locating" @click="useDeviceLocation">
          <LoaderCircle v-if="locating" :size="14" class="spin" />
          <LocateFixed v-else :size="14" />
          {{ locating ? 'Locating…' : 'Use my location' }}
        </button>
      </div>
      <p class="tiny" style="line-height: 1.45; margin-bottom: 8px">
        Location permission is requested only when you tap Use my location. If permission is denied or you are offline, search for a place, enter coordinates, or tap the map to choose a center.
      </p>

      <div class="nearby-search-row">
        <label class="field" style="margin: 0; flex: 1; min-width: 150px">
          <span class="sr-only">Search city or address</span>
          <input v-model.trim="placeQuery" class="field-input" type="search" placeholder="Search city, barangay or address…" aria-label="Search location" @keydown.enter.prevent="searchPlace" />
        </label>
        <button type="button" class="btn btn-soft btn-sm" :disabled="searching || placeQuery.length < 2" @click="searchPlace">
          <LoaderCircle v-if="searching" :size="14" class="spin" />
          <Search v-else :size="14" /> Search place
        </button>
      </div>
      <div v-if="placeResults.length" class="nearby-result-list">
        <button v-for="(place, index) in placeResults" :key="index" type="button" class="nearby-result" @click="pickPlace(place)">
          <MapPin :size="14" />
          <span class="grow">{{ place.address || place.label || place.name }}</span>
        </button>
      </div>
      <p v-if="locationError" class="form-error" role="alert" style="margin: 8px 0 0">
        <CircleAlert :size="15" style="flex-shrink: 0; margin-top: 1px" />
        <span>{{ locationError }}</span>
      </p>

      <div class="nearby-manual-grid">
        <label class="field" style="margin: 0">
          <span class="field-label">Latitude</span>
          <input v-model.trim="manualLat" class="field-input" type="number" inputmode="decimal" step="0.000001" placeholder="14.6091" />
        </label>
        <label class="field" style="margin: 0">
          <span class="field-label">Longitude</span>
          <input v-model.trim="manualLng" class="field-input" type="number" inputmode="decimal" step="0.000001" placeholder="120.9822" />
        </label>
        <label class="field" style="margin: 0">
          <span class="field-label">Label (optional)</span>
          <input v-model.trim="manualLabel" class="field-input" type="text" maxlength="120" placeholder="e.g. Home / Makati" />
        </label>
        <button type="button" class="btn btn-soft btn-sm nearby-manual-btn" @click="useManual">Use coordinates</button>
      </div>

      <div class="nearby-radius-row">
        <label class="field" style="margin: 0; flex: 1; min-width: 130px">
          <span class="field-label">Search radius</span>
          <select v-model="radiusSelect" class="field-select" aria-label="Search radius" @change="onRadiusPreset">
            <option value="5000">5 km</option>
            <option value="10000">10 km</option>
            <option value="20000">20 km</option>
            <option value="50000">50 km</option>
            <option value="custom">Custom radius</option>
          </select>
        </label>
        <label v-if="radiusSelect === 'custom'" class="field" style="margin: 0; flex: 1; min-width: 130px">
          <span class="field-label">Custom radius (km, up to 50)</span>
          <input v-model.trim="customRadiusKm" class="field-input" type="number" inputmode="decimal" min="0.5" max="50" step="0.5" @change="applyCustomRadius" />
        </label>
        <label class="nearby-map-toggle">
          <input v-model="allowMapClick" type="checkbox" />
          <span class="tiny">Tap map to move center</span>
        </label>
      </div>
    </ClayCard>

    <ClayCard padding="sm">
      <div class="row-between" style="gap: 8px; flex-wrap: wrap; margin-bottom: 8px">
        <div class="grow">
          <p class="eyebrow">Nearby grocery establishments</p>
          <p class="tiny" style="margin-top: 2px; line-height: 1.45">
            Discovered branches come from OpenStreetMap. Price availability is separate from discovery; missing prices are never invented.
          </p>
        </div>
        <button type="button" class="btn btn-soft btn-sm" :disabled="discovering || !location" @click="refreshNearby">
          <LoaderCircle v-if="discovering" :size="14" class="spin" />
          <RefreshCw v-else :size="14" />
          {{ discovering ? 'Discovering…' : 'Refresh nearby stores' }}
        </button>
      </div>
      <GroceryStoreSelector
        :stores="stores"
        :selected-ids="selectedIds"
        :center="location"
        :radius-meters="radiusMeters"
        :loading="loading || discovering"
        :provider-status="providerStatus"
        :allow-center-click="allowMapClick"
        @update:selected-ids="onSelectionChange"
        @update:center="onMapCenter"
        @refresh="refreshNearby"
      />
      <p v-if="cachedAt" class="tiny" style="margin-top: 7px; line-height: 1.4">
        <Clock3 :size="12" /> Results timestamp: {{ formatWhen(cachedAt) }}. Cached store data remains available offline with its original timestamp.
      </p>
    </ClayCard>
  </div>
</template>

<script setup>
import { ref, watch, onMounted, computed } from 'vue'
import {
  LocateFixed, LoaderCircle, Search, MapPin, CircleAlert, RefreshCw, Clock3
} from 'lucide-vue-next'
import ClayCard from 'src/components/ClayCard.vue'
import GroceryStoreSelector from './GroceryStoreSelector.vue'
import {
  discoverNearbyStores, getDeviceLocation, getSelectedBranches, listCachedStores,
  normalizeManualLocation, searchLocations, setSelectedBranches
} from 'src/services/shopping/groceryStoreService'
import { getSession, saveSessionRequirements } from 'src/services/shopping/shoppingPlanService'

const props = defineProps({
  sessionId: { type: [Number, String], required: true }
})
const emit = defineEmits(['selection-changed', 'location-changed'])

const location = ref(null)
const radiusMeters = ref(5000)
const radiusSelect = ref('5000')
const customRadiusKm = ref('15')
const stores = ref([])
const selectedIds = ref([])
const loading = ref(false)
const discovering = ref(false)
const locating = ref(false)
const loadError = ref('')
const locationError = ref('')
const providerStatus = ref(null)
const cachedAt = ref(null)
const allowMapClick = ref(true)
const placeQuery = ref('')
const placeResults = ref([])
const searching = ref(false)
const manualLat = ref('')
const manualLng = ref('')
const manualLabel = ref('')

const radiusKm = computed(() => Math.round((Number(radiusMeters.value) / 1000) * 10) / 10)

function isValidLocation(value) {
  return Boolean(value) &&
    Number.isFinite(Number(value.latitude)) && Number.isFinite(Number(value.longitude)) &&
    Math.abs(Number(value.latitude)) <= 90 && Math.abs(Number(value.longitude)) <= 180
}

function formatWhen(value) {
  if (!value) return ''
  try {
    const date = new Date(value)
    return `${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} · ${date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`
  } catch {
    return String(value)
  }
}

function syncManualFields(loc) {
  if (!loc) return
  manualLat.value = String(loc.latitude)
  manualLng.value = String(loc.longitude)
  manualLabel.value = loc.label || ''
}

async function loadInitial() {
  loadError.value = ''
  try {
    const session = await getSession(props.sessionId)
    if (isValidLocation(session?.location)) {
      location.value = session.location
      const storedRadius = Number(session.location.radiusMeters)
      radiusMeters.value = Number.isFinite(storedRadius) && storedRadius >= 500 ? Math.min(50000, storedRadius) : 5000
      syncManualFields(location.value)
    } else {
      location.value = null
    }
    const radius = Number(radiusMeters.value)
    radiusSelect.value = ['5000', '10000', '20000', '50000'].includes(String(radius)) ? String(radius) : 'custom'
    if (radiusSelect.value === 'custom') customRadiusKm.value = String(Math.round(radius / 100) / 10)
    const selected = await getSelectedBranches(props.sessionId)
    selectedIds.value = selected.map(branch => branch.id)
    emit('selection-changed', selected)
    await loadCached()
  } catch (error) {
    loadError.value = String(error?.message || 'Could not load store selection.')
  }
}

async function loadCached() {
  loading.value = true
  try {
    if (location.value) {
      const result = await discoverNearbyStores({
        latitude: location.value.latitude,
        longitude: location.value.longitude,
        radiusMeters: radiusMeters.value,
        refresh: false,
        locationLabel: location.value.label || ''
      })
      stores.value = result.stores
      providerStatus.value = result.providerStatus
      cachedAt.value = result.timestamp
    } else {
      stores.value = await listCachedStores()
      providerStatus.value = {
        key: 'cache', label: 'Cached branches', available: stores.value.length ? true : null,
        message: stores.value.length
          ? 'Showing cached store branches. Set a location and refresh to discover nearby stores and distances.'
          : 'No cached grocery branches yet. Set a location and refresh to discover nearby establishments.'
      }
      cachedAt.value = null
    }
  } catch (error) {
    providerStatus.value = { key: 'cache', available: false, message: String(error?.message || 'Could not read cached branches.') }
  } finally {
    loading.value = false
  }
}

async function discover(refresh = true) {
  if (!location.value) {
    locationError.value = 'Choose a location first (device location, place search, manual coordinates, or map tap).'
    return
  }
  discovering.value = true
  locationError.value = ''
  try {
    const result = await discoverNearbyStores({
      latitude: location.value.latitude,
      longitude: location.value.longitude,
      radiusMeters: radiusMeters.value,
      refresh,
      locationLabel: location.value.label || ''
    })
    stores.value = result.stores
    providerStatus.value = result.providerStatus
    cachedAt.value = result.timestamp
    emit('location-changed', { ...location.value, radiusMeters: radiusMeters.value })
  } catch (error) {
    providerStatus.value = { key: 'openstreetmap_overpass', available: false, message: String(error?.message || 'Store discovery failed.') }
  } finally {
    discovering.value = false
  }
}

async function persistLocation(loc, { refresh = true } = {}) {
  if (!isValidLocation(loc)) return
  const next = {
    latitude: Number(loc.latitude),
    longitude: Number(loc.longitude),
    label: String(loc.label || 'Selected location').slice(0, 240),
    source: loc.source || 'manual'
  }
  location.value = next
  syncManualFields(next)
  locationError.value = ''
  await saveSessionRequirements(props.sessionId, { location: { ...next, radiusMeters: radiusMeters.value } }).catch(() => {})
  emit('location-changed', { ...next, radiusMeters: radiusMeters.value })
  if (refresh) await discover(true)
  else await loadCached()
}

async function useDeviceLocation() {
  if (locating.value) return
  locating.value = true
  locationError.value = ''
  try {
    const pos = await getDeviceLocation()
    await persistLocation({ latitude: pos.latitude, longitude: pos.longitude, label: pos.label || 'Current location', source: 'device' }, { refresh: true })
  } catch (error) {
    locationError.value = String(error?.message || 'Location permission was denied or unavailable. Search for a place or enter coordinates manually.')
  } finally {
    locating.value = false
  }
}

async function searchPlace() {
  if (placeQuery.value.length < 2 || searching.value) return
  searching.value = true
  locationError.value = ''
  placeResults.value = []
  try {
    placeResults.value = await searchLocations(placeQuery.value, { limit: 6 })
    if (!placeResults.value.length) locationError.value = 'No matching places found. Try a nearby city/municipality or enter coordinates manually.'
  } catch (error) {
    locationError.value = String(error?.message || 'Place search failed. Check your connection or enter coordinates manually.')
  } finally {
    searching.value = false
  }
}

async function pickPlace(place) {
  placeResults.value = []
  placeQuery.value = ''
  await persistLocation({ latitude: place.latitude, longitude: place.longitude, label: place.address || place.label || place.name, source: 'nominatim' }, { refresh: true })
}

async function useManual() {
  try {
    const loc = normalizeManualLocation({
      latitude: manualLat.value,
      longitude: manualLng.value,
      label: manualLabel.value || 'Manual coordinates'
    })
    await persistLocation({ ...loc, source: 'manual' }, { refresh: true })
  } catch (error) {
    locationError.value = String(error?.message || 'Enter valid coordinates.')
  }
}

async function onMapCenter(center) {
  if (!isValidLocation(center)) return
  await persistLocation({ latitude: center.latitude, longitude: center.longitude, label: center.label || 'Map pin', source: 'map' }, { refresh: false })
}

async function refreshNearby() {
  if (!location.value) {
    locationError.value = 'Set a location first to discover nearby stores.'
    return
  }
  await discover(true)
}

async function onSelectionChange(ids) {
  try {
    const selected = await setSelectedBranches(props.sessionId, ids)
    selectedIds.value = selected.map(branch => branch.id)
    emit('selection-changed', selected)
  } catch (error) {
    loadError.value = String(error?.message || 'Could not save store selection.')
  }
}

async function onRadiusPreset() {
  if (radiusSelect.value === 'custom') {
    applyCustomRadius()
    return
  }
  radiusMeters.value = Number(radiusSelect.value)
  if (location.value) await persistLocation(location.value, { refresh: true })
}

async function applyCustomRadius() {
  const km = Number(customRadiusKm.value)
  if (!Number.isFinite(km) || km < 0.5 || km > 50) {
    locationError.value = 'Custom radius must be between 0.5 km and 50 km.'
    return
  }
  radiusMeters.value = Math.round(km * 1000)
  if (location.value) await persistLocation(location.value, { refresh: true })
}

watch(() => props.sessionId, () => loadInitial())
onMounted(loadInitial)
</script>

<style scoped>
.nearby-search-row {
  display: flex;
  gap: 7px;
  align-items: center;
  flex-wrap: wrap;
}
.nearby-result-list {
  margin-top: 7px;
  display: grid;
  gap: 5px;
}
.nearby-result {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  width: 100%;
  text-align: left;
  border: 0;
  border-radius: 12px;
  padding: 8px 9px;
  font: inherit;
  font-size: 0.73rem;
  line-height: 1.4;
  color: var(--text);
  background: var(--surface-muted);
  cursor: pointer;
}
.nearby-result svg {
  flex-shrink: 0;
  margin-top: 1px;
}
.nearby-manual-grid {
  margin-top: 10px;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  align-items: end;
}
.nearby-manual-grid .field:nth-child(3) {
  grid-column: 1 / -1;
}
.nearby-manual-btn {
  grid-column: 1 / -1;
  justify-self: start;
}
.nearby-radius-row {
  margin-top: 10px;
  display: flex;
  gap: 8px;
  align-items: flex-end;
  flex-wrap: wrap;
}
.nearby-map-toggle {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding-bottom: 7px;
  cursor: pointer;
}
.nearby-map-toggle input {
  accent-color: var(--mint-strong, #2f7a59);
}
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
</style>
