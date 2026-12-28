import * as journalRepo from 'src/database/repositories/journalRepository'
import { piniaInstance } from 'src/stores'
import { useSettingsStore } from 'src/stores/settings'
import { useUiStore } from 'src/stores/ui'
import { MOODS } from 'src/utils/constants'
import { XP_REWARDS } from 'src/utils/gamification'
import { isValidISO, todayISO } from 'src/utils/dates'
import { sanitizeRichHtml } from 'src/utils/html'
import { awardXp, evaluateAchievements, incrementProgress } from 'src/services/GamificationService'

const MOOD_VALUES = MOODS.map(mood => mood.value)

function uiRef() {
  return useUiStore(piniaInstance)
}

function settingsRef() {
  return useSettingsStore(piniaInstance)
}

function normalizeTags(tags) {
  const list = Array.isArray(tags) ? tags : String(tags || '').split(',')
  return [...new Set(list.map(tag => String(tag).trim()).filter(Boolean))].join(', ')
}

export async function saveJournalEntry(form, { id = null } = {}) {
  const existing = id ? await journalRepo.getJournalEntry(id) : null
  if (id && !existing) throw new Error('Journal entry not found.')

  const entryDate = form.entry_date || existing?.entry_date || todayISO()
  if (!isValidISO(entryDate)) throw new Error('Choose a valid journal date.')

  const content = sanitizeRichHtml(form.content ?? '')
  if (!String(form.title || '').trim() && !String(content).replace(/<[^>]*>/g, '').trim()) {
    throw new Error('Write a title or some words before saving.')
  }

  const mood = MOOD_VALUES.includes(form.mood) ? form.mood : null
  const payload = {
    title: String(form.title || '').trim() || `Journal · ${entryDate}`,
    content,
    entry_date: entryDate,
    category: String(form.category || existing?.category || 'Daily').trim() || 'Daily',
    tags: normalizeTags(form.tags ?? existing?.tags ?? ''),
    mood,
    is_favorite: form.is_favorite !== undefined ? (form.is_favorite ? 1 : 0) : Number(existing?.is_favorite || 0)
  }

  let entryId
  if (existing) {
    await journalRepo.updateJournalEntry(id, payload)
    entryId = id
  } else {
    entryId = await journalRepo.createJournalEntry(payload)
  }

  if (mood) {
    await journalRepo.upsertMood(mood, '', entryDate)
  }

  if (!existing && settingsRef().gamification) {
    await incrementProgress('journals_written')
    await awardXp(XP_REWARDS.JOURNAL)
    await evaluateAchievements()
  }

  uiRef().notify(existing ? 'Journal entry updated' : 'Journal entry saved')
  uiRef().bump()
  return entryId
}

export async function deleteJournalEntryById(id) {
  await journalRepo.deleteJournalEntry(id)
  uiRef().notify('Journal entry deleted', 'info')
  uiRef().bump()
}

export async function toggleJournalFavorite(id, favorite) {
  await journalRepo.setJournalFavorite(id, favorite)
  uiRef().bump()
}

export async function saveMood(mood, note = '', date = todayISO()) {
  if (!MOOD_VALUES.includes(mood)) throw new Error('Choose a mood first.')
  if (!isValidISO(date)) throw new Error('Invalid mood date.')
  const saved = await journalRepo.upsertMood(mood, String(note || '').trim(), date)
  uiRef().notify('Mood saved for today')
  uiRef().bump()
  return saved
}

export async function removeMood(date = todayISO()) {
  await journalRepo.deleteMoodByDate(date)
  uiRef().bump()
}
