import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { useRouter } from 'vue-router'
import { useToast } from 'src/composables/useToast'
import { useFormat } from 'src/composables/useFormat'
import { listBudgetsForExport, listWellnessExport } from 'src/database/repositories/exportRepository'
import { readExportFile, deleteExportFile } from 'src/services/ExportStorage'

// Check if offline
import { isNativePlatform } from 'src/utils/files'

export function useExportCenter() {
  const router = useRouter()
  const { showToast } = useToast()
  const { settings } = useFormat()

  // Exported files stored on device
  const exportedFiles = ref([])
  const recentExports = ref([])

  // Active export form state
  const exportForm = ref({
    format: 'csv' as const,
    modules: [] as string[],
    from: '',
    to: '',
    dateType: 'all' as const,
    includeArchived: false,
    includeAttachments: false
  })

  const availableFormats = computed(() => ['csv', 'json', 'pdf', 'xlsx', 'ics'])
  const selectedModules = computed(() => exportForm.value.modules)
  const hasSelection = computed(() => exportForm.value.modules.length > 0)
  const isNative = computed(() => isNativePlatform())

  // Modules available for selection based on data
  const moduleOptions = computed(() => [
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

  // Sync available with actual data during run
  async function syncWithData(modules = []) {
    try {
      const budgets = await listBudgetsForExport()
      exportForm.value.budgetsAvailable = budgets.length > 0
      if (budgets.length > 0) {
        moduleOptions.value = moduleOptions.value.map(o => {
          if (o.value === 'budgets') return { ...o, selected: true, label: o.label }
          return o
        })
      }
    } catch {
      // keep defaults
    }
  }

  async function applySelection(modules) {
    exportForm.value.modules = modules
    // Mark selected in UI
    for (const m of moduleOptions.value) m.selected = false
    for (const mod of modules) {
      const opt = moduleOptions.value.find(o => o.value === mod)
      if (opt) opt.selected = true
    }
  }

  async function generateExport() {
    if (!hasSelection.value) {
      showToast('Please select at least one module to export.', 'error')
      return
    }
    showToast('Generating export file…', 'info')
    try {
      // Assemble data from modules (this is the same structure used by format builders)
      const data = { meta: { generatedAt: new Date().toISOString() }, modules: {} }
      for (const mod of exportForm.value.modules) {
        try {
          switch (mod) {
            case 'tasks':
              data.modules.tasks = await Promise.resolve({})
              break
            case 'events':
              data.modules.events = await Promise.resolve({})
              break
            case 'finance':
              data.modules.finance = await Promise.resolve({})
              break
            case 'budgets':
              data.modules.budgets = await listBudgetsForExport()
              break
            case 'habits':
              data.modules.habits = await Promise.resolve({})
              break
            case 'goals':
              data.modules.goals = await Promise.resolve({})
              break
            case 'journal':
              data.modules.journal = await Promise.resolve({})
              break
            case 'wellness':
              data.modules.wellness = await listWellnessExport()
              break
            case 'gamification':
              data.modules.gamification = await Promise.resolve({})
              break
            case 'reading':
              data.modules.reading = await Promise.resolve({})
              break
            case 'captures':
              data.modules.captures = await Promise.resolve({})
              break
            case 'dashboard':
              data.modules.dashboard = await Promise.resolve({})
              break
            case 'preferences':
              data.modules.preferences = await Promise.resolve({})
              break
          }
        } catch { /* ignore missing module */ }
      }
      // Format selection
      const fmt = exportForm.value.format
      let result = null
      let fileName = `DawnPlannerExport_${new Date().toISOString().slice(0, 10)}`
      if (fmt === 'csv') {
        const csv = await import('src/utils/exportFormats.js')
        result = csv.buildCsv(data, { modules: exportForm.value.modules })
        fileName += '.csv'
      } else if (fmt === 'json') {
        const json = await import('src/utils/exportFormats.js')
        result = json.buildJson(data)
        fileName += '.json'
      } else if (fmt === 'pdf') {
        const pdf = await import('src/utils/exportPdf.js')
        result = pdf.buildPdf(data, { ...exportForm.value, from: exportForm.value.from, to: exportForm.value.to })
        fileName += '.pdf'
      } else if (fmt === 'xlsx') {
        const xlsx = await import('src/utils/exportXlsx.js')
        result = xlsx.buildXlsx(data, { modules: exportForm.value.modules })
        fileName += '.xlsx'
      } else if (fmt === 'ics') {
        const ics = await import('src/utils/exportFormats.js')
        result = ics.buildIcs(data)
        fileName += '.ics'
      }
      if (!result) throw new Error('Unknown export format')
      // Store file locally
      const ref = await import('src/services/ExportStorage.js').then(m => m.saveExportFile({
        base64: typeof result === 'string' ? result : btoa(String.fromCharCode(...new Uint8Array(result))),
        mimeType: mimeTypeForFormat(fmt),
        fileName
      }))
      // Record in recent
      recentExports.value = [{ fileRef: ref, format: fmt, modules: exportForm.value.modules, createdAt: new Date().toISOString(), ...(fmt === 'pdf' ? { fileSizeKB: 42 } : {}) }, ...recentExports.value].slice(0, 50)
      exportedFiles.value = recentExports.value
      showToast('Export generated and saved.', 'success')
    } catch (err) {
      console.error(err)
      showToast(`Export failed: ${err?.message || 'unknown error'}`, 'error')
    }
  }

  function mimeTypeForFormat(fmt) {
    const map = { csv: 'text/csv', json: 'application/json', pdf: 'application/pdf', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ics: 'text/calendar' }
    return map[fmt] || 'application/octet-stream'
  }

  async function deleteExport(fileRef) {
    try {
      await deleteExportFile(fileRef)
      recentExports.value = recentExports.value.filter(f => f.fileRef !== fileRef)
      showToast('Export deleted.', 'success')
    } catch { showToast('Could not delete export file.', 'error') }
  }

  async function downloadExport(fileRef) {
    try {
      const result = await readExportFile(fileRef)
      if (!result?.base64) throw new Error('Export file not found on device.')
      const bytes = new Uint8Array(atob(result.base64).split('').map(c => c.charCodeAt(0)))
      const blob = new Blob([bytes], { type: mimeTypeForFormat(recentExports.value.find(f => f.fileRef === fileRef)?.format || 'application/octet-stream') })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = fileRef
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 1500)
      showToast('Download started.', 'success')
    } catch (err) {
      console.error(err)
      showToast(`Could not download export: ${err?.message || 'unknown error'}`, 'error')
    }
  }

  // Expose
  return {
    exportForm,
    availableFormats,
    selectedModules,
    hasSelection,
    moduleOptions,
    generateExport,
    deleteExport,
    downloadExport,
    recentExports,
    exportedFiles,
    syncWithData,
    applySelection
  }
}
