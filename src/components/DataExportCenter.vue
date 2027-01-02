<template>
  <ClaySection title="Data Export" subtitle="Export your personal data in common formats">
    <template #header>
      <q-tabs v-model="activeTab" class="justify-end">
        <q-tab label="Export" />
        <q-tab label="History" />
      </q-tabs>
    </template>

    <!-- Export Form -->
    <q-tab panel v-slot:Export>
      <q-form @submit.prevent="onSubmit">
        <q-select
          v-model="selectedTab"
          :options="['csv', 'json', 'pdf', 'xlsx', 'ics']"
          label="Export format"
          option-label="label"
          option-value="value"
          filled
          style="margin-bottom: 12px"
        />
        <q-select
          v-model="exportForm.modules"
          :options="moduleOptions"
          multiple
          option-label="label"
          option-value="value"
          filled
          style="margin-bottom: 12px"
        />
        <q-input
          v-model="exportForm.from"
          type="date"
          label="From"
          filled
          style="margin-bottom: 8px"
        />
        <q-input
          v-model="exportForm.to"
          type="date"
          label="To"
          filled
          style="margin-bottom: 16px"
        />
        <q-input v-model="exportForm.notes" type="text" label="Notes (optional)" filled />
        <q-checkbox
          v-model="exportForm.includeArchived"
          label="Include archived records"
          />
        <q-checkbox
          v-model="exportForm.includeAttachments"
          label="Include attachments"
          />
        <q-btn type="submit" label="Generate export" :disabled="!hasSelection" class="q-mt-md q-ml-sm" />
      </q-form>

      <q-expansion-item v-for="recent in recentExports.slice(0, 10)" :key="recent.fileRef" >
        <q-expansion-item-header>
          <q-icon name="picture_as_pdf" v-if="recent.format === 'pdf'" />
          <q-icon name="picture_as_pdf" v-if="recent.format === 'json'" />
          <q-icon name="article" v-if="recent.format === 'csv'" />
          <q-icon name="table" v-if="recent.format === 'xlsx'" />
          <q-icon name="event" v-if="recent.format === 'ics'" />
          <q-text v-html="recent.format" />
          <q-badge v-if="recent.fileSizeKB" color="primary" :label="recent.fileSizeKB + ' KB'" />
          <q-spinner :size="12" v-if="recent.status === 'generating'" />
        </q-expansion-item-header>
        <q-expansion-item-content>
          <q-row>
            <q-col cols="6">
              <q-btn flat dense label="Download" @click="downloadExport(recent.fileRef)" />
            </q-col>
            <q-col cols="6">
              <q-btn flat dense color="negative" label="Delete" @click="deleteExport(recent.fileRef)" />
            </q-col>
          </q-row>
        </q-expansion-item-content>
      </q-expansion-item>

      <q-btn label="Refresh data" @click="syncWithData" class="q-mt-md q-ml-sm" />
    </q-tab>

    <!-- History Panel -->
    <q-tab panel v-slot:History>
      <q-list>
        <q-item v-for="item in recentExports.slice(0, 20)" :key="item.fileRef">
          <q-item-section primary>
            <q-icon name="picture_as_pdf" v-if="item.format === 'pdf'" />
            <q-icon name="picture_as_pdf" v-if="item.format === 'json'" />
            <q-icon name="article" v-if="item.format === 'csv'" />
            <q-icon name="table" v-if="item.format === 'xlsx'" />
            <q-icon name="event" v-if="item.format === 'ics'" />
            <q-item-title v-html="item.format" />
          </q-item-section>
          <q-item-section secondary>
            <q-divider />
            <q-item-label>Created: {{ item.createdAt ? item.createdAt.slice(0, 16).replace('T', ' ') : '' }}</q-item-label>
            <q-item-label>Format: {{ item.format }} | Modules: {{ item.modules?.join(', ') || '—' }}</q-item-label>
          </q-item-section>
          <q-item-section side>
            <q-btn flat dense label="Download" @click="downloadExport(item.fileRef)" />
            <q-btn flat dense color="negative" label="Delete" @click="deleteExport(item.fileRef)" />
          </q-item-section>
        </q-item>
      </q-list>
    </q-tab>
  </ClaySection>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useExportCenter } from 'src/composables/useExportCenter'
import { useToast } from 'src/composables/useToast'
import { useFormat } from 'src/composables/useFormat'
import ClaySection from 'src/components/ClaySection.vue'
import { formatDateTime } from 'src/utils/dates'

const router = useRouter()
const { showToast } = useToast()
const { settings } = useFormat()

const exportForm = ref({
  format: 'csv' as const,
  modules: [] as string[],
  from: '',
  to: '',
  includeArchived: false,
  includeAttachments: false
})

const activeTab = ref('Export')

// Module options initialized by composable
const moduleOptions = ref([
  { value: 'tasks', label: 'Tasks', selected: false },
  { value: 'events', label: 'Events', selected: false },
  { value: 'finance', label: 'Finance', selected: false },
  { value: 'budgets', label: 'Budgets', selected: false },
  { value: 'habits', label: 'Habits', selected: false },
  { value: 'goals', label: 'Goals', selected: false },
  { value: 'journal', label: 'Journal', selected: false },
  { value: 'wellness', label: 'Wellness', selected: false },
  { value: 'gamification', label: 'Gamification', selected: false },
  { value: 'reading', label: 'Reading', selected: false },
  { value: 'captures', label: 'Quick captures', selected: false },
  { value: 'dashboard', label: 'Dashboard', selected: false },
  { value: 'preferences', label: 'Preferences', selected: false }
])

// Sync data and populate module options from DB
onMounted(async () => {
  const composable = useExportCenter()
  await composable.syncWithData()
  moduleOptions.value = composable.moduleOptions
  exportForm.value = composable.exportForm
})

function hasSelection() {
  return exportForm.value.modules.length > 0
}

// Expose
export { hasSelection }
</script>
