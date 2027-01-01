import { defineStore } from 'pinia'
import {
  listReminders,
  saveReminder,
  deleteReminder as deleteReminderService,
  toggleReminder as toggleReminderService,
  checkNow,
  startMonitoring,
  stopMonitoring,
  isMonitoring,
  getMonitoringError,
  getLastPosition,
  describePermission
} from 'src/services/LocationReminderService'
import {
  listSavedLocations,
  createSavedLocation,
  updateSavedLocation,
  deleteSavedLocation
} from 'src/services/SavedLocationService'

function friendlyError(error, fallback) {
  return error?.message || fallback
}

export const useLocationRemindersStore = defineStore('locationReminders', {
  state: () => ({
    reminders: [],
    savedLocations: [],
    permission: { granted: false, status: 'prompt', background: { supported: false, message: '' }, notificationsGranted: false },
    monitoring: false,
    monitoringError: '',
    lastPosition: null,
    checking: false,
    loading: false,
    busy: false,
    error: ''
  }),

  getters: {
    enabledReminders: state => state.reminders.filter(reminder => Number(reminder.enabled)),
    remindersByLocation: state => {
      const map = {}
      for (const reminder of state.reminders) {
        if (!reminder.location_id) continue
        const key = Number(reminder.location_id)
        if (!map[key]) map[key] = []
        map[key].push(reminder)
      }
      return map
    }
  },

  actions: {
    async refresh() {
      this.loading = true
      this.error = ''
      try {
        const [reminders, savedLocations, permission] = await Promise.all([
          listReminders(),
          listSavedLocations(),
          describePermission()
        ])
        this.reminders = reminders
        this.savedLocations = savedLocations
        this.permission = permission
        this.monitoring = isMonitoring()
        this.monitoringError = getMonitoringError()
        this.lastPosition = getLastPosition()
      } catch (error) {
        this.error = friendlyError(error, 'Location reminders could not be loaded.')
      } finally {
        this.loading = false
      }
    },

    async refreshPermission() {
      try {
        this.permission = await describePermission()
      } catch {
        // Keep the previous permission state.
      }
    },

    async saveReminder(data, id = null) {
      this.busy = true
      this.error = ''
      try {
        const saved = await saveReminder(data, { id })
        await this.refresh()
        return saved
      } catch (error) {
        this.error = friendlyError(error, 'The location reminder could not be saved.')
        throw error
      } finally {
        this.busy = false
      }
    },

    async removeReminder(id) {
      await deleteReminderService(id)
      await this.refresh()
    },

    async toggleReminder(id, enabled) {
      await toggleReminderService(id, enabled)
      await this.refresh()
    },

    async saveLocation(data, id = null) {
      this.busy = true
      this.error = ''
      try {
        const saved = id
          ? await updateSavedLocation(id, data)
          : await createSavedLocation(data)
        await this.refresh()
        return saved
      } catch (error) {
        this.error = friendlyError(error, 'The location could not be saved.')
        throw error
      } finally {
        this.busy = false
      }
    },

    async removeLocation(id) {
      await deleteSavedLocation(id)
      await this.refresh()
    },

    async checkNow() {
      this.checking = true
      this.error = ''
      try {
        const result = await checkNow()
        this.lastPosition = getLastPosition()
        return result
      } catch (error) {
        this.error = friendlyError(error, 'Your location could not be checked right now.')
        throw error
      } finally {
        this.checking = false
      }
    },

    async startMonitoring({ requestPermission = true } = {}) {
      const result = await startMonitoring({ requestPermission })
      this.monitoring = Boolean(result.monitoring)
      this.monitoringError = result.error || ''
      await this.refreshPermission()
      return result
    },

    stopMonitoring() {
      stopMonitoring()
      this.monitoring = false
    }
  }
})
