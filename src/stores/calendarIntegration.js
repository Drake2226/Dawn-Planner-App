import { defineStore } from 'pinia'
import {
  listAccounts,
  listCalendars,
  listSyncHistory,
  listSyncConflicts,
  syncAccount as syncAccountService,
  syncAll as syncAllService,
  disconnectAccount,
  toggleAccountSync,
  updateAccountDetails,
  updateCalendarSelection,
  toggleCalendarVisibility,
  resolveSyncConflict,
  beginOAuthConnect,
  completeOAuthCallback,
  connectIcsFeed,
  listSyncQueue
} from 'src/services/ExternalCalendarService'

function friendlyError(error, fallback) {
  return error?.message || fallback
}

export const useCalendarIntegrationStore = defineStore('calendarIntegration', {
  state: () => ({
    accounts: [],
    calendars: [],
    history: [],
    syncConflicts: [],
    queue: [],
    loading: false,
    syncing: false,
    error: '',
    lastLoadedAt: 0
  }),

  getters: {
    connectedAccounts: state => state.accounts.filter(account => account.auth_status === 'connected'),
    needsReauthAccounts: state => state.accounts.filter(account => account.auth_status === 'needs_reauth'),
    visibleCalendarIds: state => state.calendars.filter(calendar => Number(calendar.visible)).map(calendar => Number(calendar.id)),
    writableCalendars: state => state.calendars.filter(calendar => Number(calendar.can_write) && Number(calendar.sync_enabled) && ['two_way', 'write'].includes(String(calendar.sync_direction))),
    openSyncConflicts: state => state.syncConflicts.filter(conflict => conflict.status === 'open')
  },

  actions: {
    async refresh() {
      this.loading = true
      this.error = ''
      try {
        const [accounts, calendars, history, syncConflicts] = await Promise.all([
          listAccounts(),
          listCalendars(),
          listSyncHistory(null, 20),
          listSyncConflicts()
        ])
        this.accounts = accounts
        this.calendars = calendars
        this.history = history
        this.syncConflicts = syncConflicts
        try {
          this.queue = await listSyncQueue()
        } catch {
          this.queue = []
        }
        this.lastLoadedAt = Date.now()
      } catch (error) {
        this.error = friendlyError(error, 'Calendar integration could not be loaded.')
      } finally {
        this.loading = false
      }
    },

    async beginConnect(provider) {
      this.error = ''
      try {
        return await beginOAuthConnect(provider)
      } catch (error) {
        this.error = friendlyError(error, 'Sign-in could not start.')
        throw error
      }
    },

    async completeConnect(callbackUrl) {
      const result = await completeOAuthCallback(callbackUrl)
      await this.refresh()
      return result
    },

    async connectFeed(payload) {
      this.error = ''
      try {
        const result = await connectIcsFeed(payload)
        await this.refresh()
        return result
      } catch (error) {
        this.error = friendlyError(error, 'The ICS feed could not be added.')
        throw error
      }
    },

    async disconnect(accountId, options = {}) {
      await disconnectAccount(accountId, options)
      await this.refresh()
    },

    async setAccountSync(accountId, enabled) {
      await toggleAccountSync(accountId, enabled)
      await this.refresh()
    },

    async setAccountDetails(accountId, patch) {
      await updateAccountDetails(accountId, patch)
      await this.refresh()
    },

    async setCalendarSelection(calendarId, patch) {
      await updateCalendarSelection(calendarId, patch)
      await this.refresh()
    },

    async setCalendarVisibility(calendarId, visible) {
      await toggleCalendarVisibility(calendarId, visible)
      this.calendars = this.calendars.map(calendar =>
        Number(calendar.id) === Number(calendarId) ? { ...calendar, visible: visible ? 1 : 0 } : calendar
      )
    },

    async syncAccount(accountId, options = {}) {
      this.syncing = true
      this.error = ''
      try {
        const result = await syncAccountService(accountId, options)
        await this.refresh()
        return result
      } catch (error) {
        this.error = friendlyError(error, 'Calendar sync failed.')
        throw error
      } finally {
        this.syncing = false
      }
    },

    async syncAll(options = {}) {
      this.syncing = true
      this.error = ''
      try {
        const result = await syncAllService(options)
        await this.refresh()
        return result
      } catch (error) {
        this.error = friendlyError(error, 'Calendar sync failed.')
        throw error
      } finally {
        this.syncing = false
      }
    },

    async resolveConflict(conflictId, choice) {
      const result = await resolveSyncConflict(conflictId, choice)
      await this.refresh()
      return result
    }
  }
})
