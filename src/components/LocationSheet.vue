<template>
  <ClaySheet
    :model-value="modelValue"
    title="Reference location"
    subtitle="Used for reference data only — it never changes your budgets, bills or transactions."
    @update:model-value="onVisible"
  >
    <form id="reference-location-form" class="stack-sm" novalidate @submit.prevent="save">
      <p v-if="error" class="form-error" role="alert">
        <CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" />
        <span>{{ error }}</span>
      </p>

      <label class="field">
        <span class="field-label">Area</span>
        <select v-model="selectedCode" class="field-select" :disabled="loading || busy || !locations.length">
          <option v-if="loading" value="">Loading official areas…</option>
          <option v-for="item in locations" :key="item.code" :value="item.code">
            {{ indent(item.level) }}{{ item.label }}
          </option>
        </select>
        <span class="field-hint">
          {{ selectedLocation ? selectedLocation.name : 'Official PSA OpenSTAT areas: Philippines, regions, provinces and key cities.' }}
        </span>
      </label>

      <div class="location-block">
        <p class="eyebrow" style="margin: 0 0 4px">How it is used</p>
        <p class="tiny">PSA OpenSTAT CPI sync uses the exact official area you choose.</p>
        <p class="tiny">Open Prices sync keeps only price observations whose place name matches the area.</p>
        <p class="tiny">Open Food Facts product lookup is global and does not use the location.</p>
      </div>

      <p class="form-note">
        <Info :size="16" style="flex-shrink: 0; margin-top: 1px" />
        <span>
          Your location stays on this device. Existing reference benchmarks keep the region they were imported with;
          new syncs use this location.
        </span>
      </p>
    </form>

    <template #footer>
      <button type="button" class="btn btn-ghost" :disabled="busy" @click="close">Cancel</button>
      <button
        v-if="error && !locations.length"
        type="button"
        class="btn btn-soft"
        :disabled="loading"
        @click="loadLocations()"
      >
        <RefreshCw :size="15" /> Try again
      </button>
      <button type="submit" form="reference-location-form" class="btn btn-primary" :disabled="!canSave">
        <LoaderCircle v-if="busy" :size="17" class="spin" />
        {{ busy ? 'Saving…' : 'Save location' }}
      </button>
    </template>
  </ClaySheet>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { CircleAlert, Info, LoaderCircle, RefreshCw } from 'lucide-vue-next'
import ClaySheet from 'src/components/ClaySheet.vue'
import { useSettingsStore } from 'src/stores/settings'
import { useUiStore } from 'src/stores/ui'
import { listPsaOpenstatLocations } from 'src/services/IntegrationService'
import { normalizePlaceName } from 'src/utils/connectors'

const props = defineProps({
  modelValue: { type: Boolean, default: false }
})
const emit = defineEmits(['update:modelValue', 'saved'])

const settings = useSettingsStore()
const ui = useUiStore()

const locations = ref([])
const selectedCode = ref('')
const loading = ref(false)
const busy = ref(false)
const error = ref('')

const selectedLocation = computed(() => (
  locations.value.find(item => item.code === selectedCode.value) || null
))
const canSave = computed(() => (
  !busy.value &&
  !loading.value &&
  Boolean(selectedLocation.value)
))

function onVisible(value) {
  emit('update:modelValue', value)
}

function close() {
  emit('update:modelValue', false)
}

function indent(level) {
  return level > 0 ? `${'— '.repeat(level)}` : ''
}

function currentLocation() {
  const location = settings.location
  if (location && typeof location === 'object') {
    return {
      code: String(location.code || ''),
      label: String(location.label || ''),
      name: String(location.name || location.label || '')
    }
  }
  return { code: '0', label: 'Philippines', name: 'Philippines' }
}

function pickCurrent() {
  if (!locations.value.length) return
  const current = currentLocation()
  const currentLabels = [current.label, current.name].map(value => normalizePlaceName(value)).filter(Boolean)
  const byCode = current.code && locations.value.find(item => item.code === current.code)
  const byLabel = currentLabels.length && locations.value.find(item =>
    currentLabels.includes(normalizePlaceName(item.label)) ||
    currentLabels.includes(normalizePlaceName(item.name))
  )
  const fallback = locations.value.find(item => item.code === '0') || locations.value[0]
  selectedCode.value = (byCode || byLabel || fallback).code
}

async function loadLocations() {
  if (loading.value) return
  loading.value = true
  error.value = ''
  try {
    const result = await listPsaOpenstatLocations()
    locations.value = Array.isArray(result) ? result : []
    pickCurrent()
  } catch (err) {
    locations.value = []
    error.value = err?.message || 'Could not load the official area list.'
  } finally {
    loading.value = false
  }
}

async function save() {
  if (!canSave.value) return
  const found = selectedLocation.value
  if (!found) return
  busy.value = true
  error.value = ''
  try {
    await settings.update({ location: { code: found.code, label: found.label, name: found.name } })
    ui.notify(`Reference location set to ${found.label}`)
    emit('saved', { code: found.code, label: found.label })
    emit('update:modelValue', false)
  } catch (err) {
    error.value = err?.message || 'Could not save the reference location.'
  } finally {
    busy.value = false
  }
}

watch(() => props.modelValue, async open => {
  if (!open) return
  error.value = ''
  busy.value = false
  if (locations.value.length) {
    pickCurrent()
    return
  }
  selectedCode.value = ''
  await loadLocations()
})
</script>

<style scoped>
.location-block {
  background: var(--surface-muted);
  border-radius: 16px;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.spin {
  animation: spin 0.8s linear infinite;
}
</style>
