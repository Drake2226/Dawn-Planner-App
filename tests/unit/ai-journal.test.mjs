import test from 'node:test'
import assert from 'node:assert/strict'
import {
  JOURNAL_CONTEXT_LIMITS,
  JOURNAL_MIN_MOOD_SAMPLE,
  analyzeJournalLocally,
  buildJournalAiContext,
  buildLocalJournalSummary,
  extractJournalThemes,
  filterJournalEntriesForAi,
  journalConsentState,
  journalWordCount,
  stripJournalHtml,
  validateJournalAiOutput
} from '../../src/utils/ai/journalIntelligence.js'

function entry(id, date, title, content, extra = {}) {
  return { id, entry_date: date, title, content, category: 'Daily', tags: '', mood: '', ...extra }
}

const sampleEntries = [
  entry(1, '2026-01-02', 'Work day', '<p>Work meeting deadline stressed me out today. I felt overwhelmed.</p>', { tags: 'work, stress', mood: 'anxious' }),
  entry(2, '2026-01-03', 'Family dinner', '<p>Happy dinner with family and friends. Grateful for the evening.</p>', { tags: 'family', mood: 'happy' }),
  entry(3, '2026-01-04', 'Work again', '<p>Another work meeting and deadline. Stress again but grateful for progress.</p>', { tags: 'work' }),
  entry(4, '2026-01-05', 'Secret entry', '<p>SECRET_TOKEN_XYZ private work family health secret text that must never leak.</p>', { tags: 'private', mood: 'sad' })
]

test('journal consent state requires explicit opt-in and separate emotion consent', () => {
  assert.deepEqual(journalConsentState({}), { analysisEnabled: false, emotionEnabled: false, canUseJournalAi: false, canAnalyzeEmotionThemes: false })
  const analysisOnly = journalConsentState({ journal_analysis_enabled: 1 })
  assert.equal(analysisOnly.analysisEnabled, true)
  assert.equal(analysisOnly.emotionEnabled, false)
  const both = journalConsentState({ journal_analysis_enabled: true, journal_emotion_analysis_enabled: true })
  assert.equal(both.emotionEnabled, true)
  // Emotion consent without main consent is ignored.
  const orphanEmotion = journalConsentState({ journal_emotion_analysis_enabled: true })
  assert.equal(orphanEmotion.analysisEnabled, false)
  assert.equal(orphanEmotion.emotionEnabled, false)
})

test('journal helpers strip HTML and count words', () => {
  assert.equal(stripJournalHtml('<p>Hello <strong>world</strong></p><p>Second line</p>'), 'Hello world\nSecond line')
  assert.equal(journalWordCount(entry(1, '2026-01-01', 'Two words', '<p>One two three</p>')), 5)
  assert.equal(journalWordCount({ title: '', content: '' }), 0)
})

test('excluded entries are removed before counts, tags, moods and themes', () => {
  const excludedIds = [4]
  const filtered = filterJournalEntriesForAi(sampleEntries, excludedIds)
  assert.deepEqual(filtered.map(item => item.id), [1, 2, 3])

  const local = analyzeJournalLocally({
    entries: sampleEntries,
    excludedIds,
    moods: [
      { log_date: '2026-01-02', mood: 'anxious', score: 2 },
      { log_date: '2026-01-03', mood: 'happy', score: 8 },
      { log_date: '2026-01-04', mood: 'neutral', score: 5 }
    ],
    startDate: '2026-01-01',
    endDate: '2026-01-31',
    includeThemes: true
  })
  assert.equal(local.entryCount, 3)
  assert.equal(local.excludedCount, 1)
  assert.equal(local.tags.some(tag => tag.tag === 'private'), false)
  assert.equal(local.totalWords < 200, true)
  const serialized = JSON.stringify(local)
  assert.equal(serialized.includes('SECRET_TOKEN_XYZ'), false)
  assert.equal(serialized.includes('private'), false)
  assert.equal(local.themes.some(theme => theme.id === 'work_study'), true)
  // Mood average requires at least 5 scored days.
  assert.equal(local.moodSummary.scoredDays, 3)
  assert.equal(local.moodSummary.hasEnoughData, false)
  assert.equal(local.moodSummary.averageScore, null)
  assert.equal(local.moodSummary.mostFrequent.mood, 'anxious')
  assert.equal(JOURNAL_MIN_MOOD_SAMPLE, 5)
})

test('theme extraction requires keyword hits in at least two entries and is disabled without includeThemes', () => {
  const themes = extractJournalThemes(filterJournalEntriesForAi(sampleEntries, [4]))
  const work = themes.find(theme => theme.id === 'work_study')
  assert.ok(work)
  assert.equal(work.entryCount, 2)
  assert.equal(work.share, 67)
  const withoutThemes = analyzeJournalLocally({ entries: sampleEntries, excludedIds: [4], includeThemes: false })
  assert.deepEqual(withoutThemes.themes, [])
  assert.equal(withoutThemes.themesIncluded, false)
})

test('mood summary average appears only with five or more scored days', () => {
  const moods = [
    { log_date: '2026-01-01', mood: 'happy', score: 8 },
    { log_date: '2026-01-02', mood: 'happy', score: 8 },
    { log_date: '2026-01-03', mood: 'neutral', score: 5 },
    { log_date: '2026-01-04', mood: 'sad', score: 2 },
    { log_date: '2026-01-05', mood: 'happy', score: 7 }
  ]
  const analysis = analyzeJournalLocally({ entries: sampleEntries.slice(0, 3), excludedIds: [4], moods, startDate: '2026-01-01', endDate: '2026-01-31', includeThemes: true })
  assert.equal(analysis.moodSummary.scoredDays, 5)
  assert.equal(analysis.moodSummary.hasEnoughData, true)
  assert.equal(analysis.moodSummary.averageScore, 6)
})

test('buildLocalJournalSummary is deterministic, mentions exclusions and is non-clinical', () => {
  const analysis = analyzeJournalLocally({ entries: sampleEntries, excludedIds: [4], moods: [], includeThemes: true })
  const summary = buildLocalJournalSummary(analysis, { includeThemes: true })
  assert.match(summary, /3 journal entries/)
  assert.match(summary, /does not interpret or diagnose/i)
  assert.match(summary, /not a diagnosis/i)
  const empty = buildLocalJournalSummary(analyzeJournalLocally({ entries: [], includeThemes: false }))
  assert.match(empty, /no included journal entries/i)
})

test('buildJournalAiContext is blocked without opt-in and leaks nothing', () => {
  const blocked = buildJournalAiContext({ entries: sampleEntries, excludedIds: [4], consent: {} })
  assert.equal(blocked.allowed, false)
  assert.equal(blocked.context, null)
  assert.equal(JSON.stringify(blocked).includes('SECRET_TOKEN_XYZ'), false)
})

test('buildJournalAiContext excludes entries, respects limits and emotion consent', () => {
  const many = []
  for (let index = 0; index < 20; index += 1) {
    many.push(entry(index + 1, `2026-01-${String((index % 28) + 1).padStart(2, '0')}`, `Entry ${index + 1}`, `Work stress ${'word '.repeat(250)}`, { tags: 'work' }))
  }
  many.push(entry(999, '2026-01-15', 'EXCLUDED TITLE', 'EXCLUDED_SECRET_BODY work family', { tags: 'private' }))
  const consent = { journal_analysis_enabled: true, journal_emotion_analysis_enabled: false }
  const built = buildJournalAiContext({
    entries: many,
    excludedIds: [999],
    moods: [{ log_date: '2026-01-01', mood: 'happy', score: 8 }],
    startDate: '2026-01-01',
    endDate: '2026-01-31',
    consent
  })
  assert.equal(built.allowed, true)
  const context = built.context
  assert.ok(context.entries.length <= JOURNAL_CONTEXT_LIMITS.maxEntries)
  assert.equal(context.entriesTruncated > 0, true)
  const totalChars = context.entries.reduce((sum, item) => sum + item.excerpt.length, 0)
  assert.ok(totalChars <= JOURNAL_CONTEXT_LIMITS.totalCharBudget)
  for (const item of context.entries) {
    assert.ok(item.excerpt.length <= JOURNAL_CONTEXT_LIMITS.maxCharsPerEntry)
    assert.notEqual(item.entry_id, 999)
  }
  const json = JSON.stringify(context)
  assert.equal(json.includes('EXCLUDED_SECRET_BODY'), false)
  assert.equal(json.includes('EXCLUDED TITLE'), false)
  // Emotion consent off => no themes and no mood summary in facts.
  assert.equal(context.facts.themes, null)
  assert.equal(context.facts.moodSummary, null)
  assert.equal(context.facts.emotionThemesConsent, false)
  assert.equal(context.excludedEntriesRemoved, 1)

  const withEmotion = buildJournalAiContext({
    entries: sampleEntries,
    excludedIds: [4],
    moods: [{ log_date: '2026-01-02', mood: 'happy', score: 8 }, { log_date: '2026-01-03', mood: 'calm', score: 7 }],
    startDate: '2026-01-01',
    endDate: '2026-01-31',
    consent: { journal_analysis_enabled: true, journal_emotion_analysis_enabled: true }
  })
  assert.equal(withEmotion.allowed, true)
  assert.equal(Array.isArray(withEmotion.context.facts.themes), true)
  assert.ok(withEmotion.context.facts.moodSummary)
  assert.equal(JSON.stringify(withEmotion.context).includes('SECRET_TOKEN_XYZ'), false)
})

test('validateJournalAiOutput strips themes without separate consent and rejects diagnoses', () => {
  const output = {
    summary: 'You wrote about work and family this week.',
    observations: ['Work appeared in two entries.'],
    themes: [{ label: 'Work', description: 'Mentioned in two entries', evidence_count: 2 }],
    questions: ['What helped you feel calm?'],
    support_suggestion: ''
  }
  const withoutConsent = validateJournalAiOutput(output, { allowEmotionThemes: false, entryCount: 3 })
  assert.equal(withoutConsent.ok, true)
  assert.deepEqual(withoutConsent.value.themes, [])
  assert.equal(withoutConsent.value.note, 'Based on 3 included journal entries.')

  const withConsent = validateJournalAiOutput(output, { allowEmotionThemes: true, entryCount: 3 })
  assert.equal(withConsent.ok, true)
  assert.equal(withConsent.value.themes.length, 1)
  assert.equal(withConsent.value.themes[0].evidenceCount, 2)

  const diagnostic = validateJournalAiOutput({
    summary: 'You likely have depression and generalised anxiety.',
    observations: [],
    themes: [],
    questions: []
  }, { allowEmotionThemes: true, entryCount: 3 })
  assert.equal(diagnostic.ok, false)
  assert.match(diagnostic.errors.join(' '), /diagnostic/i)

  const empty = validateJournalAiOutput(null)
  assert.equal(empty.ok, false)
})
