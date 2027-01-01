import { defineStore } from 'pinia'
import {
  listConflicts,
  conflictStats,
  resolveConflict,
  dismissConflict,
  reopenConflict,
  conflictHistory,
  suggestSlots
} from 'src/services/ConflictService'

function friendlyError(error, fallback) {
  return error?.message || fallback
}

export const useCalendarConflictsStore = defineStore('calendarConflicts', {
  state: () => ({
    conflicts: [],
    stats: {
      total: 0,
      upcoming: 0,
      highPriority: 0,
      resolved: 0,
      unresolved: 0,
      dismissed: 0,
      open: 0,
      highUnresolved: 0,
      upcomingOpen: 0,
      bySeverity: { high: 0, medium: 0, low: 0 },
      bySource: {},
      nextConflicts: []
    },
    filters: {
      status: '',
      severity: '',
      source: '',
      from: '',
      to: '',
      upcoming: false
    },
    suggestions: [],
    history: [],
    busyId: null,
    loading: false,
    suggesting: false,
    error: '',
    lastLoadedAt: 0
  }),

  getters: {
    activeFiltersActive: state => Boolean(state.filters.status || state.filters.severity || state.filters.source || state.filters.from || state.filters.to || state.filters.upcoming),
    unresolvedCount: state => state.stats.unresolved || 0
  },

  actions: {
    async refresh({ now = new Date() } = {}) {
      this.loading = true
      this.error = ''
      try {
        const f = this.filters
        const filters = {}
        if (f.status) filters.status = f.status
        if (f.severity) filters.severity = f.severity
        if (f.source) filters.source = f.source
        if (f.from) filters.from = f.from
        if (f.to) filters.to = f.to
        if (f.upcoming) filters.upcoming = true
        const [conflicts, stats] = await Promise.all([
          listConflicts({ ...filters, limit: 200 }),
          conflictStats(now)
        ])
        this.conflicts = conflicts
        this.stats = stats
        this.lastLoadedAt = Date.now()
      } catch (error) {
        this.error = friendlyError(error, 'Conflicts could not be loaded.')
      } finally {
        this.loading = false
      }
    },

    setFilters(patch = {}) {
      this.filters = { ...this.filters, ...patch }
      return this.refresh()
    },

    async resolve(id, data = {}) {
      this.busyId = id
      try {
        const updated = await resolveConflict(id, data)
        await this.refresh()
        return updated
      } catch (error) {
        this.error = friendlyError(error, 'The conflict could not be resolved.')
        throw error
      }
    },

    async dismiss(id, note = '') {
      try {
        const updated = await dismissConflict(id, note)
        await this.refresh()
        return updated
      } catch (error) {
        this.error = friendlyError(error, 'The conflict could not be dismissed.')
        throw error
      }
    },

    async reopen(id, note = '') {
      try {
        const updated = await reopenConflict(id, note)
        await this.refresh()
        return updated
      } catch (error) {
        this.error = friendlyError(error, 'The conflict could not be reopened.')
        throw error
      }
    },

    async loadHistory(id) {
      try {
        this.history = await conflictHistory(id)
      } catch {
        this.history = []
      }
      return this.history
    },

    async suggest(candidate, options = {}) {
      this.suggesting = true
      this.error = ''
      try {
        this.suggestions = await suggestSlots(candidate, options)
        return this.suggestions
      } catch (error) {
        this.error = friendlyError(error, 'Available times could not be calculated.')
        this.suggestions = []
        return []
      } finally {
        this.suggesting = false
      }
    },

    clearSuggestions() {
      this.suggestions = []
    }
  }
})
