// Journal Intelligence: pure privacy-first helpers. Journal content is only
// included after explicit consent and after per-entry exclusions are removed.
// This module never diagnoses, never calls the network and never logs content.
import { hasDiagnosticClaim, normalizedText, textList } from './structured.js'

export const JOURNAL_MIN_MOOD_SAMPLE = 5
export const JOURNAL_CONTEXT_LIMITS = {
  maxEntries: 14,
  maxCharsPerEntry: 700,
  totalCharBudget: 7000
}

export const JOURNAL_THEME_LEXICON = [
  { id: 'work_study', label: 'Work & study', words: ['work', 'job', 'office', 'meeting', 'deadline', 'project', 'client', 'boss', 'coworker', 'school', 'class', 'exam', 'study', 'assignment'] },
  { id: 'relationships', label: 'Relationships', words: ['family', 'friend', 'partner', 'mom', 'dad', 'mother', 'father', 'sister', 'brother', 'boyfriend', 'girlfriend', 'wife', 'husband', 'child', 'kids', 'together'] },
  { id: 'health_body', label: 'Health & body', words: ['health', 'doctor', 'exercise', 'workout', 'walk', 'run', 'gym', 'food', 'meal', 'water', 'sick', 'pain', 'energy'] },
  { id: 'rest_sleep', label: 'Rest & sleep', words: ['sleep', 'slept', 'tired', 'rest', 'nap', 'bed', 'insomnia', 'relax', 'paused', 'break'] },
  { id: 'pressure', label: 'Pressure & overwhelm', words: ['stress', 'stressed', 'overwhelmed', 'pressure', 'busy', 'hectic', 'worried', 'worry', 'nervous', 'hard', 'too much'] },
  { id: 'gratitude_positive', label: 'Gratitude & positives', words: ['grateful', 'thankful', 'gratitude', 'happy', 'glad', 'proud', 'excited', 'enjoyed', 'fun', 'good day', 'blessed'] },
  { id: 'money_bills', label: 'Money & bills', words: ['money', 'budget', 'bills', 'rent', 'spent', 'spending', 'savings', 'salary', 'payment', 'expensive', 'cost'] },
  { id: 'growth_reflection', label: 'Growth & reflection', words: ['learned', 'realized', 'realised', 'reflect', 'reflection', 'goal', 'progress', 'better', 'habit', 'future', 'hope', 'trying'] },
  { id: 'home_chores', label: 'Home & chores', words: ['home', 'house', 'clean', 'laundry', 'cook', 'cooking', 'chores', 'errands', 'groceries', 'garden'] },
  { id: 'leisure_creative', label: 'Leisure & creativity', words: ['book', 'reading', 'movie', 'music', 'game', 'art', 'draw', 'write', 'writing', 'paint', 'hobby', 'trip', 'travel'] }
]

export function stripJournalHtml(html) {
  return String(html || '')
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\s*\/\s*(p|div|li|h[1-6])\s*>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export function journalWordCount(entry) {
  const text = `${entry?.title || ''} ${stripJournalHtml(entry?.content || '')}`.trim()
  if (!text) return 0
  return text.split(/\s+/).filter(Boolean).length
}

export function journalConsentState(preferences = {}) {
  const analysisEnabled = Boolean(preferences.journal_analysis_enabled)
  const emotionEnabled = analysisEnabled && Boolean(preferences.journal_emotion_analysis_enabled)
  return {
    analysisEnabled,
    emotionEnabled,
    canUseJournalAi: analysisEnabled,
    canAnalyzeEmotionThemes: emotionEnabled
  }
}

// Exclusions are applied before any counting, local analysis or context build.
export function filterJournalEntriesForAi(entries = [], excludedIds = []) {
  const excluded = new Set((excludedIds || []).map(id => String(id)))
  return (entries || []).filter(entry => entry && !excluded.has(String(entry.id)))
}

export function filterEntriesByPeriod(entries = [], startDate, endDate) {
  return (entries || []).filter(entry => {
    const date = String(entry?.entry_date || '').slice(0, 10)
    if (!date) return false
    if (startDate && date < startDate) return false
    if (endDate && date > endDate) return false
    return true
  })
}

function parseTags(tags) {
  if (Array.isArray(tags)) return tags.map(tag => String(tag).trim()).filter(Boolean)
  return String(tags || '')
    .split(',')
    .map(tag => tag.trim())
    .filter(Boolean)
}

export function extractJournalThemes(entries = [], { minEntries = 2 } = {}) {
  const results = []
  for (const theme of JOURNAL_THEME_LEXICON) {
    let mentionCount = 0
    let entryCount = 0
    const matchedWords = new Set()
    for (const entry of entries) {
      const haystack = `${entry?.title || ''} ${stripJournalHtml(entry?.content || '')} ${String(entry?.tags || '')}`.toLowerCase()
      if (!haystack.trim()) continue
      let hit = false
      for (const word of theme.words) {
        const pattern = new RegExp(`(^|[^a-z])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z]|$)`, 'i')
        if (pattern.test(haystack)) {
          hit = true
          matchedWords.add(word)
          mentionCount += 1
        }
      }
      if (hit) entryCount += 1
    }
    if (entryCount >= minEntries) {
      results.push({
        id: theme.id,
        label: theme.label,
        entryCount,
        share: entries.length ? Math.round((entryCount / entries.length) * 100) : 0,
        mentionCount,
        matchedWords: [...matchedWords].slice(0, 6)
      })
    }
  }
  return results.sort((a, b) => b.entryCount - a.entryCount || a.label.localeCompare(b.label))
}

function moodAverage(moods = [], moodScores = {}, minSample = JOURNAL_MIN_MOOD_SAMPLE) {
  const rows = (moods || [])
    .map(mood => {
      const key = mood?.mood_key ?? mood?.mood ?? mood?.value
      const direct = Number(mood?.score)
      const mapped = Number(moodScores?.[key])
      const score = Number.isFinite(direct) ? direct : (Number.isFinite(mapped) ? mapped : null)
      return { date: String(mood?.log_date || mood?.date || '').slice(0, 10), key, score }
    })
    .filter(row => row.key)
  const withScores = rows.filter(row => row.score !== null)
  const base = {
    recordedDays: rows.length,
    scoredDays: withScores.length,
    minSample,
    hasEnoughData: withScores.length >= minSample,
    averageScore: null,
    mostFrequent: null,
    counts: {}
  }
  for (const row of rows) base.counts[row.key] = (base.counts[row.key] || 0) + 1
  const sorted = Object.entries(base.counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  base.mostFrequent = sorted.length ? { mood: sorted[0][0], days: sorted[0][1] } : null
  if (base.hasEnoughData) {
    const avg = withScores.reduce((sum, row) => sum + row.score, 0) / withScores.length
    base.averageScore = Math.round(avg * 100) / 100
  }
  return base
}

// Deterministic, local-only journal analysis. Emotion/theme labels are only
// produced when includeThemes is true (separate consent).
export function analyzeJournalLocally({
  entries = [],
  excludedIds = [],
  moods = [],
  moodScores = {},
  startDate = '',
  endDate = '',
  includeThemes = false,
  minMoodSample = JOURNAL_MIN_MOOD_SAMPLE
} = {}) {
  const safeEntries = filterEntriesByPeriod(filterJournalEntriesForAi(entries, excludedIds), startDate, endDate)
  const words = safeEntries.map(journalWordCount)
  const totalWords = words.reduce((sum, value) => sum + value, 0)
  const tagCounts = new Map()
  const categoryCounts = new Map()
  const entryMoodCounts = new Map()
  let favoriteCount = 0
  let longestEntry = null
  for (let index = 0; index < safeEntries.length; index += 1) {
    const entry = safeEntries[index]
    for (const tag of parseTags(entry.tags)) tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1)
    const category = String(entry.category || 'Daily').trim() || 'Daily'
    categoryCounts.set(category, (categoryCounts.get(category) || 0) + 1)
    if (entry.mood) entryMoodCounts.set(entry.mood, (entryMoodCounts.get(entry.mood) || 0) + 1)
    if (Number(entry.is_favorite)) favoriteCount += 1
    if (!longestEntry || words[index] > longestEntry.words) {
      longestEntry = { id: entry.id, date: entry.entry_date, words: words[index] }
    }
  }
  const periodMoods = (moods || []).filter(mood => {
    const date = String(mood?.log_date || mood?.date || '').slice(0, 10)
    if (!date) return false
    if (startDate && date < startDate) return false
    if (endDate && date > endDate) return false
    return true
  })
  const sortedTags = [...tagCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  const sortedCategories = [...categoryCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  const entryMoods = [...entryMoodCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))

  return {
    periodStart: startDate || null,
    periodEnd: endDate || null,
    entryCount: safeEntries.length,
    activeDays: new Set(safeEntries.map(entry => entry.entry_date)).size,
    totalWords,
    averageWords: safeEntries.length ? Math.round(totalWords / safeEntries.length) : 0,
    favoriteCount,
    longestEntry,
    tags: sortedTags.slice(0, 8).map(([tag, count]) => ({ tag, count })),
    categories: sortedCategories.slice(0, 8).map(([category, count]) => ({ category, count })),
    entryMoods: entryMoods.slice(0, 8).map(([mood, count]) => ({ mood, count })),
    moodSummary: moodAverage(periodMoods, moodScores, minMoodSample),
    themes: includeThemes ? extractJournalThemes(safeEntries) : [],
    themesIncluded: Boolean(includeThemes),
    excludedCount: (excludedIds || []).length,
    note: 'Local deterministic analysis of non-excluded entries only. Themes are keyword matches, not a diagnosis or clinical assessment.'
  }
}

export function buildLocalJournalSummary(analysis, { includeThemes = false } = {}) {
  if (!analysis || !analysis.entryCount) {
    return 'There are no included journal entries in this period yet. Excluded entries are never analyzed.'
  }
  const parts = [
    `You wrote ${analysis.entryCount} journal ${analysis.entryCount === 1 ? 'entry' : 'entries'} across ${analysis.activeDays} ${analysis.activeDays === 1 ? 'day' : 'days'} (${analysis.totalWords} words; about ${analysis.averageWords} words per entry).`
  ]
  if (analysis.tags.length) {
    parts.push(`Most used tags: ${analysis.tags.slice(0, 4).map(item => `${item.tag} (${item.count})`).join(', ')}.`)
  }
  if (includeThemes && analysis.themes.length) {
    parts.push(`Keyword themes appearing in at least two entries: ${analysis.themes.slice(0, 4).map(item => `${item.label} (${item.entryCount} ${item.entryCount === 1 ? 'entry' : 'entries'})`).join(', ')}. These are keyword matches, not a diagnosis.`)
  } else if (includeThemes) {
    parts.push('No keyword theme appeared in two or more entries.')
  }
  if (includeThemes) {
    if (analysis.moodSummary.recordedDays) {
      parts.push(analysis.moodSummary.hasEnoughData
        ? `Mood check-ins were recorded on ${analysis.moodSummary.recordedDays} days with an average score of ${analysis.moodSummary.averageScore} across ${analysis.moodSummary.scoredDays} scored days.`
        : `Only ${analysis.moodSummary.recordedDays} mood check-in${analysis.moodSummary.recordedDays === 1 ? '' : 's'} were recorded; at least ${analysis.moodSummary.minSample} are needed before summarizing average mood.`)
    }
  }
  parts.push('This local summary counts real records only and does not interpret or diagnose.')
  return parts.join(' ')
}

// Builds a bounded, privacy-filtered context for a provider request. Callers
// must pass the consent state; raw entries are omitted unless allowed.
export function buildJournalAiContext({
  entries = [],
  excludedIds = [],
  moods = [],
  moodScores = {},
  startDate = '',
  endDate = '',
  consent = {},
  analysis = null,
  limits = {}
} = {})
{
  const maxEntries = limits.maxEntries ?? JOURNAL_CONTEXT_LIMITS.maxEntries
  const maxCharsPerEntry = limits.maxCharsPerEntry ?? JOURNAL_CONTEXT_LIMITS.maxCharsPerEntry
  const totalCharBudget = limits.totalCharBudget ?? JOURNAL_CONTEXT_LIMITS.totalCharBudget
  const state = typeof consent?.journal_analysis_enabled !== 'undefined'
    ? journalConsentState(consent)
    : { analysisEnabled: Boolean(consent.analysisEnabled), emotionEnabled: Boolean(consent.emotionEnabled) }
  if (!state.analysisEnabled) {
    return {
      allowed: false,
      reason: 'Journal analysis is turned off. Enable explicit opt-in in Dawn AI settings first.',
      context: null
    }
  }
  const safeEntries = filterJournalEntriesForAi(entries, excludedIds)
    .filter(entry => {
      const date = String(entry?.entry_date || '').slice(0, 10)
      if (!date) return false
      if (startDate && date < startDate) return false
      if (endDate && date > endDate) return false
      return true
    })
  const local = analysis || analyzeJournalLocally({
    entries: safeEntries, excludedIds: [], moods, moodScores, startDate, endDate,
    includeThemes: state.emotionEnabled
  })
  let remaining = totalCharBudget
  let truncated = 0
  const includedEntries = []
  const ordered = [...safeEntries].sort((a, b) => String(b.entry_date).localeCompare(String(a.entry_date)) || Number(b.id) - Number(a.id))
  for (const entry of ordered) {
    if (includedEntries.length >= maxEntries || remaining <= 80) {
      truncated += 1
      continue
    }
    const plain = stripJournalHtml(entry.content || '')
    const title = normalizedText(entry.title || 'Untitled', 120)
    const overview = normalizedText(entry.overview || entry.summary || '', 300)
    const rawText = plain || overview
    const cap = Math.min(maxCharsPerEntry, remaining)
    let excerpt = rawText.slice(0, cap)
    if (rawText.length > cap) {
      excerpt = `${excerpt.slice(0, Math.max(0, cap - 1)).trimEnd()}…`
      truncated += 1
    }
    remaining -= excerpt.length
    includedEntries.push({
      entry_id: entry.id,
      date: String(entry.entry_date || '').slice(0, 10),
      title,
      category: entry.category || 'Daily',
      tags: parseTags(entry.tags).slice(0, 6),
      entry_type: entry.entry_type || 'text',
      excerpt
    })
  }
  const facts = {
    periodStart: startDate || null,
    periodEnd: endDate || null,
    entryCount: local.entryCount,
    activeDays: local.activeDays,
    totalWords: local.totalWords,
    averageWords: local.averageWords,
    topTags: local.tags.slice(0, 6),
    topCategories: local.categories.slice(0, 5),
    themes: state.emotionEnabled ? local.themes.slice(0, 6) : null,
    moodSummary: state.emotionEnabled ? local.moodSummary : null,
    emotionThemesConsent: state.emotionEnabled
  }
  return {
    allowed: true,
    consent: state,
    context: {
      source: 'journal',
      entries: includedEntries,
      facts,
      entriesTruncated: truncated,
      excludedEntriesRemoved: (excludedIds || []).length,
      privacyNote: 'Excluded entries were removed before this context was built. Never identify excluded content.'
    }
  }
}

// Validates AI journal output. Emotion/theme fields are rejected unless the
// separate consent is on. Diagnostic language is always rejected.
export function validateJournalAiOutput(output, { allowEmotionThemes = false, entryCount = null } = {}) {
  const errors = []
  if (!output || typeof output !== 'object' || Array.isArray(output)) {
    return { ok: false, value: null, errors: ['Response must be a JSON object.'] }
  }
  const summary = normalizedText(output.summary, 3000)
  if (!summary) errors.push('summary is required.')
  const themes = []
  if (allowEmotionThemes && Array.isArray(output.themes)) {
    for (const raw of output.themes.slice(0, 6)) {
      if (typeof raw === 'string') {
        const label = normalizedText(raw, 120)
        if (label) themes.push({ label, description: '', evidenceCount: null })
        continue
      }
      if (!raw || typeof raw !== 'object') continue
      const label = normalizedText(raw.label ?? raw.theme, 120)
      if (!label) continue
      let evidenceCount = raw.evidence_count ?? raw.entry_count ?? raw.evidenceCount
      evidenceCount = Number.isFinite(Number(evidenceCount)) && Number(evidenceCount) >= 0 ? Math.round(Number(evidenceCount)) : null
      themes.push({
        label,
        description: normalizedText(raw.description ?? raw.note, 500),
        evidenceCount
      })
    }
  }
  const questions = textList(output.questions ?? output.reflection_questions, 6, 300)
  const observations = textList(output.observations ?? output.points, 8, 500)
  const combined = [summary, ...observations, ...themes.map(theme => `${theme.label} ${theme.description}`), ...questions].join('\n')
  if (hasDiagnosticClaim(combined)) errors.push('Response contains a diagnostic claim, which is not allowed.')
  return {
    ok: errors.length === 0,
    errors,
    value: errors.length ? null : {
      summary,
      observations,
      themes: allowEmotionThemes ? themes : [],
      questions,
      supportSuggestion: normalizedText(output.support_suggestion ?? '', 400),
      note: entryCount !== null ? `Based on ${entryCount} included journal ${entryCount === 1 ? 'entry' : 'entries'}.` : ''
    }
  }
}
