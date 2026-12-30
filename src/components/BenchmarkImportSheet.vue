<template>
  <ClaySheet
    :model-value="modelValue"
    title="Import benchmark CSV"
    subtitle="Reference figures only — never mixed with your actual spending."
    @update:model-value="onVisible"
  >
    <form id="benchmark-import-form" class="stack-sm" novalidate @submit.prevent="submit">
      <p v-if="error" class="form-error" role="alert">
        <CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" />
        <span>{{ error }}</span>
      </p>

      <label class="field">
        <span class="field-label">Reference source</span>
        <select v-model="sourceChoice" class="field-select" :disabled="busy">
          <option v-if="!sourceChoice" value="" disabled>Choose a source…</option>
          <option v-for="source in sources" :key="source.key" :value="source.key">
            {{ source.name }}<template v-if="source.status === 'connected'"> · connected</template>
          </option>
          <option :value="CUSTOM">Custom source…</option>
        </select>
      </label>
      <p v-if="!isCustom && selectedSource" class="field-hint" style="margin-top: -4px">
        Importing this CSV marks <span class="strong">{{ selectedSource.name }}</span> as connected via CSV.
        <template v-if="selectedSource.status === 'connected'"> It is currently connected{{ selectedSource.mode ? ` (${selectedSource.mode})` : '' }}.</template>
      </p>

      <label v-if="isCustom" class="field">
        <span class="field-label">Source name</span>
        <input
          v-model.trim="customName"
          class="field-input"
          type="text"
          maxlength="80"
          placeholder="e.g. Barangay price survey"
          :disabled="busy"
        />
      </label>

      <label class="field">
        <span class="field-label">Source URL (optional)</span>
        <input
          v-model.trim="sourceUrl"
          class="field-input"
          type="url"
          maxlength="500"
          placeholder="https://…"
          :disabled="busy"
        />
        <span class="field-hint">Used only when a row does not include its own source_url.</span>
      </label>

      <div class="import-file-block row-start" style="gap: 10px; align-items: center">
        <div class="grow">
          <p class="field-label" style="margin: 0">CSV file</p>
          <p class="tiny">{{ selectedFileName || 'No file chosen yet' }}</p>
        </div>
        <button type="button" class="btn btn-soft btn-sm" :disabled="busy || reading" @click="chooseFile">
          <LoaderCircle v-if="reading" :size="15" class="spin" />
          <Upload v-else :size="15" />
          {{ preview ? 'Change file' : 'Choose CSV' }}
        </button>
        <input ref="fileInput" class="file-input-hidden" type="file" accept=".csv,text/csv" @change="onFileChange" />
      </div>

      <div class="template-block">
        <div class="row-between" style="gap: 8px; align-items: center">
          <p class="eyebrow" style="margin: 0">Expected columns</p>
          <button type="button" class="text-link inline-link" @click="downloadTemplate">
            <Download :size="14" /> Header template
          </button>
        </div>
        <p class="tiny">
          Required: <span class="strong">{{ REQUIRED.join(', ') }}</span>. Optional: region, unit, observed_at, source_url.
        </p>
        <p class="tiny">
          Use one of the eight budget categories — common aliases like Groceries are accepted. Period is YYYY-MM,
          observed_at is YYYY-MM-DD, and each import can include up to {{ MAX_ROWS }} rows.
        </p>
      </div>

      <div v-if="preview" class="preview-block">
        <div class="row wrap" style="gap: 6px; align-items: center">
          <span class="badge" :class="preview.rows.length ? 'badge--mint' : ''">{{ preview.rows.length }} valid row(s)</span>
          <span v-if="preview.errors.length" class="badge badge--rose">{{ preview.errors.length }} problem(s)</span>
        </div>
        <ul v-if="preview.errors.length" class="csv-error-list" role="alert">
          <li v-for="(item, index) in previewErrors" :key="`${item.line}-${index}`">
            Row {{ item.line }}: {{ item.message }}
          </li>
          <li v-if="preview.errors.length > previewErrors.length">
            …and {{ preview.errors.length - previewErrors.length }} more problem(s).
          </li>
        </ul>
        <div v-if="preview.rows.length" class="preview-list">
          <div v-for="(row, index) in previewRows" :key="`${row.category}-${row.item}-${index}`" class="preview-row">
            <div class="grow">
              <p class="list-title">{{ row.category }} · {{ row.item }}</p>
              <p class="tiny">
                {{ row.value }}<template v-if="row.unit"> {{ row.unit }}</template> · {{ row.period }}<template v-if="row.region"> · {{ row.region }}</template><template v-if="row.observed_at"> · {{ row.observed_at }}</template>
              </p>
            </div>
          </div>
          <p v-if="preview.rows.length > previewRows.length" class="tiny">
            Showing the first {{ previewRows.length }} of {{ preview.rows.length }} rows.
          </p>
        </div>
        <p v-if="preview.errors.length" class="tiny" style="color: var(--danger)">
          Fix the listed problems in your CSV and choose the file again. Nothing is imported until there are no errors.
        </p>
      </div>

      <p class="form-note">
        <Info :size="16" style="flex-shrink: 0; margin-top: 1px" />
        <span>
          Benchmarks are optional reference data. Importing them never changes your budgets, bills or recorded spending,
          and you can remove any benchmark later.
        </span>
      </p>
    </form>

    <template #footer>
      <button type="button" class="btn btn-ghost" :disabled="busy" @click="close">Cancel</button>
      <button type="submit" form="benchmark-import-form" class="btn btn-primary" :disabled="!canImport">
        <LoaderCircle v-if="busy" :size="17" class="spin" />
        {{ busy ? 'Importing…' : importLabel }}
      </button>
    </template>
  </ClaySheet>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { CircleAlert, Download, Info, LoaderCircle, Upload } from 'lucide-vue-next'
import ClaySheet from 'src/components/ClaySheet.vue'
import {
  BENCHMARK_CSV_MAX_ROWS,
  BENCHMARK_CSV_REQUIRED,
  benchmarkCsvTemplate,
  parseBenchmarkCsv
} from 'src/utils/benchmarkCsv'
import { importCsvBenchmarks, listIntegrations } from 'src/services/IntegrationService'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  initialSourceKey: { type: String, default: '' }
})
const emit = defineEmits(['update:modelValue', 'imported'])

const CUSTOM = '__custom__'
const MAX_ROWS = BENCHMARK_CSV_MAX_ROWS
const REQUIRED = BENCHMARK_CSV_REQUIRED
const MAX_FILE_BYTES = 512 * 1024
const PREVIEW_ROWS = 5
const PREVIEW_ERRORS = 8

const sources = ref([])
const sourceChoice = ref('')
const customName = ref('')
const sourceUrl = ref('')
const csvText = ref('')
const selectedFileName = ref('')
const preview = ref(null)
const reading = ref(false)
const busy = ref(false)
const error = ref('')
const fileInput = ref(null)

const isCustom = computed(() => sourceChoice.value === CUSTOM)
const selectedSource = computed(() => sources.value.find(source => source.key === sourceChoice.value) || null)
const previewRows = computed(() => (preview.value?.rows || []).slice(0, PREVIEW_ROWS))
const previewErrors = computed(() => (preview.value?.errors || []).slice(0, PREVIEW_ERRORS))
const sourceReady = computed(() => (isCustom.value ? Boolean(customName.value.trim()) : Boolean(selectedSource.value)))
const canImport = computed(() => (
  !busy.value &&
  !reading.value &&
  sourceReady.value &&
  Boolean(preview.value) &&
  preview.value.rows.length > 0 &&
  preview.value.errors.length === 0
))
const importLabel = computed(() => {
  const count = preview.value?.rows?.length || 0
  if (!count) return 'Import benchmarks'
  return `Import ${count} benchmark${count === 1 ? '' : 's'}`
})

function onVisible(value) {
  emit('update:modelValue', value)
}

function close() {
  emit('update:modelValue', false)
}

function resetForm() {
  sourceChoice.value = ''
  customName.value = ''
  sourceUrl.value = ''
  csvText.value = ''
  selectedFileName.value = ''
  preview.value = null
  reading.value = false
  busy.value = false
  error.value = ''
  if (fileInput.value) fileInput.value.value = ''
}

async function loadSources() {
  try {
    const result = await listIntegrations()
    sources.value = result.sources || []
    if (props.initialSourceKey && sources.value.some(source => source.key === props.initialSourceKey)) {
      sourceChoice.value = props.initialSourceKey
    } else if (sources.value.length) {
      sourceChoice.value = sources.value[0].key
    } else {
      sourceChoice.value = CUSTOM
    }
  } catch (err) {
    sources.value = []
    sourceChoice.value = CUSTOM
    error.value = err?.message || 'Could not load the data source list.'
  }
}

function chooseFile() {
  if (busy.value || reading.value) return
  fileInput.value?.click()
}

async function onFileChange(event) {
  const file = event.target.files?.[0]
  if (!file) return
  error.value = ''
  preview.value = null
  selectedFileName.value = ''
  csvText.value = ''
  if (file.size > MAX_FILE_BYTES) {
    error.value = 'That CSV file is too large (max 512 KB).'
    event.target.value = ''
    return
  }
  reading.value = true
  try {
    const text = await file.text()
    selectedFileName.value = file.name || 'Selected CSV'
    csvText.value = text
    preview.value = text.trim()
      ? parseBenchmarkCsv(text, { maxRows: MAX_ROWS })
      : { rows: [], errors: [{ line: 1, message: 'CSV file is empty.' }] }
  } catch {
    error.value = 'Could not read that file. Choose a CSV file and try again.'
    preview.value = null
  } finally {
    reading.value = false
    event.target.value = ''
  }
}

function downloadTemplate() {
  try {
    const blob = new Blob([benchmarkCsvTemplate()], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'dawn-planner-benchmark-template.csv'
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  } catch {
    error.value = 'Could not download the template on this device.'
  }
}

async function submit() {
  if (!canImport.value || busy.value) return
  error.value = ''
  if (!isCustom.value && !selectedSource.value) {
    error.value = 'Choose a data source for this CSV.'
    return
  }
  busy.value = true
  try {
    const result = await importCsvBenchmarks({
      csvText: csvText.value,
      sourceKey: isCustom.value ? '' : selectedSource.value.key,
      sourceName: isCustom.value ? customName.value.trim() : selectedSource.value.name,
      custom: isCustom.value,
      sourceUrl: sourceUrl.value.trim(),
      fileName: selectedFileName.value
    })
    emit('imported', result)
    emit('update:modelValue', false)
  } catch (err) {
    error.value = err?.message || 'Could not import the CSV file.'
  } finally {
    busy.value = false
  }
}

watch(() => props.modelValue, async open => {
  if (!open) return
  resetForm()
  await loadSources()
})

watch([sourceChoice, customName], () => {
  if (error.value) error.value = ''
})
</script>

<style scoped>
.import-file-block {
  background: var(--surface-muted);
  border-radius: 16px;
  padding: 10px 12px;
}

.template-block,
.preview-block {
  background: var(--surface-muted);
  border-radius: 16px;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.preview-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.preview-row {
  background: var(--surface);
  border-radius: 12px;
  padding: 8px 10px;
}

.csv-error-list {
  margin: 0;
  padding-left: 18px;
  color: var(--danger);
  font-size: 0.78rem;
  line-height: 1.45;
  max-height: 170px;
  overflow-y: auto;
}

.inline-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
}

.file-input-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
  pointer-events: none;
}

.spin {
  animation: spin 0.8s linear infinite;
}
</style>
