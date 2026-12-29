import { defineStore } from 'pinia'
import { Preferences } from '@capacitor/preferences'
import { Dark } from 'quasar'
import { hashPin, randomHex, verifyPin } from 'src/utils/security'
import { normalizeTextSize } from 'src/utils/constants'

export const SETTINGS_KEY = 'dawn.settings.v1'

let themeSwitchToken = 0

export function defaultSettings() {
  return {
    name: '',
    sex: '',
    theme: 'system',
    textSize: 'default',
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
      lockOnResume: true,
      biometric: false,
      biometricId: ''
    }
  }
}

function normalize(raw) {
  const defaults = defaultSettings()
  const data = raw && typeof raw === 'object' ? raw : {}
  const sex = data.sex === 'female' || data.sex === 'male' ? data.sex : ''
  const lock = {
    ...defaults.lock,
    ...(data.lock && typeof data.lock === 'object' ? data.lock : {})
  }
  lock.enabled = Boolean(lock.enabled)
  lock.biometric = Boolean(lock.biometric) && lock.enabled
  lock.biometricId = lock.biometric && typeof lock.biometricId === 'string' ? lock.biometricId : ''
  return {
    ...defaults,
    ...data,
    sex,
    textSize: normalizeTextSize(data.textSize),
    notifications: { ...defaults.notifications, ...(data.notifications || {}) },
    lock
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
      this.applyTextSize()
      this.applyTheme()
    },

    snapshot() {
      return {
        name: this.name,
        sex: this.sex === 'female' || this.sex === 'male' ? this.sex : '',
        theme: this.theme,
        textSize: normalizeTextSize(this.textSize),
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
      if ('textSize' in patch) this.applyTextSize()
    },

    applyTheme() {
      const theme = this.theme === 'system' ? 'auto' : this.theme === 'dark'
      if (typeof document === 'undefined') {
        Dark.set(theme)
        return
      }
      const root = document.documentElement
      const token = ++themeSwitchToken
      // Pause CSS transitions for one painted frame so switching themes is an
      // instant repaint instead of animating every surface at once.
      root.classList.add('theme-switching')
      Dark.set(theme)
      const meta = document.querySelector('meta[name="theme-color"]')
      if (meta) meta.setAttribute('content', Dark.isActive ? '#2A2830' : '#FFF8EF')
      const release = () => {
        if (token === themeSwitchToken) root.classList.remove('theme-switching')
      }
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => requestAnimationFrame(release))
      } else {
        release()
      }
    },

    applyTextSize() {
      if (typeof document === 'undefined') return
      const size = normalizeTextSize(this.textSize)
      this.textSize = size
      document.documentElement.setAttribute('data-text-size', size)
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
      await this.update({
        lock: { enabled: false, pinHash: '', salt: '', pinLength: 0, biometric: false, biometricId: '' }
      })
    },

    async verifyLockPin(pin) {
      return verifyPin(String(pin || ''), this.lock.salt, this.lock.pinHash)
    },

    async resetAll() {
      Object.assign(this, defaultSettings())
      await Preferences.remove({ key: SETTINGS_KEY })
      this.applyTextSize()
      this.applyTheme()
    }
  }
})
