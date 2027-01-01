import * as journalRepo from 'src/database/repositories/journalRepository'
import { piniaInstance } from 'src/stores'
import { useSettingsStore } from 'src/stores/settings'
import { useUiStore } from 'src/stores/ui'
import { useMoodStore } from 'src/services/MoodSettingsService'
import { isValidISO, todayISO } from 'src/utils/dates'
import { sanitizeRichHtml } from 'src/utils/html'
import { evaluateAchievements, revokeActivity, trackActivity } from 'src/services/GamificationService'
import { deleteJournalFile } from 'src/services/JournalStorage'

export const JOURNAL_ENTRY_TYPES = ['text', 'voice', 'photo', 'guided', 'gratitude']
export const JOURNAL_ENTRY_TYPE_LABELS = {
  text: 'Journal',
  voice: 'Voice',
  photo: 'Photo',
  guided: 'Guided',
  gratitude: 'Gratitude'
}

function uiRef() {
  return useUiStore(piniaInstance)
}

function settingsRef() {
  return useSettingsStore(piniaInstance)
}

export function normalizeTags(tags) {
  const list = Array.isArray(tags) ? tags : String(tags || '').split(',')
  return [...new Set(list.map(tag => String(tag).trim()).filter(Boolean))].join(', ')
}

export function normalizeMoodIntensity(value) {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  if (!Number.isFinite(number)) return null
  return Math.min(5, Math.max(1, Math.round(number)))
}

export function normalizeLocation(value) {
  return String(value ?? '').trim().slice(0, 200)
}

export async function getValidMoodKeys() {
  try {
    const store = useMoodStore(piniaInstance)
    await store.load()
    return new Set(store.moods.map(mood => mood.value))
  } catch {
    return new Set()
  }
}

export async function getJournalEntryWithAttachments(id) {
  const entry = await journalRepo.getJournalEntry(id)
  if (!entry) return null
  const attachments = await journalRepo.listAttachmentsForEntry(id)
  return { ...entry, attachments }
}

export async function saveJournalEntry(form, { id = null, silent = false } = {}) {
  const existing = id ? await journalRepo.getJournalEntry(id) : null
  if (id && !existing) throw new Error('Journal entry not found.')

  const entryDate = form.entry_date || existing?.entry_date || todayISO()
  if (!isValidISO(entryDate)) throw new Error('Choose a valid journal date.')

  const content = sanitizeRichHtml(form.content ?? '')
  if (!String(form.title || '').trim() && !String(content).replace(/<[^>]*>/g, '').trim()) {
    throw new Error('Write a title or some words before saving.')
  }

  const validMoods = await getValidMoodKeys()
  const mood = validMoods.has(form.mood) ? form.mood : null
  let intensity = null
  if (mood) {
    if (form.mood_intensity !== undefined) intensity = normalizeMoodIntensity(form.mood_intensity)
    else if (existing?.mood === mood) intensity = existing?.mood_intensity ?? null
  }
  const entryType = JOURNAL_ENTRY_TYPES.includes(form.entry_type)
    ? form.entry_type
    : (existing?.entry_type || 'text')
  const location = form.location !== undefined ? normalizeLocation(form.location) : (existing?.location || '')

  const payload = {
    title: String(form.title || '').trim().slice(0, 160) || `Journal · ${entryDate}`,
    content,
    entry_date: entryDate,
    category: String(form.category || existing?.category || 'Daily').trim() || 'Daily',
    tags: normalizeTags(form.tags ?? existing?.tags ?? ''),
    mood,
    mood_intensity: intensity,
    is_favorite: form.is_favorite !== undefined ? (form.is_favorite ? 1 : 0) : Number(existing?.is_favorite || 0),
    entry_type: entryType,
    location
  }

  let entryId
  if (existing) {
    await journalRepo.updateJournalEntry(id, payload)
    entryId = id
  } else {
    entryId = await journalRepo.createJournalEntry(payload)
  }

  if (mood) {
    await journalRepo.upsertMood(mood, '', entryDate, intensity)
  }

  if (settingsRef().gamification) {
    // Gratitude entries are rewarded once by GratitudeService.
    if (!existing && entryType !== 'gratitude') {
      await trackActivity({
        activityType: 'journal_entry_saved',
        sourceType: 'journal',
        sourceId: entryId,
        title: `Journal: ${payload.title}`
      })
    }
    if (mood) {
      await trackActivity({
        activityType: 'mood_logged',
        sourceType: 'mood',
        sourceId: entryDate,
        title: `Mood check-in · ${entryDate}`
      })
    }
    if (!existing) await evaluateAchievements()
  }

  if (!silent) {
    uiRef().notify(existing ? 'Journal entry updated' : 'Journal entry saved')
    uiRef().bump()
  }
  return entryId
}

export async function deleteJournalEntryById(id) {
  const attachments = await journalRepo.listAttachmentsForEntry(id)
  for (const attachment of attachments) {
    await deleteJournalFile(attachment.file_path)
    if (attachment.thumb_path && attachment.thumb_path !== attachment.file_path) {
      await deleteJournalFile(attachment.thumb_path)
    }
  }
  const entry = await journalRepo.getJournalEntry(id)
  await journalRepo.deleteJournalEntry(id)
  if (entry && entry.entry_type !== 'gratitude') {
    await revokeActivity({
      activityType: 'journal_entry_saved',
      sourceType: 'journal',
      sourceId: id
    })
  }
  uiRef().notify('Journal entry deleted', 'info')
  uiRef().bump()
}

export async function toggleJournalFavorite(id, favorite) {
  await journalRepo.setJournalFavorite(id, favorite)
  uiRef().bump()
}

export async function saveMood(mood, note = '', date = todayISO(), intensity = null) {
  const validMoods = await getValidMoodKeys()
  if (!mood || (validMoods.size && !validMoods.has(mood))) throw new Error('Choose a mood first.')
  if (!isValidISO(date)) throw new Error('Invalid mood date.')
  const saved = await journalRepo.upsertMood(mood, String(note || '').trim().slice(0, 500), date, normalizeMoodIntensity(intensity))
  if (settingsRef().gamification) {
    await trackActivity({
      activityType: 'mood_logged',
      sourceType: 'mood',
      sourceId: date,
      title: `Mood: ${mood} · ${date}`
    })
    await evaluateAchievements()
  }
  uiRef().notify('Mood saved')
  uiRef().bump()
  return saved
}

export async function removeMood(date = todayISO()) {
  await journalRepo.deleteMoodByDate(date)
  await revokeActivity({
    activityType: 'mood_logged',
    sourceType: 'mood',
    sourceId: date
  })
  uiRef().bump()
}
