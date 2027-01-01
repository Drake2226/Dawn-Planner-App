<template>
  <ClaySheet
    :model-value="modelValue"
    :title="reminder ? 'Edit location reminder' : 'New location reminder'"
    subtitle="Get a gentle nudge when you arrive, leave or are near a place."
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <form id="location-reminder-form" class="stack-sm" novalidate @submit.prevent="save">
      <p v-if="error" class="form-error" role="alert">
        <CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" />
        <span>{{ error }}</span>
      </p>

      <label class="field">
        <span class="field-label">Reminder title</span>
        <input v-model.trim="form.title" class="field-input" type="text" maxlength="140" placeholder="e.g. Buy groceries" autocomplete="off" />
      </label>

      <label class="field">
        <span class="field-label">Reminder note (optional)</span>
        <textarea v-model.trim="form.body" class="field-textarea" style="min-height: 62px" maxlength="500" placeholder="What should the reminder say?"></textarea>
      </label>

      <div class="field-row">
        <label class="field">
          <span class="field-label">Trigger</span>
          <select v-model="form.trigger_type" class="field-select">
            <option value="arrive">When I arrive</option>
            <option value="depart">When I leave</option>
            <option value="nearby">When I am nearby</option>
          </select>
        </label>
        <label class="field">
          <span class="field-label">Cooldown (minutes)</span>
          <input v-model.number="form.cooldown_minutes" class="field-input" type="number" min="0" max="1440" step="5" />
        </label>
      </div>

      <label class="field">
        <span class="field-label">Saved place</span>
        <select class="field-select" :value="form.location_id || ''" @change="chooseSaved($event.target.value)">
          <option value="">Use a searched place, map pin or manual address</option>
          <option v-for="place in store.savedLocations" :key="place.id" :value="place.id">{{ place.name }} · {{ place.kind }}</option>
        </select>
      </label>

      <div class="field">
        <span class="field-label">Search for a place</span>
        <div class="row">
          <input
            v-model.trim="searchQuery"
            class="field-input grow"
            type="text"
            maxlength="160"
            placeholder="e.g. SM Supermarket, Quezon City"
            @keydown.enter.prevent="runSearch"
          />
          <button type="button" class="btn btn-soft btn-sm" :disabled="searching || searchQuery.trim().length < 2" @click="runSearch">
            <LoaderCircle v-if="searching" :size="15" class="spin" />
            <Search v-else :size="15" />
            Search
          </button>
        </div>
        <p v-if="searchError" class="field-hint" role="alert">{{ searchError }}</p>
        <div v-if="searchResults.length" class="result-list">
          <button
            v-for="(place, index) in searchResults"
            :key="`${place.latitude}:${place.longitude}:${index}`"
            type="button"
            class="result-row"
            @click="pickSearchResult(place)"
          >
            <strong>{{ place.name }}</strong>
            <span class="tiny">{{ place.address }}</span>
          </button>
        </div>
      </div>

      <div class="row">
        <button type="button" class="btn btn-soft btn-sm" :disabled="locating" @click="useCurrentLocation">
          <LoaderCircle v-if="locating" :size="15" class="spin" />
          <LocateFixed v-else :size="15" />
          Use my current location
        </button>
      </div>
      <p v-if="store.permission.background?.message" class="form-note">
        <Info :size="15" style="flex-shrink: 0; margin-top: 1px" />
        <span>{{ store.permission.background.message }}</span>
      </p>

      <LocationMapPicker
        :latitude="Number(form.latitude)"
        :longitude="Number(form.longitude)"
        :radius="Number(form.radius_m) || 150"
        @update:coordinates="onMapPick"
      />

      <label class="field">
        <span class="field-label">Location name</span>
        <input v-model.trim="form.location_name" class="field-input" type="text" maxlength="120" placeholder="Supermarket" />
      </label>
      <label class="field">
        <span class="field-label">Address</span>
        <input v-model.trim="form.address" class="field-input" type="text" maxlength="300" placeholder="Street, city" />
      </label>
      <div class="field-row">
        <label class="field">
          <span class="field-label">Latitude</span>
          <input v-model="form.latitude" class="field-input" type="number" step="0.000001" min="-90" max="90" placeholder="14.5995" />
        </label>
        <label class="field">
          <span class="field-label">Longitude</span>
          <input v-model="form.longitude" class="field-input" type="number" step="0.000001" min="-180" max="180" placeholder="120.9842" />
        </label>
      </div>
      <label class="field">
        <span class="field-label">Geofence radius (metres)</span>
        <input v-model.number="form.radius_m" class="field-input" type="number" min="20" max="10000" step="10" />
        <span class="field-hint">20–10,000 m. A larger radius works better for city blocks and weak GPS.</span>
      </label>

      <div class="switch-row">
        <div class="switch-copy">
          <span class="switch-title">Save this place for reuse</span>
          <span class="tiny">Keep it in your saved locations for future reminders.</span>
        </div>
        <button
          type="button"
          class="switch"
          role="switch"
          :aria-checked="Boolean(form.savePlace)"
          aria-label="Save this place"
          @click="form.savePlace = !form.savePlace"
        ></button>
      </div>
      <div v-if="form.savePlace" class="field-row">
        <label class="field">
          <span class="field-label">Place name</span>
          <input v-model.trim="form.placeName" class="field-input" type="text" maxlength="120" placeholder="Home, Work, Gym…" />
        </label>
        <label class="field">
          <span class="field-label">Place type</span>
          <select v-model="form.placeKind" class="field-select">
            <option v-for="kind in kinds" :key="kind.value" :value="kind.value">{{ kind.label }}</option>
          </select>
        </label>
      </div>

      <div v-if="reminder" class="switch-row">
        <div class="switch-copy">
          <span class="switch-title">Reminder enabled</span>
          <span class="tiny">Turn off to keep the reminder without triggering notifications.</span>
        </div>
        <button
          type="button"
          class="switch"
          role="switch"
          :aria-checked="Boolean(form.enabled)"
          aria-label="Reminder enabled"
          @click="form.enabled = !form.enabled"
        ></button>
      </div>
    </form>

    <template #footer>
      <button type="button" class="btn btn-ghost" :disabled="saving" @click="$emit('update:modelValue', false)">Cancel</button>
      <button type="submit" form="location-reminder-form" class="btn btn-primary" :disabled="saving">
        <LoaderCircle v-if="saving" :size="17" class="spin" />
        {{ saving ? 'Saving…' : 'Save reminder' }}
      </button>
    </template>
  </ClaySheet>
</template>

<script setup>
import { reactive, ref, watch } from 'vue'
import { CircleAlert, Info, LoaderCircle, LocateFixed, Search } from 'lucide-vue-next'
import ClaySheet from 'src/components/ClaySheet.vue'
import LocationMapPicker from 'src/components/calendar/LocationMapPicker.vue'
import { useLocationRemindersStore } from 'src/stores/locationReminders'
import {
  searchPlaces,
  getCurrentPosition,
  reverseGeocode
} from 'src/services/LocationSearchService'
import { DEFAULT_RADIUS_M } from 'src/utils/calendar/geofence'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  reminder: { type: Object, default: null },
  linkedType: { type: String, default: '' },
  linkedId: { type: [Number, String], default: null },
  defaultTitle: { type: String, default: '' },
  defaultPlace: { type: Object, default: null }
})
const emit = defineEmits(['update:modelValue', 'saved'])

const store = useLocationRemindersStore()
const kinds = [
  { value: 'home', label: 'Home' },
  { value: 'work', label: 'Work' },
  { value: 'school', label: 'School' },
  { value: 'supermarket', label: 'Supermarket' },
  { value: 'gym', label: 'Gym' },
  { value: 'custom', label: 'Custom' }
]

const form = reactive(blankForm())
const error = ref('')
const saving = ref(false)
const searchQuery = ref('')
const searchResults = ref([])
const searching = ref(false)
const searchError = ref('')
const locating = ref(false)

function blankForm() {
  return {
    title: props.defaultTitle || '',
    body: '',
    trigger_type: 'arrive',
    cooldown_minutes: 30,
    location_id: null,
    location_name: '',
    address: '',
    latitude: '',
    longitude: '',
    radius_m: DEFAULT_RADIUS_M,
    enabled: true,
    savePlace: false,
    placeName: '',
    placeKind: 'custom'
  }
}

function fill() {
  const base = blankForm()
  const reminder = props.reminder
  if (reminder) {
    Object.assign(base, {
      title: reminder.title || '',
      body: reminder.body || '',
      trigger_type: reminder.trigger_type || 'arrive',
      cooldown_minutes: Math.round((Number(reminder.cooldown_seconds ?? 1800) || 0) / 60),
      location_id: reminder.location_id ?? null,
      location_name: reminder.location_name || '',
      address: reminder.address || '',
      latitude: reminder.latitude ?? '',
      longitude: reminder.longitude ?? '',
      radius_m: Number(reminder.radius_m) || DEFAULT_RADIUS_M,
      enabled: reminder.enabled === undefined ? true : Boolean(Number(reminder.enabled)),
      savePlace: false,
      placeName: reminder.location_name || '',
      placeKind: 'custom'
    })
  } else if (props.defaultPlace) {
    Object.assign(base, {
      location_id: props.defaultPlace.id ?? null,
      location_name: props.defaultPlace.name || '',
      address: props.defaultPlace.address || '',
      latitude: props.defaultPlace.latitude ?? '',
      longitude: props.defaultPlace.longitude ?? '',
      radius_m: Number(props.defaultPlace.radius_m) || DEFAULT_RADIUS_M,
      placeName: props.defaultPlace.name || '',
      placeKind: props.defaultPlace.kind || 'custom'
    })
  }
  Object.assign(form, base)
}

function chooseSaved(raw) {
  const id = raw ? Number(raw) : null
  form.location_id = id
  const place = store.savedLocations.find(item => Number(item.id) === id)
  if (place) {
    form.location_name = place.name || ''
    form.address = place.address || ''
    form.latitude = place.latitude
    form.longitude = place.longitude
    form.radius_m = place.radius_m || DEFAULT_RADIUS_M
    form.placeName = place.name || ''
    form.placeKind = place.kind || 'custom'
  }
}

async function runSearch() {
  searchError.value = ''
  searchResults.value = []
  if (searchQuery.value.trim().length < 2) return
  searching.value = true
  try {
    searchResults.value = await searchPlaces(searchQuery.value, { limit: 6 })
    if (!searchResults.value.length) searchError.value = 'No places matched that search. Try a more specific address or use the map.'
  } catch (err) {
    searchError.value = err?.message || 'Place search failed.'
  } finally {
    searching.value = false
  }
}

function pickSearchResult(place) {
  form.location_id = null
  form.location_name = place.name
  form.address = place.address
  form.latitude = place.latitude
  form.longitude = place.longitude
  form.placeName = form.placeName || place.name
  searchResults.value = []
  searchError.value = ''
}

function onMapPick({ latitude, longitude }) {
  form.location_id = null
  form.latitude = latitude
  form.longitude = longitude
  if (!form.address) {
    reverseGeocode(latitude, longitude).then(result => {
      if (!form.address && result.address) form.address = result.address
      if (!form.location_name && result.name) form.location_name = result.name
    }).catch(() => {})
  }
}

async function useCurrentLocation() {
  error.value = ''
  locating.value = true
  try {
    const position = await getCurrentPosition()
    form.latitude = position.latitude
    form.longitude = position.longitude
    form.location_id = null
    const place = await reverseGeocode(position.latitude, position.longitude)
    if (!form.location_name) form.location_name = place.name || 'Current location'
    if (!form.address && place.address) form.address = place.address
    store.refreshPermission()
  } catch (err) {
    error.value = err?.message || 'Your current location could not be read.'
  } finally {
    locating.value = false
  }
}

async function save() {
  if (saving.value) return
  error.value = ''
  if (!form.title.trim()) {
    error.value = 'Give this location reminder a title.'
    return
  }
  const latitude = Number(form.latitude)
  const longitude = Number(form.longitude)
  if (form.latitude === '' || form.longitude === '' || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    error.value = 'Choose a location, search for a place, or enter latitude and longitude.'
    return
  }
  if (form.savePlace && !String(form.placeName || form.location_name || '').trim()) {
    error.value = 'Give the saved place a name.'
    return
  }
  saving.value = true
  try {
    let locationId = form.location_id
    let locationName = String(form.location_name || '').trim()
    if (form.savePlace) {
      const place = await store.saveLocation({
        name: String(form.placeName || locationName || form.title).trim(),
        kind: form.placeKind || 'custom',
        address: form.address || '',
        latitude,
        longitude,
        radius_m: Number(form.radius_m) || DEFAULT_RADIUS_M
      }, locationId || null)
      locationId = place.id
      locationName = place.name
    }
    const payload = {
      title: form.title,
      body: form.body,
      trigger_type: form.trigger_type,
      cooldown_seconds: Math.round((Number(form.cooldown_minutes) || 0) * 60),
      location_id: locationId || null,
      location_name: locationName,
      address: form.address || '',
      latitude,
      longitude,
      radius_m: Number(form.radius_m) || DEFAULT_RADIUS_M,
      enabled: Boolean(form.enabled),
      linked_type: props.reminder?.linked_type || props.linkedType || '',
      linked_id: props.reminder?.linked_id ?? props.linkedId ?? null
    }
    const saved = await store.saveReminder(payload, props.reminder?.id || null)
    emit('saved', saved)
    emit('update:modelValue', false)
  } catch (err) {
    error.value = err?.message || store.error || 'The location reminder could not be saved.'
  } finally {
    saving.value = false
  }
}

watch(
  () => props.modelValue,
  async open => {
    if (!open) return
    fill()
    error.value = ''
    searchQuery.value = ''
    searchResults.value = []
    searchError.value = ''
    saving.value = false
    try {
      if (!store.savedLocations.length) await store.refresh()
      else await store.refreshPermission()
    } catch {
      // Saved locations refresh is best-effort.
    }
  }
)
</script>

<style scoped>
.result-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 6px;
  max-height: 190px;
  overflow-y: auto;
}

.result-row {
  border: 0;
  border-radius: 14px;
  background: var(--surface-muted);
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  text-align: left;
  color: var(--text);
  cursor: pointer;
}

.spin {
  animation: spin 0.8s linear infinite;
}
</style>
