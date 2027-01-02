// Journal Intelligence service. Journal content is only processed after the
// explicit main opt-in; emotion/theme analysis has a separate consent. Entry
// exclusions are applied before ANY counting, local analysis or AI context
// building. Generated insights can be deleted at any time, and journal text is
// never logged, sent to analytics, or stored in weekly snapshots.
import * as aiRepo from 'src/database/repositories/aiRepository'
import * as journalRepo from 'src/database/repositories/journalRepository'
import { addDays, isValidISO, todayISO } from 'src/utils/dates'
import {
  analyzeJournalLocally,
  buildJournalAiContext,
  buildLocalJournalSummary,
  filterJournalEntriesForAi,
  journalConsentState,
  journalWordCount,
  validateJournalAiOutput
} from 'src/utils/ai/journalIntelligence'
import { AI_PROMPT_VERSION, parseJsonResponse } from 'src/utils/ai/structured'
import { listMoodOptions } from 'src/services/MoodSettingsService'
import { runStructuredAi } from './orchestrator'
import { buildJournalMessages } from './prompts'

function dateWindow(startDate, endDate) {
  const end = isValidISO(endDate) ? endDate : todayISO()
  const start = isValidISO(startDate) ? startDate : addDays(end, -29)
  return start <= end ? { startDate: start, endDate: end } : { startDate: end, endDate: start }
}

async function loadMoodScores() {
  try {
    const options = await listMoodOptions()
    const scores = {}
    for (const option of options || []) {
      if (option?.value !== undefined && option?.score !== undefined) scores[String(option.value)] = Number(option.score)
    }
    return scores
  } catch {
    return {}
  }
}

// Combines mood logs with mood values attached to non-excluded entries on
// days that have no mood log. Excluded entries never contribute.
function buildMoodRows({ moodLogs = [], safeEntries = [] }) {
  const rows = (moodLogs || [])
    .filter(log => log && log.mood)
    .map(log => ({ log_date: String(log.log_date || log.date || '').slice(0, 10), mood: log.mood, score: undefined }))
  const datesWithLog = new Set(rows.map(row => row.log_date))
  for (const entry of safeEntries) {
    const date = String(entry.entry_date || '').slice(0, 10)
    if (!entry.mood || !date || datesWithLog.has(date)) continue
    datesWithLog.add(date)
    rows.push({ log_date: date, mood: entry.mood, score: undefined })
  }
  return rows
}

async function loadJournalInputs(startDate, endDate) {
  const [rawEntries, moodLogs, moodScores, exclusions, prefs] = await Promise.all([
    journalRepo.listJournalEntriesInRange(startDate, endDate).catch(() => []),
    journalRepo.listMoodsInRange(startDate, endDate).catch(() => []),
    loadMoodScores(),
    aiRepo.listJournalExclusions().catch(() => []),
    aiRepo.ensurePreferences()
  ])
  const excludedIds = (exclusions || []).map(row => Number(row.journal_entry_id)).filter(Number.isFinite)
  const safeEntries = filterJournalEntriesForAi(rawEntries || [], excludedIds)
  const moods = buildMoodRows({ moodLogs: moodLogs || [], safeEntries })
  return { entries: rawEntries || [], moodLogs: moodLogs || [], moodScores, exclusions, excludedIds, prefs, safeEntries, moods }
}

function buildLocalJournalOutput(analysis, { includeThemes = false } = {}) {
  const points = []
  if (analysis.entryCount > 0) {
    points.push(`${analysis.entryCount} included ${analysis.entryCount === 1 ? 'entry' : 'entries'} across ${analysis.activeDays} ${analysis.activeDays === 1 ? 'day' : 'days'}, averaging ${analysis.averageWords} words.`)
    if (analysis.tags.length) points.push(`Top tags: ${analysis.tags.slice(0, 4).map(item => `${item.tag} (${item.count})`).join(', ')}.`)
    if (analysis.categories.length) points.push(`Most used category: ${analysis.categories[0].category} (${analysis.categories[0].count}).`)
  }
  if (includeThemes) {
    if (analysis.themes.length) {
      points.push(`Keyword themes seen in two or more included entries: ${analysis.themes.slice(0, 4).map(item => item.label).join(', ')}. These are keyword matches, not a diagnosis.`)
    }
    const summary = analysis.moodSummary
    if (summary?.recordedDays) {
      points.push(summary.hasEnoughData
        ? `Mood check-ins on ${summary.recordedDays} days; average score ${summary.averageScore} across ${summary.scoredDays} scored days.`
        : `Only ${summary.recordedDays} mood check-in${summary.recordedDays === 1 ? '' : 's'} recorded; at least ${summary.minSample} scored days are needed before showing an average.`)
    }
  }
  const questions = []
  if (analysis.entryCount > 0) {
    questions.push('What stood out most when you read these entries back?')
    questions.push('Is there one small thing you want to carry into tomorrow?')
  }
  return {
    summary: buildLocalJournalSummary(analysis, { includeThemes }),
    observations: points.slice(0, 6),
    themes: includeThemes
      ? analysis.themes.slice(0, 6).map(theme => ({
          label: theme.label,
          description: `Keyword match in ${theme.entryCount} of ${analysis.entryCount} included ${analysis.entryCount === 1 ? 'entry' : 'entries'}. Not a clinical assessment.`,
          evidenceCount: theme.entryCount
        }))
      : [],
    questions,
    supportSuggestion: '',
    note: analysis.note
  }
}

export async function listJournalEntryChoices() {
  const [entries, exclusions] = await Promise.all([
    journalRepo.listJournalEntriesInRange('0000-01-01', '9999-12-31').catch(() => []),
    aiRepo.listJournalExclusions().catch(() => [])
  ])
  const excluded = new Set((exclusions || []).map(row => Number(row.journal_entry_id)))
  return (entries || [])
    .map(entry => ({
      id: entry.id,
      title: String(entry.title || 'Untitled').slice(0, 160),
      entry_date: entry.entry_date,
      category: entry.category || 'Daily',
      entry_type: entry.entry_type || 'text',
      is_favorite: Boolean(Number(entry.is_favorite)),
      words: journalWordCount(entry),
      excluded: excluded.has(Number(entry.id))
    }))
    .sort((a, b) => String(b.entry_date).localeCompare(String(a.entry_date)) || Number(b.id) - Number(a.id))
}

export async function getJournalExclusions() {
  return listJournalEntryChoices()
}

export async function getJournalIntelligence({ startDate = '', endDate = '', today = todayISO() } = {}) {
  const window = dateWindow(startDate, endDate)
  const inputs = await loadJournalInputs(window.startDate, window.endDate)
  const prefs = inputs.prefs
  const consent = journalConsentState(prefs)
  if (!consent.analysisEnabled) {
    return {
      enabled: false,
      consent,
      window,
      analysis: null,
      localSummary: null,
      latestInsight: null,
      excludedCount: inputs.excludedIds.length,
      includedEntryCount: 0,
      optionsExcludedIds: inputs.excludedIds
    }
  }
  const includeThemes = consent.emotionEnabled
  const analysis = analyzeJournalLocally({
    entries: inputs.entries,
    excludedIds: inputs.excludedIds,
    moods: inputs.moods,
    moodScores: inputs.moodScores,
    startDate: window.startDate,
    endDate: window.endDate,
    includeThemes
  })
  const localSummary = buildLocalJournalSummary(analysis, { includeThemes })
  let latestInsight = null
  try {
    const rows = await aiRepo.listInsights({ feature: 'journal', limit: 1 })
    latestInsight = rows[0] || null
  } catch {
    latestInsight = null
  }
  return {
    enabled: true,
    consent,
    window,
    analysis,
    localSummary,
    latestInsight,
    excludedCount: inputs.excludedIds.length,
    excludedInRange: (inputs.entries || []).filter(entry => inputs.excludedIds.includes(Number(entry.id))).length,
    includedEntryCount: analysis.entryCount,
    optionsExcludedIds: inputs.excludedIds,
    today
  }
}

export async function listJournalInsights(limit = 10) {
  return aiRepo.listInsights({ feature: 'journal', limit })
}

export async function generateJournalInsight({ startDate = '', endDate = '', today = todayISO() } = {}) {
  const window = dateWindow(startDate, endDate)
  const inputs = await loadJournalInputs(window.startDate, window.endDate)
  const consent = journalConsentState(inputs.prefs)
  if (!consent.analysisEnabled) {
    throw new Error('Journal analysis is turned off. Enable explicit opt-in in Dawn AI settings first.')
  }
  const includeThemes = consent.emotionEnabled
  const analysis = analyzeJournalLocally({
    entries: inputs.entries,
    excludedIds: inputs.excludedIds,
    moods: inputs.moods,
    moodScores: inputs.moodScores,
    startDate: window.startDate,
    endDate: window.endDate,
    includeThemes
  })
  const localValue = buildLocalJournalOutput(analysis, { includeThemes })

  // Additional safety: rebuild the filtered, bounded AI context separately.
  const built = buildJournalAiContext({
    entries: inputs.entries,
    excludedIds: inputs.excludedIds,
    moods: inputs.moods,
    moodScores: inputs.moodScores,
    startDate: window.startDate,
    endDate: window.endDate,
    consent: {
      journal_analysis_enabled: Boolean(inputs.prefs.journal_analysis_enabled),
      journal_emotion_analysis_enabled: includeThemes
    },
    analysis
  })
  if (!built.allowed) throw new Error(built.reason || 'Journal analysis is not allowed.')

  let result
  if (!inputs.prefs.ai_enabled) {
    result = {
      source: 'local',
      value: localValue,
      meta: { usedFallback: true, reason: 'ai_disabled', errors: [] }
    }
  } else {
    const messages = buildJournalMessages({ context: built.context, emotionThemes: includeThemes })
    result = await runStructuredAi({
      feature: 'journal_insight',
      messages,
      maxTokens: 1600,
      temperature: 0.3,
      parse: rawText => validateJournalAiOutput(parseJsonResponse(rawText), {
        allowEmotionThemes: includeThemes,
        entryCount: analysis.entryCount
      }),
      fallback: localValue
    })
  }

  const usedAi = result.source === 'ai'
  const meta = result.meta || {}
  const value = result.value || localValue
  const evidence = {
    source: usedAi ? 'ai' : 'local',
    usedFallback: !usedAi,
    fallbackReason: usedAi ? null : (meta.reason || 'local'),
    provider: usedAi ? meta.provider || '' : '',
    model: usedAi ? meta.model || '' : '',
    periodStart: window.startDate,
    periodEnd: window.endDate,
    entryCount: analysis.entryCount,
    activeDays: analysis.activeDays,
    totalWords: analysis.totalWords,
    excludedCount: inputs.excludedIds.length,
    excludedInRange: (inputs.entries || []).filter(entry => inputs.excludedIds.includes(Number(entry.id))).length,
    entriesTruncated: built.context.entriesTruncated,
    emotionThemesConsent: includeThemes,
    observations: value.observations || [],
    themes: includeThemes ? value.themes || [] : [],
    questions: value.questions || [],
    supportSuggestion: value.supportSuggestion || '',
    tags: analysis.tags.slice(0, 6),
    categories: analysis.categories.slice(0, 5),
    moodSummary: includeThemes ? analysis.moodSummary : null,
    note: 'Local deterministic summary: ' + localValue.summary
  }
  // Only included entry IDs are referenced as sources; no titles or content.
  const includedEntries = filterJournalEntriesForAi(inputs.entries, inputs.excludedIds)
    .filter(entry => String(entry.entry_date || '') >= window.startDate && String(entry.entry_date || '') <= window.endDate)
  const sources = includedEntries.slice(0, 30).map(entry => ({
    module: 'journal_entry',
    record_id: entry.id,
    label: `Included entry · ${String(entry.entry_date || '').slice(0, 10)}`
  }))
  const insight = await aiRepo.createInsight({
    feature: 'journal',
    insight_type: 'journal_reflection',
    period_start: window.startDate,
    period_end: window.endDate,
    title: `Journal insight · ${window.startDate} to ${window.endDate}`,
    summary: value.summary,
    evidence,
    confidence: usedAi ? 0.7 : 0.9,
    provider_name: usedAi ? meta.provider || '' : '',
    model: usedAi ? meta.model || '' : '',
    prompt_version: AI_PROMPT_VERSION
  }, sources)

  return {
    insight,
    source: usedAi ? 'ai' : 'local',
    meta,
    analysis,
    consent,
    localSummary: localValue.summary
  }
}

export async function deleteJournalInsight(id) {
  const insight = await aiRepo.getInsight(id)
  if (!insight || insight.feature !== 'journal') throw new Error('Journal insight not found.')
  await aiRepo.deleteInsight(id)
  return { deleted: true, id }
}

export async function deleteAllJournalInsights() {
  await aiRepo.deleteInsightsByFeature('journal')
  return { deleted: true }
}

async function clearJournalDerivedInsights() {
  // Cached/generated journal insights may reflect entry content, so removing or
  // adding an exclusion invalidates them immediately.
  await aiRepo.deleteInsightsByFeature('journal').catch(() => {})
  await aiRepo.deleteRecommendationsByFeature('journal').catch(() => {})
}

export async function setJournalEntryExcluded(entryId, excluded = true) {
  const id = Number(entryId)
  if (!Number.isFinite(id) || id <= 0) throw new Error('Choose a journal entry.')
  const entry = await journalRepo.getJournalEntry(id)
  if (!entry) throw new Error('Journal entry not found.')
  if (excluded) await aiRepo.excludeJournalEntry(id)
  else await aiRepo.includeJournalEntry(id)
  await clearJournalDerivedInsights()
  return { entryId: id, excluded: Boolean(excluded), previousInsightsCleared: true }
}

export async function clearJournalExclusions() {
  await aiRepo.clearJournalExclusions()
  await clearJournalDerivedInsights()
  return { cleared: true }
}

// Consent-gated, non-clinical summary for the assistant. Returns null when
// journal analysis is disabled.
export async function getJournalLocalSummaryForAssistant({ today = todayISO() } = {}) {
  const prefs = await aiRepo.ensurePreferences()
  const consent = journalConsentState(prefs)
  if (!consent.analysisEnabled) {
    return {
      enabled: false,
      answer: 'Journal analysis is turned off. You can enable explicit opt-in and per-entry exclusions in Dawn AI settings; I will not read or summarize journal content until then.'
    }
  }
  const result = await getJournalIntelligence({ today })
  return {
    enabled: true,
    consent: result.consent,
    answer: result.localSummary,
    analysis: result.analysis
  }
}
