import { defineStore } from 'pinia'
import { Preferences } from '@capacitor/preferences'
import { Dark } from 'quasar'
import { hashPin, randomHex, verifyPin } from 'src/utils/security'
import { normalizeTextSize } from 'src/utils/constants'
import {
  normalizeThemeMode,
  resolveTheme,
  themeColor
} from 'src/utils/theme'

export const SETTINGS_KEY = 'dawn.settings.v1'

let themeSwitchToken = 0
const systemThemeListeners = new WeakSet()

function systemPrefersDark() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches
  } catch {
    return false
  }
}

function applyDocumentTheme(resolved) {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  root.setAttribute('data-theme', resolved)
  const color = themeColor(resolved)
  const scheme = resolved === 'dark' ? 'dark' : 'only light'
  root.style.backgroundColor = color
  root.style.colorScheme = scheme
  // Update every theme-color tag: Android Chrome uses the first matching one
  // for the status bar, so they must all show the active app background color.
  const metas = document.querySelectorAll('meta[name="theme-color"]')
  metas.forEach(meta => meta.setAttribute('content', color))
  const schemeMeta = document.querySelector('meta[name="color-scheme"]')
  if (schemeMeta) schemeMeta.setAttribute('content', scheme)
}

function bindSystemThemeListener(store) {
  if (systemThemeListeners.has(store)) return
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
  const query = window.matchMedia('(prefers-color-scheme: dark)')
  const onChange = () => {
    if (store.theme === 'system') store.applyTheme()
  }
  if (typeof query.addEventListener === 'function') query.addEventListener('change', onChange)
  else if (typeof query.addListener === 'function') query.addListener(onChange)
  systemThemeListeners.add(store)
}

export function defaultSettings() {
  return {
    name: '',
    sex: '',
    theme: 'system',
    textSize: 'default',
    currency: 'PHP',
    location: { code: '0', label: 'Philippines', name: 'Philippines' },
    locale: 'en-PH',
    dateFormat: 'DD/MM/YYYY',
    timeFormat: '12h',
    weekStart: 1,
    calendarSyncEnabled: true,
    calendarAutoSync: true,
    conflictBufferMinutes: 15,
    workingHoursStart: '09:00',
    workingHoursEnd: '18:00',
    workingHoursDays: [1, 2, 3, 4, 5],
    defaultTaskMinutes: 30,
    locationRemindersEnabled: true,
    locationDefaultRadius: 150,
    locationCooldownMinutes: 30,
    gamification: true,
    gamificationChallenges: 3,
    gamificationQuests: 3,
    protectionMode: 'manual',
    protectionMaxDays: 3,
    protectionWindowDays: 2,
    protectionMinStreak: 3,
    protectionCost: 1,
    waterReminderTime: '10:00',
    notifications: {
      enabled: true,
      task: true,
      event: true,
      habit: true,
      goal: true,
      water: true,
      bill: true,
      subscription: true,
      debt: true,
      gratitude: true,
      meal: true,
      medication: true,
      selfCare: true,
      roadmap: true,
      goalReview: true,
      custom: true,
      location: true,
      ai: true,
      shopping: true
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
  const rawLocation = data.location && typeof data.location === 'object' ? data.location : null
  const locationLabel = rawLocation ? String(rawLocation.label || '').trim().slice(0, 120) : ''
  const location = locationLabel
    ? {
        code: String(rawLocation.code ?? '0').trim().slice(0, 12) || '0',
        label: locationLabel,
        name: String(rawLocation.name || locationLabel).trim().slice(0, 120) || locationLabel
      }
    : { ...defaults.location }
  return {
    ...defaults,
    ...data,
    sex,
    location,
    theme: normalizeThemeMode(data.theme),
    textSize: normalizeTextSize(data.textSize),
    notifications: { ...defaults.notifications, ...(data.notifications || {}) },
    lock,
    calendarSyncEnabled: data.calendarSyncEnabled !== false,
    calendarAutoSync: data.calendarAutoSync !== false,
    conflictBufferMinutes: clampSetting(data.conflictBufferMinutes, 0, 120, defaults.conflictBufferMinutes),
    workingHoursStart: normalizeTime(data.workingHoursStart, defaults.workingHoursStart),
    workingHoursEnd: normalizeTime(data.workingHoursEnd, defaults.workingHoursEnd),
    workingHoursDays: normalizeWeekdays(data.workingHoursDays, defaults.workingHoursDays),
    defaultTaskMinutes: clampSetting(data.defaultTaskMinutes, 5, 480, defaults.defaultTaskMinutes),
    locationRemindersEnabled: data.locationRemindersEnabled !== false,
    locationDefaultRadius: clampSetting(data.locationDefaultRadius, 20, 10000, defaults.locationDefaultRadius),
    locationCooldownMinutes: clampSetting(data.locationCooldownMinutes, 0, 1440, defaults.locationCooldownMinutes),
    gamificationChallenges: clampSetting(data.gamificationChallenges, 1, 6, defaults.gamificationChallenges),
    gamificationQuests: clampSetting(data.gamificationQuests, 1, 6, defaults.gamificationQuests),
    protectionMode: data.protectionMode === 'auto' ? 'auto' : 'manual',
    protectionMaxDays: clampSetting(data.protectionMaxDays, 1, 14, defaults.protectionMaxDays),
    protectionWindowDays: clampSetting(data.protectionWindowDays, 2, 7, defaults.protectionWindowDays),
    protectionMinStreak: clampSetting(data.protectionMinStreak, 1, 60, defaults.protectionMinStreak),
    protectionCost: clampSetting(data.protectionCost, 1, 5, defaults.protectionCost)
  }
}

function clampSetting(value, min, max, fallback) {
  const number = Math.round(Number(value))
  if (!Number.isFinite(number)) return fallback
  return Math.min(max, Math.max(min, number))
}

function normalizeTime(value, fallback) {
  const match = String(value || '').match(/^(\d{2}):(\d{2})/)
  if (!match) return fallback
  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (hours > 23 || minutes > 59) return fallback
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
}

function normalizeWeekdays(value, fallback) {
  if (!Array.isArray(value)) return [...fallback]
  const days = [...new Set(value.map(Number).filter(day => Number.isInteger(day) && day >= 0 && day <= 6))].sort()
  return days.length ? days : [...fallback]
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
        location: { ...this.location },
        locale: this.locale,
        dateFormat: this.dateFormat,
        timeFormat: this.timeFormat,
        weekStart: this.weekStart,
        calendarSyncEnabled: this.calendarSyncEnabled,
        calendarAutoSync: this.calendarAutoSync,
        conflictBufferMinutes: this.conflictBufferMinutes,
        workingHoursStart: this.workingHoursStart,
        workingHoursEnd: this.workingHoursEnd,
        workingHoursDays: [...this.workingHoursDays],
        defaultTaskMinutes: this.defaultTaskMinutes,
        locationRemindersEnabled: this.locationRemindersEnabled,
        locationDefaultRadius: this.locationDefaultRadius,
        locationCooldownMinutes: this.locationCooldownMinutes,
        gamification: this.gamification,
        gamificationChallenges: this.gamificationChallenges,
        gamificationQuests: this.gamificationQuests,
        protectionMode: this.protectionMode,
        protectionMaxDays: this.protectionMaxDays,
        protectionWindowDays: this.protectionWindowDays,
        protectionMinStreak: this.protectionMinStreak,
        protectionCost: this.protectionCost,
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
      // Apply visual settings before waiting on the Preferences bridge so the
      // UI responds immediately; saving happens in the background of this await.
      if ('theme' in patch) this.applyTheme()
      if ('textSize' in patch) this.applyTextSize()
      await this.persist()
    },

    applyTheme() {
      const mode = normalizeThemeMode(this.theme)
      this.theme = mode
      const theme = mode === 'system' ? 'auto' : mode === 'dark'
      if (typeof document === 'undefined') {
        Dark.set(theme)
        return
      }
      const root = document.documentElement
      const resolved = resolveTheme(mode, systemPrefersDark())
      const token = ++themeSwitchToken
      // Pause CSS transitions for one painted frame so switching themes is an
      // instant repaint instead of animating every surface at once.
      root.classList.add('theme-switching')
      Dark.set(theme)
      bindSystemThemeListener(this)
      // Keep <html> and theme-color in sync so the root canvas and status bar
      // repaint together. The manifest is only swapped by the pre-paint script
      // on the next launch; rewriting it here can trigger an unnecessary fetch.
      applyDocumentTheme(resolved)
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
