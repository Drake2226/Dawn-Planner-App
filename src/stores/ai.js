import { defineStore } from 'pinia'
import { getAiStatus, updateAiPreferences, syncAiReminders } from 'src/services/ai/gatewayService'

// Shared Dawn AI status/preferences so hub, feature pages and settings stay in
// sync. Secret tokens and provider keys are never kept in this store.
export const useAiStore = defineStore('ai', {
  state: () => ({
    status: null,
    loading: false,
    loadedAt: 0,
    error: ''
  }),

  getters: {
    preferences: state => state.status?.preferences || null,
    aiEnabled: state => Boolean(state.status?.preferences?.ai_enabled),
    hasProvider: state => Boolean(state.status?.hasUsableProvider),
    localOnly: state => !state.status?.preferences?.ai_enabled || !state.status?.hasUsableProvider,
    journalEnabled: state => Boolean(state.status?.preferences?.journal_analysis_enabled),
    journalEmotionEnabled: state => Boolean(state.status?.preferences?.journal_emotion_analysis_enabled),
    usage: state => state.status?.usage || { requests: 0, success: 0, failures: 0, fallbacks: 0, request_tokens: 0, response_tokens: 0, avg_latency_ms: 0 }
  },

  actions: {
    async refresh(force = false) {
      if (this.loading && !force) return this.status
      this.loading = true
      this.error = ''
      try {
        this.status = await getAiStatus()
        this.loadedAt = Date.now()
        return this.status
      } catch (error) {
        this.error = String(error?.message || 'Could not load Dawn AI status.')
        return this.status
      } finally {
        this.loading = false
      }
    },

    async savePreferences(patch) {
      const saved = await updateAiPreferences(patch)
      await this.refresh(true)
      return saved
    },

    async resyncReminders() {
      try {
        await syncAiReminders()
      } catch {
        // Reminders are best-effort.
      }
    },

    markStale() {
      this.loadedAt = 0
    }
  }
})
