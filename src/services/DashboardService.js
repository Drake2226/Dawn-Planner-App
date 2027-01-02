// Persists dashboard layouts, active preset/custom selection and presets.
import * as dashboardRepo from 'src/database/repositories/dashboardRepository'
import { getSetting, setSetting } from 'src/database/repositories/settingsRepository'
import {
  DASHBOARD_PRESETS,
  DEFAULT_PRESET_ID,
  PRESET_MAP,
  createWidget,
  layoutFromPreset,
  normalizeDashboardLayout
} from 'src/utils/dashboardRegistry'

const ACTIVE_KEY = 'dashboard.active.v1'

export async function getActiveRef() {
  const stored = await getSetting(ACTIVE_KEY, null)
  if (stored && stored.kind === 'preset' && PRESET_MAP[stored.id]) return stored
  if (stored && stored.kind === 'custom' && stored.id) {
    const layout = await dashboardRepo.getDashboardLayout(stored.id)
    if (layout) return stored
  }
  return { kind: 'preset', id: DEFAULT_PRESET_ID }
}

export async function setActiveRef(ref) {
  const safe = ref?.kind === 'custom'
    ? { kind: 'custom', id: Number(ref.id) }
    : { kind: 'preset', id: PRESET_MAP[ref?.id] ? ref.id : DEFAULT_PRESET_ID }
  await setSetting(ACTIVE_KEY, safe)
  return safe
}

export async function listCustomLayouts() {
  return dashboardRepo.listDashboardLayouts()
}

export async function getActiveDashboard() {
  const ref = await getActiveRef()
  const customLayouts = await listCustomLayouts()
  if (ref.kind === 'custom') {
    const record = customLayouts.find(item => Number(item.id) === Number(ref.id))
    if (record) {
      return {
        kind: 'custom',
        id: record.id,
        name: record.name,
        layout: normalizeDashboardLayout(record.layout),
        presets: DASHBOARD_PRESETS,
        customLayouts
      }
    }
  }
  const preset = PRESET_MAP[ref.id] || PRESET_MAP[DEFAULT_PRESET_ID]
  return {
    kind: 'preset',
    id: preset.id,
    name: preset.name,
    layout: layoutFromPreset(preset.id),
    presets: DASHBOARD_PRESETS,
    customLayouts
  }
}

export async function saveDashboardLayout(layout, { name = 'My Dashboard' } = {}) {
  const normalized = normalizeDashboardLayout(layout)
  const ref = await getActiveRef()
  if (ref.kind === 'custom') {
    const existing = await dashboardRepo.getDashboardLayout(ref.id)
    if (existing) {
      const record = await dashboardRepo.updateDashboardLayout(ref.id, {
        layout: normalized,
        name: String(name || existing.name).trim() || existing.name
      })
      return { kind: 'custom', id: record.id, name: record.name, layout: normalized }
    }
  }
  const record = await dashboardRepo.createDashboardLayout(name, normalized)
  await setActiveRef({ kind: 'custom', id: record.id })
  return { kind: 'custom', id: record.id, name: record.name, layout: normalized }
}

export async function saveCustomLayoutAs(name, layout) {
  const trimmed = String(name || '').trim()
  if (!trimmed) throw new Error('Give this layout a name.')
  const record = await dashboardRepo.createDashboardLayout(trimmed, normalizeDashboardLayout(layout))
  await setActiveRef({ kind: 'custom', id: record.id })
  return record
}

export async function switchToPreset(presetId) {
  if (!PRESET_MAP[presetId]) throw new Error('Preset not found.')
  return setActiveRef({ kind: 'preset', id: presetId })
}

export async function switchToCustomLayout(id) {
  const record = await dashboardRepo.getDashboardLayout(id)
  if (!record) throw new Error('Layout not found.')
  return setActiveRef({ kind: 'custom', id: record.id })
}

export async function renameCustomLayout(id, name) {
  const trimmed = String(name || '').trim()
  if (!trimmed) throw new Error('Give this layout a name.')
  return dashboardRepo.updateDashboardLayout(id, { name: trimmed })
}

export async function deleteCustomLayout(id) {
  await dashboardRepo.deleteDashboardLayout(id)
  const ref = await getActiveRef()
  if (ref.kind === 'custom' && Number(ref.id) === Number(id)) {
    await setActiveRef({ kind: 'preset', id: DEFAULT_PRESET_ID })
  }
}

export async function resetToDefault() {
  return setActiveRef({ kind: 'preset', id: DEFAULT_PRESET_ID })
}

export function addWidgetToLayout(layout, type) {
  const normalized = normalizeDashboardLayout(layout)
  if (normalized.widgets.some(item => item.type === type)) {
    throw new Error('That widget is already on this dashboard.')
  }
  const widget = createWidget(type)
  return { widgets: [...normalized.widgets, widget] }
}

export function removeWidgetFromLayout(layout, type) {
  const normalized = normalizeDashboardLayout(layout)
  return { widgets: normalized.widgets.filter(item => item.type !== type) }
}

export function updateWidgetInLayout(layout, type, patch = {}) {
  const normalized = normalizeDashboardLayout(layout)
  const widgets = normalized.widgets.map(item => {
    if (item.type !== type) return item
    return {
      ...item,
      size: patch.size && ['small', 'wide'].includes(patch.size) ? patch.size : item.size,
      hidden: patch.hidden !== undefined ? Boolean(patch.hidden) : item.hidden,
      config: patch.config ? { ...item.config, ...patch.config } : item.config
    }
  })
  return normalizeDashboardLayout({ widgets })
}

export function moveWidgetInLayout(layout, fromIndex, toIndex) {
  const normalized = normalizeDashboardLayout(layout)
  const widgets = [...normalized.widgets]
  if (fromIndex < 0 || fromIndex >= widgets.length) return normalized
  const [item] = widgets.splice(fromIndex, 1)
  const target = Math.max(0, Math.min(widgets.length, toIndex))
  widgets.splice(target, 0, item)
  return { widgets }
}
