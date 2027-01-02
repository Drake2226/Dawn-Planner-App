// Habit Intelligence service. Pattern analysis is deterministic and local.
// AI, when available and allowed, only rephrases the validated facts. Habit
// rates, streaks and XP remain owned by HabitService/gamification.
import * as aiRepo from 'src/database/repositories/aiRepository'
import { todayISO } from 'src/utils/dates'
import {
  analyzeHabitPatterns,
  buildHabitFactsForAi,
  buildHabitRecommendations
} from 'src/utils/ai/habitAnalyzer'
import { AI_PROMPT_VERSION, parseJsonResponse, validateInsightOutput } from 'src/utils/ai/structured'
import { getGoalsWithMilestones } from 'src/services/GoalService'
import { getHabitsWithStats } from 'src/services/HabitService'
import { runStructuredAi } from './orchestrator'
import { buildFeatureInsightMessages } from './prompts'
import { recommendationDedupeKey, syncRecommendations } from './recommendationService'

// Calendar-linked habits are analyzed locally. For AI context, linked goal
// titles are stripped if goal sharing is turned off.
function sanitizeFactsForSharing(facts, prefs) {
  if (prefs.share_goals !== false) return facts
  const walk = value => {
    if (Array.isArray(value)) return value.map(walk)
    if (value && typeof value === 'object') {
      const out = {}
      for (const [key, item] of Object.entries(value)) {
        if (/goal/i.test(key)) out[key] = null
        else out[key] = walk(item)
      }
      return out
    }
    return value
  }
  return walk(facts)
}

export async function loadHabitAnalysis({ today = todayISO() } = {}) {
  const [habits, goals] = await Promise.all([
    getHabitsWithStats({ includeArchived: true }).catch(() => []),
    getGoalsWithMilestones().catch(() => [])
  ])
  const analysis = analyzeHabitPatterns(habits || [], { today, goals: goals || [] })
  return { analysis, habits: habits || [], goals: goals || [] }
}

function buildLocalHabitSummary(analysis) {
  const points = []
  if (!analysis?.hasEnoughOverallData) {
    return {
      summary: 'There is not enough scheduled habit history yet for reliable patterns. Dawn AI needs at least one habit with 7 scheduled days in the last 28 days; keep logging and check back.',
      points: [
        `Tracked habits: ${analysis?.habits?.length || 0}.`,
        'Habit rates and streaks come from your real completion logs only.'
      ]
    }
  }
  const parts = []
  if (analysis.mostConsistent) {
    parts.push(`${analysis.mostConsistent.name} is your most consistent habit with enough data (${analysis.mostConsistent.last28.rate}% of scheduled days completed in the last 28 days).`)
  }
  if (analysis.leastConsistent && analysis.leastConsistent.id !== analysis.mostConsistent?.id) {
    parts.push(`${analysis.leastConsistent.name} has the lowest measured consistency (${analysis.leastConsistent.last28.rate}%).`)
  }
  parts.push(`Habit patterns are computed locally from your real logs for ${analysis.today}.`)
  if (analysis.mostConsistent) {
    points.push(`${analysis.mostConsistent.name}: ${analysis.mostConsistent.last28.completed} of ${analysis.mostConsistent.last28.scheduled} scheduled days completed in the last 28 days; current streak ${analysis.mostConsistent.currentStreak}.`)
  }
  if (analysis.leastConsistent && analysis.leastConsistent.id !== analysis.mostConsistent?.id) {
    points.push(`${analysis.leastConsistent.name}: ${analysis.leastConsistent.last28.completed} of ${analysis.leastConsistent.last28.scheduled} scheduled days completed (${analysis.leastConsistent.last28.rate}%).`)
  }
  const weekdayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
  for (const day of (analysis.bestWeekdays || []).slice(0, 2)) {
    const label = day?.label || weekdayNames[Number(day?.day)] || 'That weekday'
    if (day) points.push(`${label} is one of your stronger weekdays for habit completion (${day.rate}% across ${day.scheduled} scheduled days logged).`)
  }
  for (const risk of (analysis.streakRisks || []).slice(0, 3)) {
    if (risk && risk.name) points.push(`Streak at risk today: ${risk.name} is scheduled today and not logged yet (current streak ${risk.currentStreak}).`)
  }
  const linked = (analysis.habits || []).filter(item => item.linkedGoal?.title)
  for (const item of linked.slice(0, 3)) {
    points.push(`${item.name} is linked to the goal "${item.linkedGoal.title}" (goal progress ${item.linkedGoal.progress}%).`)
  }
  return { summary: parts.join(' '), points: points.slice(0, 8) }
}

function localRecommendationItems(analysis, today) {
  return (buildHabitRecommendations(analysis) || []).map(item => {
    const habitMatch = /:smaller:(\d+)/.exec(item.dedupeKey || '') || /:([a-z]+):(\d+)/.exec(item.dedupeKey || '')
    const sourceId = habitMatch ? habitMatch[2] : ''
    return {
      dedupeKey: item.dedupeKey,
      title: item.title,
      explanation: item.explanation,
      priority: item.priority || 'medium',
      confidence: item.confidence ?? 0.7,
      evidence: item.evidence || {},
      sourceModule: sourceId ? 'habit' : '',
      sourceRecordId: sourceId
    }
  })
}

export async function getHabitIntelligence({ today = todayISO() } = {}) {
  const { analysis } = await loadHabitAnalysis({ today })
  const [latestInsight, storedRecommendations] = await Promise.all([
    aiRepo.listInsights({ feature: 'habits', limit: 1 }).then(rows => rows[0] || null).catch(() => null),
    aiRepo.listRecommendations({ feature: 'habits', status: 'active', limit: 20 }).catch(() => [])
  ])
  return {
    analysis,
    localSummary: buildLocalHabitSummary(analysis),
    recommendations: storedRecommendations,
    latestInsight
  }
}

export async function generateHabitInsight({ today = todayISO() } = {}) {
  const prefs = await aiRepo.ensurePreferences()
  const { analysis } = await loadHabitAnalysis({ today })
  const local = buildLocalHabitSummary(analysis)
  const localRecs = localRecommendationItems(analysis, today)
  const canUseAi = Boolean(prefs.ai_enabled) && prefs.share_habits !== false

  let result
  if (!canUseAi) {
    result = {
      source: 'local',
      value: { summary: local.summary, points: local.points, recommendations: [] },
      meta: { usedFallback: true, reason: !prefs.ai_enabled ? 'ai_disabled' : 'sharing_disabled', errors: [] }
    }
  } else {
    const facts = sanitizeFactsForSharing(buildHabitFactsForAi(analysis), prefs)
    const messages = buildFeatureInsightMessages({
      feature: 'habits',
      facts,
      instructions: 'Mention weekday patterns and habits with weak consistency only when the facts include enough data. Keep suggestions small and practical. Streaks and rates must match the facts exactly.'
    })
    result = await runStructuredAi({
      feature: 'habit_insight',
      messages,
      maxTokens: 1500,
      parse: rawText => validateInsightOutput(parseJsonResponse(rawText), { maxPoints: 8 }),
      fallback: { summary: local.summary, points: local.points, recommendations: [] }
    })
  }

  const usedAi = result.source === 'ai'
  const meta = result.meta || {}
  const value = result.value || { summary: local.summary, points: local.points, recommendations: [] }
  const evidence = {
    source: usedAi ? 'ai' : 'local',
    usedFallback: !usedAi,
    fallbackReason: usedAi ? null : (meta.reason || 'local'),
    provider: usedAi ? meta.provider || '' : '',
    model: usedAi ? meta.model || '' : '',
    today,
    points: value.points || [],
    recommendations: value.recommendations || [],
    hasEnoughData: Boolean(analysis.hasEnoughOverallData),
    trackedHabits: analysis.habits?.length || 0,
    measurableHabits: analysis.withData?.length || 0,
    note: local.summary
  }
  const insight = await aiRepo.createInsight({
    feature: 'habits',
    insight_type: 'habit_summary',
    period_start: analysis.today,
    period_end: analysis.today,
    title: `Habit intelligence · ${today}`,
    summary: value.summary,
    evidence,
    confidence: usedAi ? 0.75 : 0.9,
    provider_name: usedAi ? meta.provider || '' : '',
    model: usedAi ? meta.model || '' : '',
    prompt_version: AI_PROMPT_VERSION
  }, (analysis.habits || []).slice(0, 12).map(habit => ({
    module: 'habit', record_id: habit.id, label: habit.name
  })))

  const aiItems = (value.recommendations || []).slice(0, 4).map(item => ({
    dedupeKey: recommendationDedupeKey('habits', today, item.title, 'ai'),
    title: item.title,
    explanation: item.explanation || '',
    priority: item.priority || 'medium',
    confidence: 0.65,
    evidence: { source: 'ai', today },
    sourceModule: '',
    sourceRecordId: ''
  }))
  const recommendations = await syncRecommendations({
    feature: 'habits',
    periodKey: today,
    items: [...localRecs, ...aiItems]
  })

  return { insight, recommendations, source: usedAi ? 'ai' : 'local', meta, analysis }
}

export async function listHabitInsights(limit = 10) {
  return aiRepo.listInsights({ feature: 'habits', limit })
}

export async function deleteHabitInsight(id) {
  const insight = await aiRepo.getInsight(id)
  if (!insight || insight.feature !== 'habits') throw new Error('Habit insight not found.')
  await aiRepo.deleteInsight(id)
  return { deleted: true, id }
}

export async function deleteAllHabitInsights() {
  await aiRepo.deleteInsightsByFeature('habits')
  return { deleted: true }
}
