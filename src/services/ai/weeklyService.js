// Weekly Life Review service. A deterministic snapshot is computed from real
// records; the AI only narrates that snapshot after validation and falls back
// to a local report. Weekly snapshots never contain raw journal text.
import * as aiRepo from 'src/database/repositories/aiRepository'
import * as financeRepo from 'src/database/repositories/financeRepository'
import * as focusRepo from 'src/database/repositories/focusRepository'
import * as taskRepo from 'src/database/repositories/taskRepository'
import { piniaInstance } from 'src/stores'
import { useSettingsStore } from 'src/stores/settings'
import { addDays, isValidISO, startOfWeek, todayISO } from 'src/utils/dates'
import { AI_PROMPT_VERSION, parseJsonResponse } from 'src/utils/ai/structured'
import {
  buildLocalWeeklyReport,
  buildWeeklySnapshot,
  validateWeeklyReportOutput
} from 'src/utils/ai/weeklyReview'
import { getEventsForRange } from 'src/services/EventService'
import { getGoalsWithMilestones } from 'src/services/GoalService'
import { getHabitsWithStats } from 'src/services/HabitService'
import { runStructuredAi } from './orchestrator'
import { buildWeeklyReviewMessages } from './prompts'
import { getJournalIntelligence } from './journalService'
import { recommendationDedupeKey, syncRecommendations } from './recommendationService'

function settingsSnapshot() {
  try {
    const settings = useSettingsStore(piniaInstance)
    return {
      weekStart: Number(settings.weekStart ?? 1),
      currency: settings.currency || 'PHP',
      locale: settings.locale || 'en-PH'
    }
  } catch {
    return { weekStart: 1, currency: 'PHP', locale: 'en-PH' }
  }
}

export function resolveWeek(weekStart = '', today = todayISO(), settings = settingsSnapshot()) {
  const fallback = startOfWeek(today, Number(settings.weekStart ?? 1))
  const start = isValidISO(weekStart) ? startOfWeek(weekStart, Number(settings.weekStart ?? 1)) : fallback
  return { weekStart: start, weekEnd: addDays(start, 6), previousWeekStart: addDays(start, -7), previousWeekEnd: addDays(start, -1) }
}

async function loadFocusForRange(rangeStart, rangeEnd) {
  try {
    const current = await focusRepo.totalCompletedSeconds(`${rangeStart}T00:00`, `${rangeEnd}T23:59`)
    return { seconds: Number(current?.total) || 0, sessions: Number(current?.sessions) || 0 }
  } catch {
    return { seconds: 0, sessions: 0 }
  }
}

export async function buildWeekSnapshot({ weekStart = '', today = todayISO() } = {}) {
  const settings = settingsSnapshot()
  const week = resolveWeek(weekStart, today, settings)
  const prefs = await aiRepo.ensurePreferences()
  const journalEnabled = Boolean(prefs.journal_analysis_enabled)

  const [tasks, events, habits, goals, transactions, currentFocus, previousFocus, journalResult] = await Promise.all([
    taskRepo.listAllTasks().catch(() => []),
    getEventsForRange(week.previousWeekStart, week.weekEnd).catch(() => []),
    getHabitsWithStats({ includeArchived: true }).catch(() => []),
    getGoalsWithMilestones().catch(() => []),
    financeRepo.getTransactionsInRange(week.previousWeekStart, week.weekEnd).catch(() => []),
    loadFocusForRange(week.weekStart, week.weekEnd),
    loadFocusForRange(week.previousWeekStart, week.previousWeekEnd),
    journalEnabled ? getJournalIntelligence({ startDate: week.weekStart, endDate: week.weekEnd, today }).catch(() => null) : Promise.resolve(null)
  ])

  // The local journal section contains counts, tags and (with separate
  // consent) themes/mood summary only — never raw entry text.
  const journal = journalEnabled && journalResult?.enabled ? journalResult.analysis : null
  const focus = {
    currentSeconds: currentFocus.seconds,
    currentSessions: currentFocus.sessions,
    previousSeconds: previousFocus.seconds
  }
  const snapshot = buildWeeklySnapshot({
    weekStart: week.weekStart,
    weekEnd: week.weekEnd,
    today,
    tasks: tasks || [],
    events: events || [],
    habits: habits || [],
    goals: goals || [],
    transactions: transactions || [],
    focus,
    journal,
    settings
  })
  return { snapshot, week, settings, prefs, journalEnabled }
}

// Removes modules the user chose not to share before the snapshot is sent to
// an external provider. Omitted modules are marked explicitly so the model
// cannot mistake absence for a zero value.
export function filterSnapshotForAi(snapshot, prefs = {}) {
  const copy = JSON.parse(JSON.stringify(snapshot))
  const omitted = []
  const omit = (key, label) => {
    copy[key] = { omitted: true, reason: `${label} sharing is turned off in Dawn AI settings.` }
    omitted.push(key)
  }
  if (prefs.share_tasks === false) omit('tasks', 'Task')
  if (prefs.share_calendar === false) omit('events', 'Calendar')
  if (prefs.share_habits === false) omit('habits', 'Habit')
  if (prefs.share_goals === false) omit('goals', 'Goal')
  if (prefs.share_finance === false) omit('budget', 'Finance')
  if (prefs.share_wellness === false) omit('focus', 'Wellness')
  if (!prefs.journal_analysis_enabled || prefs.share_journal === false || !copy.journal?.included) {
    copy.journal = { included: false, reason: 'Journal content is not included in AI sharing.' }
  }
  copy.omitted_modules = omitted
  return { snapshot: copy, omitted }
}

function localReportWithMeta(localReport, meta = {}) {
  return {
    ...localReport,
    source: 'local',
    meta: {
      usedFallback: true,
      fallbackReason: meta.reason || 'local',
      provider: '',
      model: '',
      errors: (meta.errors || []).map(error => error.code || 'error').slice(0, 3),
      ...meta
    }
  }
}

function recommendationItemsFromReport(report, weekStart) {
  const items = []
  for (const suggestion of report.suggestions || []) {
    if (!suggestion?.title) continue
    items.push({
      dedupeKey: recommendationDedupeKey('weekly', weekStart, suggestion.title),
      title: suggestion.title,
      explanation: suggestion.explanation || '',
      priority: suggestion.priority || 'medium',
      confidence: report.source === 'ai' ? 0.65 : 0.8,
      evidence: { source: report.source || 'local', weekStart },
      sourceModule: suggestion.module || '',
      sourceRecordId: ''
    })
  }
  return items
}

export async function generateWeeklyReview({ weekStart = '', today = todayISO() } = {}) {
  const { snapshot, week, prefs } = await buildWeekSnapshot({ weekStart, today })
  const localReport = buildLocalWeeklyReport(snapshot)
  const filtered = filterSnapshotForAi(snapshot, prefs)
  const allMajorOmitted = ['tasks', 'events', 'habits', 'goals', 'budget'].every(key => filtered.omitted.includes(key))
  const canUseAi = Boolean(prefs.ai_enabled) && !allMajorOmitted

  let result
  if (!canUseAi) {
    result = {
      source: 'local',
      value: localReport,
      meta: {
        usedFallback: true,
        reason: !prefs.ai_enabled ? 'ai_disabled' : 'sharing_disabled',
        provider: '', model: '', errors: []
      }
    }
  } else {
    const messages = buildWeeklyReviewMessages({ snapshot: filtered.snapshot })
    result = await runStructuredAi({
      feature: 'weekly_review',
      messages,
      maxTokens: 2200,
      parse: rawText => validateWeeklyReportOutput(parseJsonResponse(rawText), filtered.snapshot),
      fallback: localReport
    })
  }

  const usedAi = result.source === 'ai'
  const meta = result.meta || {}
  const reportValue = result.value || localReport
  const report = {
    ...reportValue,
    source: usedAi ? 'ai' : 'local',
    meta: {
      usedFallback: !usedAi,
      fallbackReason: usedAi ? null : (meta.reason || meta.fallbackReason || 'local'),
      provider: usedAi ? meta.provider || '' : '',
      model: usedAi ? meta.model || '' : '',
      errors: (meta.errors || []).map(error => error.code || 'error').slice(0, 3),
      omittedModules: filtered.omitted,
      generatedAt: new Date().toISOString()
    }
  }
  const review = await aiRepo.createWeeklyReview({
    week_start: week.weekStart,
    week_end: week.weekEnd,
    status: 'generated',
    snapshot,
    report,
    reflection: '',
    provider_name: usedAi ? meta.provider || '' : '',
    model: usedAi ? meta.model || '' : '',
    prompt_version: AI_PROMPT_VERSION
  })
  const recommendations = await syncRecommendations({
    feature: 'weekly',
    periodKey: week.weekStart,
    items: recommendationItemsFromReport(report, week.weekStart)
  }).catch(() => [])
  return { review, recommendations, source: usedAi ? 'ai' : 'local', meta, snapshot }
}

export async function listWeeklyReviews(limit = 20) {
  return aiRepo.listWeeklyReviews(limit)
}

export async function getWeeklyReview(id) {
  return aiRepo.getWeeklyReview(id)
}

export async function getLatestWeeklyReview() {
  const rows = await aiRepo.listWeeklyReviews(1)
  return rows[0] || null
}

export async function saveWeeklyReflection(id, reflection = '') {
  const existing = await aiRepo.getWeeklyReview(id)
  if (!existing) throw new Error('Weekly review not found.')
  const clean = String(reflection ?? '').slice(0, 4000)
  return aiRepo.updateWeeklyReview(id, {
    reflection: clean,
    status: clean.trim() ? 'saved' : 'generated'
  })
}

export async function deleteWeeklyReview(id) {
  const existing = await aiRepo.getWeeklyReview(id)
  if (!existing) throw new Error('Weekly review not found.')
  await aiRepo.deleteWeeklyReview(id)
  return { deleted: true, id }
}

export async function deleteAllWeeklyReviews() {
  const reviews = await aiRepo.listWeeklyReviews(100)
  for (const review of reviews) await aiRepo.deleteWeeklyReview(review.id)
  return { deleted: reviews.length }
}
