import * as gratitudeRepo from 'src/database/repositories/gratitudeRepository'
import * as journalRepo from 'src/database/repositories/journalRepository'
import { getSetting, setSetting } from 'src/database/repositories/settingsRepository'
import { piniaInstance } from 'src/stores'
import { useUiStore } from 'src/stores/ui'
import { useSettingsStore } from 'src/stores/settings'
import { saveJournalEntry, deleteJournalEntryById } from 'src/services/JournalService'
import { attachPhotosToEntry, getPhotosForEntry, removePhotoAttachment } from 'src/services/PhotoJournalService'
import { cancelModule, scheduleNotification } from 'src/services/NotificationService'
import { isValidISO, todayISO, addMonths, monthKey } from 'src/utils/dates'
import { textToRichHtml } from 'src/utils/journal'
import { calculateStreaks } from 'src/utils/streaks'
import { evaluateAchievements, revokeActivity, trackActivity } from 'src/services/GamificationService'

const REMINDER_KEY = 'gratitude_reminder'
const REMINDER_PRESETS = {
  morning: '08:00',
  afternoon: '13:00',
  evening: '20:00'
}

export const GRATITUDE_REMINDER_PRESETS = [
  { value: 'morning', label: 'Morning', time: '08:00' },
  { value: 'afternoon', label: 'Afternoon', time: '13:00' },
  { value: 'evening', label: 'Evening', time: '20:00' },
  { value: 'custom', label: 'Custom time', time: '' }
]

function uiRef() {
  return useUiStore(piniaInstance)
}

function normalizeWeekdays(value) {
  if (!Array.isArray(value)) return [0, 1, 2, 3, 4, 5, 6]
  return [...new Set(value.map(Number).filter(day => Number.isInteger(day) && day >= 0 && day <= 6))].sort((a, b) => a - b)
}

function normalizeReminderConfig(raw = {}) {
  const preset = GRATITUDE_REMINDER_PRESETS.some(item => item.value === raw.preset) ? raw.preset : 'evening'
  const fallbackTime = preset === 'custom' ? '20:00' : REMINDER_PRESETS[preset]
  const time = /^\d{2}:\d{2}$/.test(String(raw.time || '')) ? String(raw.time).slice(0, 5) : fallbackTime
  return {
    enabled: Boolean(raw.enabled),
    preset,
    time,
    weekdays: normalizeWeekdays(raw.weekdays)
  }
}

export async function getReminderConfig() {
  const stored = await getSetting(REMINDER_KEY, null)
  return normalizeReminderConfig(stored || { enabled: false, preset: 'evening', time: '20:00', weekdays: [0, 1, 2, 3, 4, 5, 6] })
}

// Schedules one record for every day, or one weekly record per chosen weekday.
export async function rescheduleGratitudeReminder(config = null) {
  const current = config ? normalizeReminderConfig(config) : await getReminderConfig()
  await cancelModule('gratitude')
  if (!current.enabled) return []
  if (!current.weekdays.length) throw new Error('Choose at least one weekday for gratitude reminders.')
  const rows = []
  if (!current.enabled) return []
  if (current.weekdays.length === 7) {
    const row = await scheduleNotification({
      module: 'gratitude',
      recordId: 0,
      title: 'Gratitude Journal',
      body: 'Take a moment to note something good today.',
      at: `1970-01-01T${current.time}`,
      repeatRule: 'daily'
    })
    if (row) rows.push(row)
    return rows
  }
  for (const weekday of current.weekdays) {
    const row = await scheduleNotification({
      module: 'gratitude',
      recordId: weekday,
      title: 'Gratitude Journal',
      body: 'Take a moment to note something good today.',
      at: `1970-01-01T${current.time}`,
      repeatRule: `weekly:${weekday}`
    })
    if (row) rows.push(row)
  }
  return rows
}

export async function saveReminderConfig(patch = {}) {
  const next = normalizeReminderConfig({ ...(await getReminderConfig()), ...patch })
  if (next.enabled && !next.weekdays.length) throw new Error('Choose at least one weekday for gratitude reminders.')
  if (!/^\d{2}:\d{2}$/.test(next.time) || Number(next.time.slice(0, 2)) > 23 || Number(next.time.slice(3, 5)) > 59) {
    throw new Error('Choose a valid reminder time.')
  }
  await setSetting(REMINDER_KEY, next)
  const rows = await rescheduleGratitudeReminder(next)
  try {
    const settings = useSettingsStore(piniaInstance)
    await settings.update({ notifications: { gratitude: next.enabled } })
  } catch {
    // The reminder schedule is still saved even if the module toggle cannot sync.
  }
  uiRef().notify(next.enabled ? 'Gratitude reminder saved' : 'Gratitude reminder turned off', next.enabled ? 'success' : 'info')
  uiRef().bump()
  return { config: next, rows }
}

// ---------- Categories ----------

export async function listGratitudeCategories() {
  return gratitudeRepo.listGratitudeCategories()
}

export async function addGratitudeCategory({ name, color = '#FFE8A8', icon = 'heart' }) {
  const cleanName = String(name || '').trim().slice(0, 40)
  if (!cleanName) throw new Error('Give the category a short name.')
  const existing = await gratitudeRepo.listGratitudeCategories()
  if (existing.some(row => String(row.name).toLowerCase() === cleanName.toLowerCase())) {
    throw new Error('That gratitude category already exists.')
  }
  const id = await gratitudeRepo.createGratitudeCategory({
    name: cleanName,
    color: /^#[0-9a-fA-F]{6}$/.test(String(color)) ? color : '#FFE8A8',
    icon: String(icon || 'heart').slice(0, 30),
    is_default: 0
  })
  uiRef().notify('Category added')
  uiRef().bump()
  return gratitudeRepo.getGratitudeCategory(id)
}

export async function deleteGratitudeCategory(id) {
  const category = await gratitudeRepo.getGratitudeCategory(id)
  if (!category) return
  if (Number(category.is_default)) throw new Error('Default categories can be used, but not deleted.')
  await gratitudeRepo.deleteGratitudeCategory(id)
  uiRef().notify('Category removed', 'info')
  uiRef().bump()
}

// ---------- Entries (each item is also a journal entry of type "gratitude") ----------

export async function listGratitudeEntries(filters = {}) {
  return gratitudeRepo.listGratitudeEntries(filters)
}

export async function listGratitudeEntriesWithPhotos(filters = {}) {
  const rows = await gratitudeRepo.listGratitudeEntries(filters)
  const result = []
  for (const row of rows) {
    let photos = []
    try {
      photos = await getPhotosForEntry(row.journal_entry_id)
    } catch {
      photos = []
    }
    result.push({ ...row, photos })
  }
  return result
}

export async function saveGratitudeEntry(form, { id = null } = {}) {
  const text = String(form.gratitude_text || form.text || '').trim().slice(0, 1000)
  if (!text) throw new Error('Write one thing you are grateful for.')
  const entryDate = form.entry_date || form.date || todayISO()
  if (!isValidISO(entryDate)) throw new Error('Choose a valid gratitude date.')
  let categoryId = form.category_id ?? null
  if (categoryId) {
    const category = await gratitudeRepo.getGratitudeCategory(categoryId)
    if (!category) throw new Error('Choose a valid gratitude category.')
    categoryId = category.id
  } else {
    categoryId = null
  }

  const existing = id ? await gratitudeRepo.getGratitudeEntry(id) : null
  if (id && !existing) throw new Error('Gratitude entry not found.')
  const entryPayload = {
    title: text.slice(0, 80),
    content: textToRichHtml(text),
    entry_date: entryDate,
    category: 'Gratitude',
    tags: form.tags ?? existing?.entry_tags ?? '',
    mood: form.mood !== undefined ? (form.mood || null) : (existing?.entry_mood || null),
    mood_intensity: form.mood_intensity !== undefined ? form.mood_intensity : (existing?.entry_mood_intensity ?? null),
    is_favorite: form.is_favorite !== undefined ? Boolean(form.is_favorite) : Boolean(Number(existing?.entry_is_favorite || 0)),
    entry_type: 'gratitude',
    location: ''
  }

  if (existing) {
    const linkedEntry = await journalRepo.getJournalEntry(existing.journal_entry_id)
    if (!linkedEntry) throw new Error('The linked journal entry could not be found.')
    entryPayload.location = linkedEntry.location || ''
    await saveJournalEntry(entryPayload, { id: existing.journal_entry_id, silent: true })
    await gratitudeRepo.updateGratitudeEntry(existing.id, {
      gratitude_text: text,
      category_id: categoryId,
      entry_date: entryDate
    })
    if (Array.isArray(form.removePhotoAttachmentIds)) {
      for (const attachmentId of form.removePhotoAttachmentIds) {
        await removePhotoAttachment(attachmentId)
      }
    }
    if (form.photo?.dataUrl) {
      if (form.replacePhoto) {
        const oldPhotos = await journalRepo.listAttachmentsForEntry(existing.journal_entry_id)
        await attachPhotosToEntry(existing.journal_entry_id, [form.photo])
        for (const old of oldPhotos.filter(row => row.attachment_type === 'photo')) {
          await removePhotoAttachment(old.id)
        }
      } else {
        await attachPhotosToEntry(existing.journal_entry_id, [form.photo])
      }
    }
    uiRef().notify('Gratitude entry updated')
    uiRef().bump()
    return existing.id
  }

  const entryId = await saveJournalEntry(entryPayload, { silent: true })
  let gratitudeId = null
  try {
    gratitudeId = await gratitudeRepo.createGratitudeEntry({
      journal_entry_id: entryId,
      gratitude_text: text,
      category_id: categoryId,
      entry_date: entryDate
    })
    if (form.photo?.dataUrl) {
      await attachPhotosToEntry(entryId, [form.photo])
    }
  } catch (error) {
    const entry = await journalRepo.getJournalEntry(entryId)
    if (entry) await journalRepo.deleteJournalEntry(entryId)
    throw error
  }
  if (gratitudeId && useSettingsStore(piniaInstance).gamification) {
    await trackActivity({
      activityType: 'gratitude_entry_saved',
      sourceType: 'gratitude',
      sourceId: gratitudeId,
      title: `Gratitude · ${entryDate}`
    })
    await evaluateAchievements()
  }
  uiRef().notify('Gratitude saved')
  uiRef().bump()
  return gratitudeId
}

export async function deleteGratitudeEntryById(id) {
  const row = await gratitudeRepo.getGratitudeEntry(id)
  if (!row) return
  const entry = await journalRepo.getJournalEntry(row.journal_entry_id)
  if (entry) {
    await deleteJournalEntryById(entry.id)
  } else {
    await gratitudeRepo.deleteGratitudeEntry(id)
    uiRef().bump()
  }
  await revokeActivity({
    activityType: 'gratitude_entry_saved',
    sourceType: 'gratitude',
    sourceId: id
  })
}

export async function toggleGratitudeFavorite(id, favorite) {
  const row = await gratitudeRepo.getGratitudeEntry(id)
  if (!row) return
  await journalRepo.setJournalFavorite(row.journal_entry_id, favorite)
  uiRef().bump()
}

export async function getGratitudeDashboard() {
  const today = todayISO()
  const [todayEntries, total, dates, usage, recent, categories] = await Promise.all([
    listGratitudeEntriesWithPhotos({ date: today }),
    gratitudeRepo.totalGratitudeCount(),
    gratitudeRepo.listGratitudeDates(),
    gratitudeRepo.categoryUsage(),
    listGratitudeEntries({ limit: 5 }),
    gratitudeRepo.listGratitudeCategories()
  ])
  const streak = calculateStreaks(dates, today)

  const currentMonth = monthKey(today)
  const monthKeys = []
  for (let offset = 5; offset >= 0; offset -= 1) {
    monthKeys.push(monthKey(addMonths(`${currentMonth}-01`, -offset)))
  }
  const activityRows = await gratitudeRepo.monthlyGratitudeActivity(monthKeys[0], monthKeys[monthKeys.length - 1])
  const countByMonth = new Map(activityRows.map(row => [row.month, Number(row.total) || 0]))
  const monthly = monthKeys.map(month => ({
    month,
    label: new Date(`${month}-01T12:00:00`).toLocaleDateString('en-US', { month: 'short' }),
    count: countByMonth.get(month) || 0
  }))

  return {
    today,
    todayEntries,
    total,
    streak,
    categoryUsage: usage,
    categories,
    recent,
    monthly,
    currentMonthCount: countByMonth.get(currentMonth) || 0
  }
}

export async function getGratitudeStreakInfo() {
  const today = todayISO()
  const dates = await gratitudeRepo.listGratitudeDates()
  return calculateStreaks(dates, today)
}
