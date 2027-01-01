import { piniaInstance } from 'src/stores'
import { useUiStore } from 'src/stores/ui'
import { useSettingsStore } from 'src/stores/settings'
import { getHabit, getHabitLog } from 'src/database/repositories/habitRepository'
import { toggleHabitLog } from 'src/services/HabitService'
import { listJournalEntries } from 'src/database/repositories/journalRepository'

export function uiRef() {
  return useUiStore(piniaInstance)
}

export function settingsRef() {
  return useSettingsStore(piniaInstance)
}

// Marks a linked habit as done once. Existing completions are never counted twice.
export async function ensureHabitCompletion(habitId, date) {
  if (!habitId || !date) return false
  const habit = await getHabit(Number(habitId))
  if (!habit) return false
  const existing = await getHabitLog(Number(habitId), date)
  if (existing && Number(existing.completed) === 1) return false
  await toggleHabitLog(Number(habitId), date, true)
  return true
}

export async function listRecentJournalEntries(limit = 40) {
  try {
    return await listJournalEntries({ limit, sort: 'newest' })
  } catch {
    return []
  }
}
