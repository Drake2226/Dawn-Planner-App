<template>
  <div class="saved-locations">
    <div class="row-between" style="margin-bottom: 8px">
      <div>
        <p class="strong">Saved places</p>
        <p class="tiny">Reuse home, work, school or any favourite place across reminders.</p>
      </div>
      <button type="button" class="btn btn-soft btn-sm" @click="openNew">
        <Plus :size="15" /> Add place
      </button>
    </div>

    <p v-if="store.loading" class="tiny row"><LoaderCircle :size="15" class="spin" /> Loading places…</p>
    <p v-else-if="store.error" class="form-error" role="alert">
      <CircleAlert :size="15" />
      <span>{{ store.error }}</span>
    </p>
    <p v-else-if="!store.savedLocations.length" class="tiny">
      No saved places yet. Add one here or use “Save this place” when creating a location reminder.
    </p>
    <div v-else class="stack-sm">
      <div v-for="place in store.savedLocations" :key="place.id" class="place-card">
        <div class="row-between">
          <div class="grow">
            <p class="strong" style="font-size: 0.88rem">
              {{ place.name }}
              <span class="tiny place-kind">{{ place.kind }}</span>
            </p>
            <p class="tiny">{{ place.address || `${Number(place.latitude).toFixed(4)}, ${Number(place.longitude).toFixed(4)}` }} · {{ place.radius_m }} m</p>
            <p class="tiny">{{ place.reminder_count || 0 }} linked reminder{{ (place.reminder_count || 0) === 1 ? '' : 's' }}</p>
            <div v-if="(store.remindersByLocation[place.id] || []).length" class="chip-row wrap" style="margin-top: 4px">
              <span v-for="reminder in store.remindersByLocation[place.id]" :key="reminder.id" class="chip chip--static">
                {{ reminder.title }}
              </span>
            </div>
          </div>
          <div class="row">
            <button type="button" class="icon-btn icon-btn--sm" aria-label="Edit place" @click="openEdit(place)">
              <Pencil :size="15" />
            </button>
            <button type="button" class="icon-btn icon-btn--sm icon-btn--danger" aria-label="Delete place" @click="confirmDelete(place.id)">
              <Trash2 :size="15" />
            </button>
          </div>
        </div>
        <div v-if="deleteId === place.id" class="confirm-row">
          <span class="tiny">Delete {{ place.name }}? Reminders keep their address.</span>
          <button type="button" class="btn btn-ghost btn-sm" @click="deleteId = null">Cancel</button>
          <button type="button" class="btn btn-danger btn-sm" @click="removePlace(place.id)">Delete</button>
        </div>
      </div>
    </div>

    <ClaySheet
      v-model="editorOpen"
      :title="editingId ? 'Edit saved place' : 'New saved place'"
      subtitle="Saved places stay on this device and can be reused by any location reminder."
    >
      <form id="saved-place-form" class="stack-sm" novalidate @submit.prevent="savePlace">
        <p v-if="error" class="form-error" role="alert">
          <CircleAlert :size="15" />
          <span>{{ error }}</span>
        </p>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Place name</span>
            <input v-model.trim="form.name" class="field-input" type="text" maxlength="120" placeholder="Home" />
          </label>
          <label class="field">
            <span class="field-label">Type</span>
            <select v-model="form.kind" class="field-select">
              <option v-for="kind in kinds" :key="kind.value" :value="kind.value">{{ kind.label }}</option>
            </select>
          </label>
        </div>
        <label class="field">
          <span class="field-label">Address</span>
          <input v-model.trim="form.address" class="field-input" type="text" maxlength="300" placeholder="Street, city" />
        </label>
        <div class="row">
          <button type="button" class="btn btn-soft btn-sm" :disabled="locating" @click="useCurrent">
            <LoaderCircle v-if="locating" :size="15" class="spin" />
            <LocateFixed v-else :size="15" />
            Use my current location
          </button>
        </div>
        <LocationMapPicker
          :latitude="Number(form.latitude)"
          :longitude="Number(form.longitude)"
          :radius="Number(form.radius_m) || 150"
          @update:coordinates="onMapPick"
        />
        <div class="field-row">
          <label class="field">
            <span class="field-label">Latitude</span>
            <input v-model="form.latitude" class="field-input" type="number" step="0.000001" min="-90" max="90" />
          </label>
          <label class="field">
            <span class="field-label">Longitude</span>
            <input v-model="form.longitude" class="field-input" type="number" step="0.000001" min="-180" max="180" />
          </label>
        </div>
        <label class="field">
          <span class="field-label">Default radius (metres)</span>
          <input v-model.number="form.radius_m" class="field-input" type="number" min="20" max="10000" step="10" />
        </label>
      </form>
      <template #footer>
        <button type="button" class="btn btn-ghost" :disabled="saving" @click="editorOpen = false">Cancel</button>
        <button type="submit" form="saved-place-form" class="btn btn-primary" :disabled="saving">
          <LoaderCircle v-if="saving" :size="16" class="spin" />
          {{ saving ? 'Saving…' : 'Save place' }}
        </button>
      </template>
    </ClaySheet>
  </div>
</template>

<script setup>
import { onMounted, reactive, ref } from 'vue'
import { CircleAlert, LoaderCircle, LocateFixed, Pencil, Plus, Trash2 } from 'lucide-vue-next'
import ClaySheet from 'src/components/ClaySheet.vue'
import LocationMapPicker from 'src/components/calendar/LocationMapPicker.vue'
import { useLocationRemindersStore } from 'src/stores/locationReminders'
import { getCurrentPosition, reverseGeocode } from 'src/services/LocationSearchService'
import { DEFAULT_RADIUS_M } from 'src/utils/calendar/geofence'

const store = useLocationRemindersStore()
const kinds = [
  { value: 'home', label: 'Home' },
  { value: 'work', label: 'Work' },
  { value: 'school', label: 'School' },
  { value: 'supermarket', label: 'Supermarket' },
  { value: 'gym', label: 'Gym' },
  { value: 'custom', label: 'Custom' }
]

const editorOpen = ref(false)
const editingId = ref(null)
const saving = ref(false)
const locating = ref(false)
const error = ref('')
const deleteId = ref(null)
const form = reactive(blankForm())

function blankForm() {
  return {
    name: '',
    kind: 'custom',
    address: '',
    latitude: '',
    longitude: '',
    radius_m: DEFAULT_RADIUS_M
  }
}

function openNew() {
  editingId.value = null
  Object.assign(form, blankForm())
  error.value = ''
  editorOpen.value = true
}

function openEdit(place) {
  editingId.value = place.id
  Object.assign(form, {
    name: place.name || '',
    kind: place.kind || 'custom',
    address: place.address || '',
    latitude: place.latitude,
    longitude: place.longitude,
    radius_m: Number(place.radius_m) || DEFAULT_RADIUS_M
  })
  error.value = ''
  editorOpen.value = true
}

function onMapPick({ latitude, longitude }) {
  form.latitude = latitude
  form.longitude = longitude
  if (!form.address) {
    reverseGeocode(latitude, longitude).then(result => {
      if (!form.address && result.address) form.address = result.address
      if (!form.name && result.name) form.name = result.name
    }).catch(() => {})
  }
}

async function useCurrent() {
  error.value = ''
  locating.value = true
  try {
    const position = await getCurrentPosition()
    form.latitude = position.latitude
    form.longitude = position.longitude
    const place = await reverseGeocode(position.latitude, position.longitude)
    if (!form.address) form.address = place.address || ''
    if (!form.name) form.name = place.name || 'Current location'
  } catch (err) {
    error.value = err?.message || 'Your current location could not be read.'
  } finally {
    locating.value = false
  }
}

async function savePlace() {
  if (saving.value) return
  error.value = ''
  if (!form.name.trim()) {
    error.value = 'Give this place a name.'
    return
  }
  const latitude = Number(form.latitude)
  const longitude = Number(form.longitude)
  if (form.latitude === '' || form.longitude === '' || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    error.value = 'Choose a point on the map or enter latitude and longitude.'
    return
  }
  saving.value = true
  try {
    await store.saveLocation({
      name: form.name,
      kind: form.kind,
      address: form.address,
      latitude,
      longitude,
      radius_m: Number(form.radius_m) || DEFAULT_RADIUS_M
    }, editingId.value)
    editorOpen.value = false
  } catch (err) {
    error.value = err?.message || store.error || 'The place could not be saved.'
  } finally {
    saving.value = false
  }
}

function confirmDelete(id) {
  deleteId.value = id
}

async function removePlace(id) {
  try {
    await store.removeLocation(id)
    deleteId.value = null
  } catch (err) {
    error.value = err?.message || 'The place could not be deleted.'
  }
}

onMounted(() => {
  if (!store.savedLocations.length) store.refresh().catch(() => {})
})
</script>

<style scoped>
.place-card {
  border-radius: 16px;
  background: var(--surface-muted);
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.place-kind {
  margin-left: 4px;
  text-transform: capitalize;
  font-weight: 700;
}

.chip--static {
  cursor: default;
}

.confirm-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  border-top: 1px solid rgba(0, 0, 0, 0.06);
  padding-top: 8px;
}

.spin {
  animation: spin 0.8s linear infinite;
}
</style>
