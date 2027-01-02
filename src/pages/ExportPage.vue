<template>
  <ClayCard>
    <div class="q-pa-md">
      <h2>Data Export</h2>
      <p class="text-grey-7">Export your personal data in common formats. Exports are readable files, not restorable backups.</p>

      <q-form @submit.prevent="onGenerate">
        <q-select v-model="format" :options="formats" label="Format" filled class="q-mb-md" />
        <q-select v-model="modules" :options="moduleOptions" multiple option-label="label" option-value="value" label="Modules" filled class="q-mb-md" />
        <div class="row q-gutter-sm q-mb-md">
          <q-input v-model="from" type="date" label="From" filled class="col" />
          <q-input v-model="to" type="date" label="To" filled class="col" />
        </div>
        <q-checkbox v-model="includeArchived" label="Include archived records" class="q-mb-md" />
        <q-checkbox v-model="includeAttachments" label="Include attachments (journal)" class="q-mb-md" />
        <q-input v-model="fileName" label="File name (optional)" filled class="q-mb-md" />

        <q-btn type="submit" label="Generate export" :disable="!modules.length || generating" :loading="generating" color="primary" />
      </q-form>

      <div v-if="preview" class="q-mt-md">
        <h3>Preview</h3>
        <ul>
          <li v-for="m in preview.modules" :key="m.id">{{ m.label }}: {{ m.count }} records</li>
        </ul>
        <p v-if="preview.warnings?.length" class="text-warning">{{ preview.warnings.join(' ') }}</p>
      </div>

      <q-separator class="q-my-lg" />

      <h3>Export history</h3>
      <q-list>
        <q-item v-for="record in history" :key="record.id">
          <q-item-section>
            <q-item-label>{{ record.name }}</q-item-label>
            <q-item-label caption>{{ record.format }} · {{ record.modules?.join(', ') }} · {{ record.created_at?.slice(0, 16).replace('T', ' ') }}</q-item-label>
          </q-item-section>
          <q-item-section side>
            <q-btn flat dense label="Download" @click="download(record.id)" />
            <q-btn flat dense color="negative" label="Delete" @click="remove(record.id)" />
          </q-item-section>
        </q-item>
      </q-list>
      <q-btn flat label="Refresh history" @click="loadHistory" />
    </div>
  </ClayCard>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useUiStore } from 'src/stores/ui'
import ClayCard from 'src/components/ClayCard.vue'
import { exportModuleLabels, previewExport, generateExport, listExports, downloadExport, deleteExport } from 'src/services/ExportService'

const ui = useUiStore()

const formats = ['csv', 'json', 'pdf', 'xlsx', 'ics']
const format = ref('json')
const modules = ref(['tasks'])
const from = ref('')
const to = ref('')
const includeArchived = ref(false)
const includeAttachments = ref(false)
const fileName = ref('')
const generating = ref(false)
const preview = ref(null)
const history = ref([])

const MODULE_LABELS = exportModuleLabels()
const moduleOptions = computed(() => Object.entries(MODULE_LABELS).map(([value, label]) => ({ value, label })))

async function loadHistory() {
  try {
    history.value = await listExports()
  } catch {
    history.value = []
  }
}

async function onGenerate() {
  generating.value = true
  preview.value = null
  try {
    ui.notify('Generating export…', 'info')
    const result = await generateExport({
      format: format.value,
      modules: modules.value,
      from: from.value || '',
      to: to.value || '',
      includeArchived: includeArchived.value,
      includeAttachments: includeAttachments.value,
      fileName: fileName.value,
      journalConfirmed: modules.value.includes('journal')
    })
    preview.value = result.summary
    ui.notify('Export generated and saved.', 'success')
    await loadHistory()
  } catch (err) {
    console.error(err)
    ui.notify(err?.message || 'Export failed.', 'error')
  } finally {
    generating.value = false
  }
}

async function download(id) {
  try {
    await downloadExport(id)
    ui.notify('Download started.', 'success')
  } catch (err) {
    console.error(err)
    ui.notify(err?.message || 'Download failed.', 'error')
  }
}

async function remove(id) {
  try {
    await deleteExport(id)
    ui.notify('Export deleted.', 'success')
    await loadHistory()
  } catch (err) {
    console.error(err)
    ui.notify(err?.message || 'Delete failed.', 'error')
  }
}

onMounted(loadHistory)
</script>
