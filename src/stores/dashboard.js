import { defineStore } from 'pinia'
import {
  addWidgetToLayout,
  deleteCustomLayout,
  getActiveDashboard,
  moveWidgetInLayout,
  removeWidgetFromLayout,
  resetToDefault,
  saveCustomLayoutAs,
  saveDashboardLayout,
  switchToCustomLayout,
  switchToPreset,
  updateWidgetInLayout
} from 'src/services/DashboardService'
import { normalizeDashboardLayout } from 'src/utils/dashboardRegistry'
import { useUiStore } from 'src/stores/ui'

function clone(layout) {
  return JSON.parse(JSON.stringify(normalizeDashboardLayout(layout)))
}

export const useDashboardStore = defineStore('dashboard', {
  state: () => ({
    loading: false,
    loaded: false,
    error: '',
    saving: false,
    kind: 'preset',
    id: 'all',
    name: 'All-in-One Overview',
    layout: { widgets: [] },
    draft: { widgets: [] },
    editing: false,
    requestEditor: false,
    presets: [],
    customLayouts: []
  }),

  getters: {
    widgetCount: state => state.layout.widgets.length,
    visibleWidgets: state => state.layout.widgets.filter(item => !item.hidden),
    draftWidgets: state => state.draft.widgets,
    isDirty: state => JSON.stringify(state.layout) !== JSON.stringify(state.draft)
  },

  actions: {
    async load() {
      this.loading = true
      this.error = ''
      try {
        const data = await getActiveDashboard()
        this.kind = data.kind
        this.id = data.id
        this.name = data.name
        this.layout = clone(data.layout)
        this.draft = clone(data.layout)
        this.presets = data.presets
        this.customLayouts = data.customLayouts
        this.loaded = true
        this.editing = false
      } catch (error) {
        this.error = error?.message || 'Could not load your dashboard.'
      } finally {
        this.loading = false
      }
    },

    refreshCustomLayouts() {
      return import('src/services/DashboardService').then(async service => {
        this.customLayouts = await service.listCustomLayouts()
      })
    },

    startEditing() {
      this.draft = clone(this.layout)
      this.editing = true
    },

    cancelEditing() {
      this.draft = clone(this.layout)
      this.editing = false
    },

    addWidget(type) {
      try {
        this.draft = addWidgetToLayout(this.draft, type)
        return true
      } catch (error) {
        useUiStore().notify(error.message, 'error')
        return false
      }
    },

    removeWidget(type) {
      this.draft = removeWidgetFromLayout(this.draft, type)
    },

    updateWidget(type, patch) {
      this.draft = updateWidgetInLayout(this.draft, type, patch)
    },

    moveWidget(fromIndex, toIndex) {
      this.draft = moveWidgetInLayout(this.draft, fromIndex, toIndex)
    },

    moveWidgetBy(type, direction) {
      const index = this.draft.widgets.findIndex(item => item.type === type)
      if (index < 0) return
      const next = index + direction
      if (next < 0 || next >= this.draft.widgets.length) return
      this.moveWidget(index, next)
    },

    async save(name = null) {
      if (this.saving) return false
      this.saving = true
      try {
        const resolvedName = this.kind === 'custom'
          ? (name || this.name)
          : (name || `${this.name.replace(/\s*\(Custom\)$/i, '')} (Custom)`)
        const saved = await saveDashboardLayout(this.draft, { name: resolvedName })
        this.kind = 'custom'
        this.id = saved.id
        this.name = saved.name
        this.layout = clone(saved.layout)
        this.editing = false
        await this.refreshCustomLayouts()
        useUiStore().notify('Dashboard saved')
        return true
      } catch (error) {
        useUiStore().notify(error?.message || 'Could not save the dashboard.', 'error')
        return false
      } finally {
        this.saving = false
      }
    },

    async saveAs(name) {
      if (this.saving) return false
      this.saving = true
      try {
        const record = await saveCustomLayoutAs(name, this.draft)
        this.kind = 'custom'
        this.id = record.id
        this.name = record.name
        this.layout = clone(record.layout)
        this.editing = false
        await this.refreshCustomLayouts()
        useUiStore().notify('New dashboard layout saved')
        return true
      } catch (error) {
        useUiStore().notify(error?.message || 'Could not save this layout.', 'error')
        return false
      } finally {
        this.saving = false
      }
    },

    async applyPreset(presetId) {
      try {
        await switchToPreset(presetId)
        await this.load()
        useUiStore().notify('Dashboard preset applied')
      } catch (error) {
        useUiStore().notify(error?.message || 'Could not switch preset.', 'error')
      }
    },

    async applyCustom(id) {
      try {
        await switchToCustomLayout(id)
        await this.load()
        useUiStore().notify('Dashboard layout loaded')
      } catch (error) {
        useUiStore().notify(error?.message || 'Could not switch layout.', 'error')
      }
    },

    async resetDefault() {
      try {
        await resetToDefault()
        await this.load()
        useUiStore().notify('Default dashboard restored')
      } catch (error) {
        useUiStore().notify(error?.message || 'Could not restore the default dashboard.', 'error')
      }
    },

    async removeCustom(id) {
      try {
        await deleteCustomLayout(id)
        await this.load()
        useUiStore().notify('Custom layout deleted')
      } catch (error) {
        useUiStore().notify(error?.message || 'Could not delete this layout.', 'error')
      }
    }
  }
})
