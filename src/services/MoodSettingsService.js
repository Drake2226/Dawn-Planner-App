import { defineStore } from 'pinia'
import * as repo from 'src/database/repositories/moodSettingsRepository'
import { JOURNAL_DEFAULT_MOODS } from 'src/database/schema/journalSchema'
import { MOODS } from 'src/utils/constants'

const FALLBACK_MOODS = MOODS.map(mood => ({
  mood_key: mood.value,
  label: mood.label,
  emoji: mood.emoji,
  color: mood.color,
  score: 0,
  sentiment: 'neutral',
  is_custom: 0
}))

export const MOOD_SENTIMENTS = [
  { value: 'positive', label: 'Positive' },
  { value: 'neutral', label: 'Neutral' },
  { value: 'negative', label: 'Negative' }
]

export function defaultMoodRows() {
  return JOURNAL_DEFAULT_MOODS.map(mood => ({
    mood_key: mood.key,
    label: mood.label,
    emoji: mood.emoji,
    color: mood.color,
    score: mood.score,
    sentiment: mood.sentiment,
    is_custom: 0,
    sort_order: mood.sort
  }))
}

export function normalizeHexColor(value, fallback = '#E3DEE2') {
  const clean = String(value || '').trim()
  return /^#[0-9a-fA-F]{6}$/.test(clean) ? clean : fallback
}

export function normalizeMoodKey(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40)
}

export function moodRowToMeta(row) {
  return {
    value: row.mood_key,
    key: row.mood_key,
    id: row.id,
    label: row.label,
    emoji: row.emoji || '🙂',
    color: row.color || '#E3DEE2',
    score: Number(row.score) || 0,
    sentiment: ['positive', 'neutral', 'negative'].includes(row.sentiment) ? row.sentiment : 'neutral',
    is_custom: Number(row.is_custom) ? 1 : 0,
    sort_order: Number(row.sort_order) || 0
  }
}

export function fallbackMoodMeta(key) {
  const defaults = defaultMoodRows()
  const row = defaults.find(mood => mood.mood_key === key)
  if (row) return moodRowToMeta({ ...row, id: null })
  return {
    value: key || 'unknown',
    key: key || 'unknown',
    id: null,
    label: String(key || 'Unknown').replace(/_/g, ' '),
    emoji: '🙂',
    color: '#E3DEE2',
    score: 0,
    sentiment: 'neutral',
    is_custom: 0
  }
}

export const useMoodStore = defineStore('moods', {
  state: () => ({
    moods: defaultMoodRows().map(row => moodRowToMeta(row)),
    loaded: false,
    loading: null
  }),

  getters: {
    moodMap: state => Object.fromEntries(state.moods.map(mood => [mood.value, mood])),
    moodOptions: state => state.moods,
    byKey: state => key => state.moods.find(mood => mood.value === key) || null
  },

  actions: {
    async load(force = false) {
      if (this.loaded && !force) return this.moods
      if (this.loading && !force) return this.loading
      this.loading = (async () => {
        try {
          const rows = await repo.listMoodSettings()
          if (rows.length) this.moods = rows.map(moodRowToMeta)
          else this.moods = defaultMoodRows().map(row => moodRowToMeta(row))
          this.loaded = true
        } catch (error) {
          console.warn('[Dawn Planner] Mood settings could not be loaded, using defaults.')
          if (!this.moods.length) this.moods = defaultMoodRows().map(row => moodRowToMeta(row))
        } finally {
          this.loading = null
        }
        return this.moods
      })()
      return this.loading
    },

    async refresh() {
      this.loaded = false
      return this.load(true)
    },

    meta(key) {
      return this.moodMap[key] || fallbackMoodMeta(key)
    },

    label(key) {
      return this.meta(key).label
    },

    color(key) {
      return this.meta(key).color
    },

    emoji(key) {
      return this.meta(key).emoji
    }
  }
})

export async function listMoodOptions() {
  const rows = await repo.listMoodSettings()
  return (rows.length ? rows : defaultMoodRows().map((row, index) => ({ ...row, id: null, sort_order: index }))).map(moodRowToMeta)
}

export async function saveMoodSetting(id, patch) {
  const existing = await repo.getMoodSetting(id)
  if (!existing) throw new Error('That mood could not be found.')
  const payload = {}
  if (patch.label !== undefined) {
    const label = String(patch.label || '').trim().slice(0, 32)
    if (!label) throw new Error('Give this mood a short name.')
    payload.label = label
  }
  if (patch.emoji !== undefined) payload.emoji = String(patch.emoji || '').trim().slice(0, 8) || '🙂'
  if (patch.color !== undefined) payload.color = normalizeHexColor(patch.color, existing.color)
  if (patch.score !== undefined) {
    const score = Number(patch.score)
    if (!Number.isFinite(score)) throw new Error('Enter a numeric mood score.')
    payload.score = Math.max(-3, Math.min(3, score))
  }
  if (patch.sentiment !== undefined) {
    if (!['positive', 'neutral', 'negative'].includes(patch.sentiment)) throw new Error('Choose a valid mood group.')
    payload.sentiment = patch.sentiment
  }
  await repo.updateMoodSetting(id, payload)
}

export async function addCustomMood({ label, emoji = '🙂', color = '#E3DEE2', score = 0, sentiment = 'neutral' }) {
  const cleanLabel = String(label || '').trim().slice(0, 32)
  if (!cleanLabel) throw new Error('Give the new mood a short name.')
  let key = normalizeMoodKey(cleanLabel)
  if (!key) key = `mood_${Date.now()}`
  const existing = await repo.listMoodSettings()
  if (existing.some(row => row.mood_key === key)) key = `${key}_${Date.now().toString().slice(-4)}`
  if (existing.some(row => String(row.label || '').toLowerCase() === cleanLabel.toLowerCase())) {
    throw new Error('A mood with that name already exists.')
  }
  if (!['positive', 'neutral', 'negative'].includes(sentiment)) throw new Error('Choose a valid mood group.')
  const maxSort = existing.reduce((max, row) => Math.max(max, Number(row.sort_order) || 0), 0)
  return repo.createMoodSetting({
    mood_key: key,
    label: cleanLabel,
    emoji: String(emoji || '').trim().slice(0, 8) || '🙂',
    color: normalizeHexColor(color),
    score: Math.max(-3, Math.min(3, Number(score) || 0)),
    sentiment,
    is_custom: 1,
    sort_order: maxSort + 1
  })
}

export async function deleteCustomMood(id) {
  const existing = await repo.getMoodSetting(id)
  if (!existing) return
  if (!Number(existing.is_custom)) throw new Error('Default moods can be edited, but not deleted.')
  await repo.deleteMoodSetting(id)
}

export async function restoreDefaultMoods() {
  const defaults = defaultMoodRows()
  const existing = await repo.listMoodSettings()
  for (const row of existing) {
    if (Number(row.is_custom)) {
      await repo.deleteMoodSetting(row.id)
    }
  }
  for (const row of defaults) {
    const current = existing.find(item => item.mood_key === row.mood_key)
    if (current) {
      await repo.updateMoodSetting(current.id, {
        label: row.label,
        emoji: row.emoji,
        color: row.color,
        score: row.score,
        sentiment: row.sentiment,
        sort_order: row.sort_order
      })
    } else {
      await repo.createMoodSetting(row)
    }
  }
}
