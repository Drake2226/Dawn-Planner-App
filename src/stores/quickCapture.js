import { defineStore } from 'pinia'
import {
  archiveInboxCapture,
  convertCaptureToJournal,
  convertCaptureToNote,
  convertCaptureToTask,
  deleteInboxCapture,
  getCaptureCount,
  listInboxCaptures,
  restoreInboxCapture,
  updateInboxCapture
} from 'src/services/QuickCaptureService'
import { useUiStore } from 'src/stores/ui'

export const useQuickCaptureStore = defineStore('quickCapture', {
  state: () => ({
    captures: [],
    loading: false,
    loaded: false,
    error: '',
    filter: 'inbox',
    type: 'all',
    search: '',
    inboxCount: 0,
    busyId: null
  }),

  actions: {
    async load() {
      this.loading = true
      this.error = ''
      try {
        this.captures = await listInboxCaptures({
          status: this.filter,
          type: this.type,
          search: this.search,
          limit: 400
        })
        this.inboxCount = await getCaptureCount('inbox')
        this.loaded = true
      } catch (error) {
        this.error = error?.message || 'Could not load captures.'
      } finally {
        this.loading = false
      }
    },

    async refreshCount() {
      try { this.inboxCount = await getCaptureCount('inbox') } catch { /* keep previous */ }
    },

    async run(id, action) {
      if (this.busyId) return
      this.busyId = id
      try {
        await action()
        await this.load()
      } catch (error) {
        useUiStore().notify(error?.message || 'Capture could not be updated.', 'error')
      } finally {
        this.busyId = null
      }
    },

    update(id, patch) {
      return this.run(id, async () => {
        await updateInboxCapture(id, patch)
        useUiStore().notify('Capture updated')
      })
    },

    archive(id) {
      return this.run(id, async () => {
        await archiveInboxCapture(id)
        useUiStore().notify('Capture archived')
      })
    },

    restore(id) {
      return this.run(id, async () => {
        await restoreInboxCapture(id)
        useUiStore().notify('Capture moved back to inbox')
      })
    },

    remove(id) {
      return this.run(id, async () => {
        await deleteInboxCapture(id)
        useUiStore().notify('Capture deleted')
      })
    },

    convertToTask(id, overrides = {}) {
      return this.run(id, () => convertCaptureToTask(id, overrides))
    },

    convertToJournal(id, overrides = {}) {
      return this.run(id, () => convertCaptureToJournal(id, overrides))
    },

    convertToNote(id) {
      return this.run(id, () => convertCaptureToNote(id))
    }
  }
})
