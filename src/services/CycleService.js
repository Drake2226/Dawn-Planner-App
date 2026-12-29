import * as cycleRepo from 'src/database/repositories/cycleRepository'
import { getSetting, setSetting } from 'src/database/repositories/settingsRepository'
import { piniaInstance } from 'src/stores'
import { useUiStore } from 'src/stores/ui'
import { DEFAULT_CYCLE_SETTINGS, CYCLE_SYMPTOM_MAP } from 'src/utils/constants'
import { buildCycleOverview, normalizeCycleSettings } from 'src/utils/cycle'
import { isValidISO, todayISO } from 'src/utils/dates'

export const CYCLE_SETTINGS_KEY = 'cycle_settings'

function uiRef() {
  return useUiStore(piniaInstance)
}

export async function getCycleSettings() {
  const saved = await getSetting(CYCLE_SETTINGS_KEY, null)
  return normalizeCycleSettings({ ...DEFAULT_CYCLE_SETTINGS, ...(saved && typeof saved === 'object' ? saved : {}) })
}

export async function saveCycleSettings(input = {}) {
  const settings = normalizeCycleSettings(input)
  await setSetting(CYCLE_SETTINGS_KEY, settings)
  uiRef().bump()
  return settings
}

export async function getCycleDay(date) {
  return cycleRepo.getCycleLog(date)
}

export async function getCycleOverview(today = todayISO()) {
  const [logs, settings] = await Promise.all([
    cycleRepo.getAllCycleLogs(),
    getCycleSettings()
  ])
  return { ...buildCycleOverview(logs, settings, today), settings }
}

export async function saveCycleDay(date, form = {}) {
  if (!isValidISO(date)) throw new Error('Choose a valid date for your cycle log.')
  const flow = ['none', 'light', 'medium', 'heavy'].includes(form.flow) ? form.flow : 'none'
  const symptoms = (Array.isArray(form.symptoms) ? form.symptoms : [])
    .filter(value => CYCLE_SYMPTOM_MAP[value])
  const saved = await cycleRepo.upsertCycleLog(date, {
    flow,
    symptoms,
    note: String(form.note || '').trim().slice(0, 140)
  })
  uiRef().bump()
  return saved
}

export async function clearCycleDay(date) {
  if (!isValidISO(date)) throw new Error('Choose a valid date to clear.')
  await cycleRepo.deleteCycleLog(date)
  uiRef().bump()
}

export function formatCycleLogSummary(log) {
  if (!log) return 'Nothing logged'
  const parts = []
  parts.push(log.flow === 'none' ? 'No flow' : `${String(log.flow).charAt(0).toUpperCase()}${String(log.flow).slice(1)} flow`)
  const symptoms = Array.isArray(log.symptoms) ? log.symptoms : []
  if (symptoms.length) {
    parts.push(symptoms.map(value => CYCLE_SYMPTOM_MAP[value]?.label || value).join(', '))
  }
  return parts.join(' · ')
}
