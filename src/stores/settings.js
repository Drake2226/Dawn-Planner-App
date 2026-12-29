import { defineStore } from 'pinia'
import { Preferences } from '@capacitor/preferences'
import { Dark } from 'quasar'
import { hashPin, randomHex, verifyPin } from 'src/utils/security'

export const SETTINGS_KEY = 'dawn.settings.v1'

export function defaultSettings() {
  return {
    name: '',
    sex: '',
    theme: 'system',
    currency: 'PHP',
    locale: 'en-PH',
    dateFormat: 'DD/MM/YYYY',
    timeFormat: '12h',
    weekStart: 1,
    gamification: true,
    waterReminderTime: '10:00',
    notifications: {
      enabled: true,
      task: true,
      event: true,
      habit: true,
      goal: true,
      water: true,
      custom: true
    },
    lock: {
      enabled: false,
      pinHash: '',
      salt: '',
      pinLength: 0,
      lockOnResume: true
    }
  }
}

function normalize(raw) {
  const defaults = defaultSettings()
  const data = raw && typeof raw === 'object' ? raw : {}
  const sex = data.sex === 'female' || data.sex === 'male' ? data.sex : ''
  return {
    ...defaults,
    ...data,
    sex,
    notifications: { ...defaults.notifications, ...(data.notifications || {}) },
    lock: { ...defaults.lock, ...(data.lock || {}) }
  }
}

export const useSettingsStore = defineStore('settings', {
  state: () => ({
    ...defaultSettings(),
    loaded: false
  }),

  actions: {
    async load() {
      try {
        const { value } = await Preferences.get({ key: SETTINGS_KEY })
        const parsed = value ? JSON.parse(value) : null
        Object.assign(this, normalize(parsed))
      } catch {
        Object.assign(this, defaultSettings())
      }
      this.loaded = true
      this.applyTheme()
    },

    snapshot() {
      return {
        name: this.name,
        sex: this.sex === 'female' || this.sex === 'male' ? this.sex : '',
        theme: this.theme,
        currency: this.currency,
        locale: this.locale,
        dateFormat: this.dateFormat,
        timeFormat: this.timeFormat,
        weekStart: this.weekStart,
        gamification: this.gamification,
        waterReminderTime: this.waterReminderTime,
        notifications: { ...this.notifications },
        lock: { ...this.lock }
      }
    },

    async persist() {
      try {
        await Preferences.set({ key: SETTINGS_KEY, value: JSON.stringify(this.snapshot()) })
      } catch (error) {
        console.warn('Settings could not be saved:', error)
      }
    },

    async update(patch = {}) {
      if (patch.notifications) {
        this.notifications = { ...this.notifications, ...patch.notifications }
      }
      if (patch.lock) {
        this.lock = { ...this.lock, ...patch.lock }
      }
      for (const [key, value] of Object.entries(patch)) {
        if (key === 'notifications' || key === 'lock' || key === 'loaded') continue
        this[key] = value
      }
      await this.persist()
      if ('theme' in patch) this.applyTheme()
    },

    applyTheme() {
      const theme = this.theme === 'system' ? 'auto' : this.theme === 'dark'
      Dark.set(theme)
      if (typeof document !== 'undefined') {
        const meta = document.querySelector('meta[name="theme-color"]')
        const isDark = Dark.isActive
        if (meta) meta.setAttribute('content', isDark ? '#2A2830' : '#FFF8EF')
      }
    },

    async setLockPin(pin) {
      const clean = String(pin || '')
      if (!/^\d{4,6}$/.test(clean)) {
        throw new Error('Use a PIN with 4 to 6 digits.')
      }
      const salt = randomHex(16)
      const pinHash = await hashPin(clean, salt)
      await this.update({ lock: { enabled: true, pinHash, salt, pinLength: clean.length, lockOnResume: this.lock.lockOnResume } })
    },

    async disableLock(pin) {
      const valid = await verifyPin(String(pin || ''), this.lock.salt, this.lock.pinHash)
      if (!valid) throw new Error('That PIN is not correct.')
      await this.update({ lock: { enabled: false, pinHash: '', salt: '', pinLength: 0 } })
    },

    async verifyLockPin(pin) {
      return verifyPin(String(pin || ''), this.lock.salt, this.lock.pinHash)
    },

    async resetAll() {
      Object.assign(this, defaultSettings())
      await Preferences.remove({ key: SETTINGS_KEY })
      this.applyTheme()
    }
  }
})
