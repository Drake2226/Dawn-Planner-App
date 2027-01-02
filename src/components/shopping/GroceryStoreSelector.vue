<template>
  <div class="store-selector stack-sm">
    <div class="store-selector__toolbar">
      <label class="field" style="margin: 0; flex: 1; min-width: 170px">
        <span class="sr-only">Search stores</span>
        <input v-model.trim="search" class="field-input" type="search" placeholder="Search store or branch…" aria-label="Search stores" />
      </label>
      <label class="field" style="margin: 0; width: 140px">
        <span class="sr-only">Sort stores</span>
        <select v-model="sortBy" class="field-select" aria-label="Sort stores">
          <option value="distance">Sort: Distance</option>
          <option value="name">Sort: Name</option>
          <option value="category">Sort: Category</option>
        </select>
      </label>
    </div>
    <div class="chip-row">
      <button type="button" class="chip" :class="{ 'chip--active': categoryFilter === 'all' }" @click="categoryFilter = 'all'">All ({{ stores.length }})</button>
      <button
        v-for="cat in categories"
        :key="cat.key"
        type="button"
        class="chip"
        :class="{ 'chip--active': categoryFilter === cat.key }"
        @click="categoryFilter = cat.key"
      >
        {{ cat.label }} ({{ countForCategory(cat.key) }})
      </button>
    </div>
    <div class="store-selector__actions">
      <div class="row-center" style="gap: 6px; flex-wrap: wrap">
        <span class="badge" :class="selectedIds.length ? 'badge--mint' : 'badge--pastel'">{{ selectedIds.length }} {{ selectedIds.length === 1 ? 'store' : 'stores' }} selected</span>
        <span class="tiny">{{ visibleStores.length }} visible</span>
      </div>
      <div class="row-center" style="gap: 6px; flex-wrap: wrap">
        <button type="button" class="btn btn-soft btn-sm" :disabled="!visibleStores.length" @click="selectAllVisible">
          <CheckSquare :size="14" /> {{ allVisibleSelected ? 'Deselect visible' : 'Select all visible' }}
        </button>
        <button type="button" class="btn btn-ghost btn-sm" @click="$emit('refresh')">
          <RefreshCw :size="14" :class="{ spin: loading }" /> Refresh
        </button>
      </div>
    </div>
    <p v-if="providerStatus?.message" class="store-selector__status" role="status">
      <Info :size="14" />
      <span>{{ providerStatus.message }}</span>
    </p>

    <GroceryStoreMap
      :center="center"
      :stores="visibleStores"
      :selected-ids="selectedIds"
      :radius-meters="radiusMeters"
      :focus-branch-id="focusBranchId"
      :allow-center-click="allowCenterClick"
      height="300px"
      @toggle-store="toggleStore"
      @update:center="$emit('update:center', $event)"
    />

    <div v-if="loading" class="store-selector__loading">
      <div class="boot-spinner"></div>
      <p class="tiny">Discovering nearby grocery establishments…</p>
    </div>
    <div v-else-if="!stores.length" class="store-selector__empty">
      <p class="strong" style="font-size: 0.86rem">No grocery stores discovered yet</p>
      <p class="tiny" style="margin-top: 4px; line-height: 1.5">
        Choose a location and press Refresh to discover nearby Puregold, Robinsons Supermarket, SM Supermarket and other eligible grocery establishments from OpenStreetMap. Cached results may also appear when offline.
      </p>
    </div>
    <div v-else-if="!visibleStores.length" class="store-selector__empty">
      <p class="tiny">No stores match these filters. Try clearing the search or choosing another category.</p>
    </div>

    <template v-else>
      <section v-for="group in groupedStores" :key="group.key" class="store-group">
        <div class="store-group__head">
          <span class="store-group__dot" :style="{ background: group.color }"></span>
          <h3 class="store-group__title">{{ group.label }}</h3>
          <span class="tiny">{{ group.stores.length }}</span>
        </div>
        <div class="stack-sm">
          <article
            v-for="store in group.stores"
            :key="store.id"
            class="store-card"
            :class="{ 'store-card--selected': isSelected(store.id) }"
          >
            <div class="store-card__top">
              <span class="store-card__icon" :style="{ background: group.color }">{{ markerLabel(store) }}</span>
              <div class="grow" style="min-width: 0">
                <p class="store-card__name">{{ store.name }}</p>
                <p class="tiny store-card__branch">{{ store.branch_name || store.address || 'Branch name not available in source data' }}</p>
              </div>
              <label class="store-card__check" :aria-label="`Select ${store.name}`">
                <input type="checkbox" :checked="isSelected(store.id)" @change="toggleStore(store)" />
                <span class="sr-only">Select {{ store.name }}</span>
              </label>
            </div>
            <div class="store-card__details">
              <p v-if="store.address" class="tiny"><MapPin :size="12" /> {{ store.address }}</p>
              <p class="tiny">
                <Navigation :size="12" />
                {{ store.distance_km !== null && store.distance_km !== undefined ? `${Number(store.distance_km).toFixed(1)} km straight-line` : 'Distance unavailable — set a location to calculate' }}
              </p>
              <p class="tiny"><Clock3 :size="12" /> {{ store.opening_hours ? `${store.opening_hours} (${store.opening_hours_source || 'source noted'})` : 'Operating hours not available in source data' }}</p>
              <p class="tiny"><CircleDollarSign :size="12" /> {{ priceStatusText(store) }}</p>
              <p v-if="store.last_price_sync_at" class="tiny"><RefreshCw :size="12" /> Last price sync {{ String(store.last_price_sync_at).slice(0, 10) }}</p>
            </div>
            <div class="store-card__actions">
              <button type="button" class="btn btn-ghost btn-sm" @click="focusBranchId = store.id">
                <MapPin :size="14" /> View on map
              </button>
              <button type="button" class="btn btn-sm" :class="isSelected(store.id) ? 'btn-soft' : 'btn-ghost'" @click="toggleStore(store)">
                <component :is="isSelected(store.id) ? Check : Plus" :size="14" />
                {{ isSelected(store.id) ? 'Selected' : 'Select branch' }}
              </button>
            </div>
          </article>
        </div>
      </section>
      <div v-if="visibleStores.length > listLimit" class="store-selector__more">
        <button type="button" class="btn btn-soft btn-sm" @click="listLimit += 30">
          Show more stores ({{ visibleStores.length - listLimit }} remaining)
        </button>
        <span class="tiny">Showing {{ Math.min(listLimit, visibleStores.length) }} of {{ visibleStores.length }} list cards; the map shows all visible markers clustered.</span>
      </div>
    </template>
  </div>
</template>

<script setup>
import { ref, computed, watch } from 'vue'
import {
  CheckSquare, RefreshCw, Info, MapPin, Navigation, Clock3, CircleDollarSign, Check, Plus
} from 'lucide-vue-next'
import GroceryStoreMap from './GroceryStoreMap.vue'
import { ESTABLISHMENT_META, ESTABLISHMENT_KEYS } from 'src/utils/shopping/constants'

const props = defineProps({
  stores: { type: Array, default: () => [] },
  selectedIds: { type: Array, default: () => [] },
  center: { type: Object, default: null },
  radiusMeters: { type: Number, default: 5000 },
  loading: { type: Boolean, default: false },
  providerStatus: { type: Object, default: null },
  allowCenterClick: { type: Boolean, default: true }
})
const emit = defineEmits(['update:selectedIds', 'update:center', 'refresh'])

const search = ref('')
const sortBy = ref('distance')
const categoryFilter = ref('all')
const focusBranchId = ref(null)
const listLimit = ref(30)

const categories = ESTABLISHMENT_KEYS.map(key => ({ key, ...ESTABLISHMENT_META[key] }))
const selectedSet = computed(() => new Set((props.selectedIds || []).map(id => String(id))))

function isSelected(id) {
  return selectedSet.value.has(String(id))
}

function countForCategory(key) {
  return props.stores.filter(store => store.category_key === key).length
}

function markerLabel(store) {
  if (store.category_key === 'sm_supermarket') return 'SM'
  if (store.category_key === 'robinsons_supermarket') return 'R'
  if (store.category_key === 'puregold') return 'P'
  return String(store.name || 'G').slice(0, 2).toUpperCase()
}

function priceStatusText(store) {
  const status = store.price_sync_status || 'unavailable'
  if (status === 'live') return 'Live retailer pricing available'
  if (status === 'available') return 'Price source available'
  if (status === 'community_only') return 'Community/manual observations only'
  if (status === 'reference_only') return 'Reference data only (not branch price)'
  return 'Pricing unavailable — no authorized source configured'
}

const visibleStores = computed(() => {
  const term = search.value.toLowerCase()
  let rows = props.stores.filter(store => {
    if (categoryFilter.value !== 'all' && store.category_key !== categoryFilter.value) return false
    if (!term) return true
    return [store.name, store.branch_name, store.address, store.store_name].filter(Boolean).join(' ').toLowerCase().includes(term)
  })
  rows = rows.slice().sort((a, b) => {
    if (sortBy.value === 'name') return String(a.name).localeCompare(String(b.name))
    if (sortBy.value === 'category') return String(a.category_key).localeCompare(String(b.category_key)) || String(a.name).localeCompare(String(b.name))
    const left = a.distance_km === null || a.distance_km === undefined ? Infinity : a.distance_km
    const right = b.distance_km === null || b.distance_km === undefined ? Infinity : b.distance_km
    return left - right || String(a.name).localeCompare(String(b.name))
  })
  return rows
})

const groupedStores = computed(() => {
  const order = categoryFilter.value === 'all' ? ESTABLISHMENT_KEYS : [categoryFilter.value]
  const allowed = new Set(visibleStores.value.slice(0, listLimit.value).map(store => String(store.id)))
  return order
    .map(key => ({
      key,
      label: ESTABLISHMENT_META[key]?.label || key,
      color: ESTABLISHMENT_META[key]?.color || '#E3DEE2',
      stores: visibleStores.value.filter(store => store.category_key === key && allowed.has(String(store.id)))
    }))
    .filter(group => group.stores.length)
})

watch([search, sortBy, categoryFilter], () => { listLimit.value = 30 })

const allVisibleSelected = computed(() => visibleStores.value.length > 0 && visibleStores.value.every(store => isSelected(store.id)))

function emitSelection(ids) {
  emit('update:selectedIds', [...new Set(ids.map(Number))])
}

function toggleStore(store) {
  const id = Number(store.id)
  const current = new Set((props.selectedIds || []).map(Number))
  if (current.has(id)) current.delete(id)
  else current.add(id)
  emitSelection([...current])
}

function selectAllVisible() {
  const current = new Set((props.selectedIds || []).map(Number))
  if (allVisibleSelected.value) {
    for (const store of visibleStores.value) current.delete(Number(store.id))
  } else {
    for (const store of visibleStores.value) current.add(Number(store.id))
  }
  emitSelection([...current])
}
</script>

<style scoped>
.store-selector__toolbar {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  align-items: center;
}
.store-selector__actions {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.store-selector__status {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  font-size: 0.72rem;
  line-height: 1.45;
  color: var(--text-soft);
  background: var(--surface-muted);
  padding: 8px 10px;
  border-radius: 12px;
}
.store-selector__loading,
.store-selector__empty {
  display: grid;
  justify-items: center;
  gap: 8px;
  padding: 22px 12px;
  text-align: center;
  border-radius: 16px;
  background: var(--surface-muted);
}
.store-selector__more {
  display: grid;
  justify-items: center;
  gap: 4px;
  padding: 6px 0;
}
.store-group__head {
  display: flex;
  align-items: center;
  gap: 7px;
  margin: 2px 2px 7px;
}
.store-group__dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
}
.store-group__title {
  font-size: 0.82rem;
  font-weight: 800;
  margin: 0;
}
.store-card {
  border-radius: 18px;
  padding: 11px;
  background: var(--surface);
  box-shadow: var(--clay-shadow-sm);
}
.store-card--selected {
  box-shadow: var(--clay-shadow-sm), 0 0 0 2px var(--mint-strong);
}
.store-card__top {
  display: flex;
  align-items: flex-start;
  gap: 9px;
}
.store-card__icon {
  width: 34px;
  height: 34px;
  border-radius: 12px;
  display: grid;
  place-items: center;
  font-size: 0.66rem;
  font-weight: 900;
  color: var(--tone-ink, #45434a);
  flex-shrink: 0;
}
.store-card__name {
  font-size: 0.84rem;
  font-weight: 800;
  line-height: 1.3;
  overflow-wrap: anywhere;
}
.store-card__branch {
  margin-top: 2px;
  line-height: 1.4;
  overflow-wrap: anywhere;
}
.store-card__check {
  flex-shrink: 0;
  padding: 4px;
  cursor: pointer;
}
.store-card__check input {
  width: 18px;
  height: 18px;
  accent-color: var(--mint-strong);
}
.store-card__details {
  margin-top: 8px;
  display: grid;
  gap: 4px;
}
.store-card__details p {
  display: flex;
  align-items: flex-start;
  gap: 5px;
  line-height: 1.4;
  overflow-wrap: anywhere;
}
.store-card__details svg {
  flex-shrink: 0;
  margin-top: 2px;
}
.store-card__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
  margin-top: 9px;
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
