// Budget Intelligence service. Figures come from the existing deterministic
// budget engine and recorded transactions. AI only writes a validated summary;
// it never moves money or edits budgets/transactions.
import * as aiRepo from 'src/database/repositories/aiRepository'
import * as financeRepo from 'src/database/repositories/financeRepository'
import * as budgetRepo from 'src/database/repositories/budgetRepository'
import { piniaInstance } from 'src/stores'
import { useSettingsStore } from 'src/stores/settings'
import { addDays, endOfMonth, isValidISO, monthKey, shiftMonth, startOfMonth, todayISO } from 'src/utils/dates'
import { budgetStatus } from 'src/utils/budgetEngine'
import {
  answerBudgetQuestionLocally,
  buildBudgetFactsForAi,
  detectBudgetAnomalies
} from 'src/utils/ai/budgetAnalytics'
import { AI_PROMPT_VERSION, parseJsonResponse, validateInsightOutput } from 'src/utils/ai/structured'
import { getAnalysis, getCategories, getForecast, getOverview } from 'src/services/BudgetIntelligenceService'
import { listBills } from 'src/services/RecurringBillService'
import { runStructuredAi } from './orchestrator'
import { buildFeatureInsightMessages } from './prompts'
import { recommendationDedupeKey, syncRecommendations } from './recommendationService'

function settingsSnapshot() {
  try {
    const settings = useSettingsStore(piniaInstance)
    return {
      currency: settings.currency || 'PHP',
      locale: settings.locale || 'en-PH'
    }
  } catch {
    return { currency: 'PHP', locale: 'en-PH' }
  }
}

function validMonth(month) {
  const value = String(month || '').slice(0, 7)
  return /^\d{4}-\d{2}$/.test(value) ? value : monthKey(todayISO())
}

function isoMonth(dateISO) {
  return String(dateISO || '').slice(0, 7)
}

// Loads real records needed by the deterministic analytics. Enough prior
// months are included for trailing averages and month-over-month comparisons.
export async function loadBudgetData(month = monthKey(todayISO()), today = todayISO()) {
  const activeMonth = validMonth(month)
  const { currency, locale } = settingsSnapshot()
  const start = startOfMonth(shiftMonth(activeMonth, -6))
  const end = endOfMonth(activeMonth)
  const [transactions, budgets, bills, profile, analysis, budgetSummary, forecast, overview] = await Promise.all([
    financeRepo.getTransactionsInRange(start, end).catch(() => []),
    financeRepo.getBudgetsForMonth(activeMonth).catch(() => []),
    listBills().catch(() => []),
    budgetRepo.getBudgetProfile().catch(() => null),
    getAnalysis(activeMonth, today).catch(() => null),
    getCategories(activeMonth).catch(() => null),
    getForecast(activeMonth, today).catch(() => null),
    getOverview(activeMonth, today).catch(() => null)
  ])
  const data = {
    month: activeMonth,
    today,
    currency,
    locale,
    transactions: transactions || [],
    budgets: budgets || [],
    bills: bills || [],
    profile: profile || null,
    analysis,
    budgetSummary,
    forecast,
    overview
  }
  data.anomalies = detectBudgetAnomalies({
    transactions: data.transactions,
    budgets: data.budgets,
    bills: data.bills,
    month: activeMonth,
    today,
    currency,
    locale
  })
  return data
}

function buildLocalBudgetSummary(data) {
  const overview = data.overview || {}
  const analysis = data.analysis || {}
  const forecast = data.forecast || {}
  const currency = data.currency
  const locale = data.locale
  const parts = []
  const points = []
  if (Number.isFinite(Number(analysis.expenses)) && data.transactions.length) {
    parts.push(`In ${data.month} you recorded expenses of ${formatMoneySafe(analysis.expenses, currency, locale)} and income of ${formatMoneySafe(analysis.income || 0, currency, locale)} across ${analysis.transactionCount || 0} transactions.`)
  } else {
    parts.push(`There are no recorded transactions in ${data.month} yet, so a spending summary is not available.`)
  }
  if (Number.isFinite(Number(overview.allocatedBudget)) && Number(overview.allocatedBudget) > 0) {
    const remaining = Number(overview.remainingBudget) || 0
    points.push(remaining >= 0
      ? `Allocated budget: ${formatMoneySafe(overview.allocatedBudget, currency, locale)}; remaining: ${formatMoneySafe(remaining, currency, locale)}.`
      : `Allocated budget: ${formatMoneySafe(overview.allocatedBudget, currency, locale)}; over budget by ${formatMoneySafe(Math.abs(remaining), currency, locale)}.`)
  } else {
    points.push('No monthly budget is allocated for this month yet.')
  }
  const categories = (data.budgetSummary?.categories || []).slice(0, 6)
  for (const item of categories) {
    if (!item.category) continue
    const status = item.status || budgetStatus(Number(item.spent) || 0, Number(item.budget) || 0)
    if (Number(item.budget) > 0 && ['near', 'over'].includes(status)) {
      points.push(`${item.category}: ${formatMoneySafe(item.spent, currency, locale)} of ${formatMoneySafe(item.budget, currency, locale)} (${item.utilization}% used).`)
    }
  }
  if (forecast?.isEstimate && Number.isFinite(Number(forecast.projectedSpending))) {
    points.push(`Forecast (estimate, not an actual record): projected spending of ${formatMoneySafe(forecast.projectedSpending, currency, locale)} with ${forecast.confidence?.label || 'limited confidence'}.`)
  }
  for (const anomaly of data.anomalies.slice(0, 3)) {
    points.push(`${anomaly.title}: ${anomaly.detail}`)
  }
  parts.push('Figures are computed locally from recorded transactions and budgets.')
  return { summary: parts.join(' '), points: points.slice(0, 8) }
}

function formatMoneySafe(value, currency, locale) {
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(Number(value) || 0)
  } catch {
    return `${currency} ${(Number(value) || 0).toFixed(2)}`
  }
}

function localRecommendationItems(data) {
  return (data.anomalies || []).map(anomaly => ({
    dedupeKey: recommendationDedupeKey('budget', data.month, anomaly.id, 'anomaly'),
    title: anomaly.title,
    explanation: anomaly.detail,
    priority: anomaly.severity === 'high' ? 'high' : anomaly.severity === 'low' ? 'low' : 'medium',
    confidence: 0.8,
    evidence: anomaly.evidence || {},
    sourceModule: 'budget',
    sourceRecordId: ''
  }))
}

function collectInsightSources(data) {
  const sources = []
  for (const anomaly of data.anomalies || []) {
    for (const id of (anomaly.transaction_ids || []).slice(0, 5)) {
      sources.push({ module: 'transaction', record_id: String(id), label: anomaly.title })
    }
  }
  const seen = new Set()
  return sources.filter(source => {
    const key = `${source.module}:${source.record_id}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  }).slice(0, 12)
}

export async function getBudgetIntelligence({ month = monthKey(todayISO()), today = todayISO() } = {}) {
  const data = await loadBudgetData(month, today)
  const [latestInsight, storedRecommendations] = await Promise.all([
    aiRepo.listInsights({ feature: 'budget', limit: 1 }).then(rows => rows[0] || null).catch(() => null),
    aiRepo.listRecommendations({ feature: 'budget', status: 'active', limit: 20 }).catch(() => [])
  ])
  return {
    data,
    localSummary: buildLocalBudgetSummary(data),
    anomalies: data.anomalies,
    recommendations: storedRecommendations,
    latestInsight
  }
}

export function answerBudgetQuestion(question, data) {
  return answerBudgetQuestionLocally(question, data)
}

// Generates a grounded insight. If the provider is unavailable or its output
// fails validation, a deterministic local summary is stored instead and the
// caller can tell the difference via insight.evidence.source.
export async function generateBudgetInsight({ month = monthKey(todayISO()), today = todayISO() } = {}) {
  const prefs = await aiRepo.ensurePreferences()
  const data = await loadBudgetData(month, today)
  const local = buildLocalBudgetSummary(data)
  const localRecommendations = localRecommendationItems(data)

  let result
  const canUseAi = Boolean(prefs.ai_enabled) && prefs.share_finance !== false
  if (!canUseAi) {
    result = {
      source: 'local',
      value: { summary: local.summary, points: local.points, recommendations: [] },
      meta: { usedFallback: true, reason: !prefs.ai_enabled ? 'ai_disabled' : 'sharing_disabled', errors: [] }
    }
  } else {
    const facts = buildBudgetFactsForAi(data)
    const messages = buildFeatureInsightMessages({
      feature: 'budget',
      facts,
      instructions: 'Explain the recorded month, budget status, anomalies and the labeled forecast. Keep each point short. Recommendations must be practical budgeting habits, not financial product advice.'
    })
    result = await runStructuredAi({
      feature: 'budget_insight',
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
    month: data.month,
    points: value.points || [],
    recommendations: value.recommendations || [],
    anomalyCount: (data.anomalies || []).length,
    note: local.summary
  }
  const insight = await aiRepo.createInsight({
    feature: 'budget',
    insight_type: 'budget_summary',
    period_start: startOfMonth(data.month),
    period_end: endOfMonth(data.month),
    title: `Budget intelligence · ${data.month}`,
    summary: value.summary,
    evidence,
    confidence: usedAi ? 0.75 : 0.9,
    provider_name: usedAi ? meta.provider || '' : '',
    model: usedAi ? meta.model || '' : '',
    prompt_version: AI_PROMPT_VERSION
  }, collectInsightSources(data))

  // Store deterministic anomaly recommendations plus AI suggestions (suggestions
  // only, never actions). AI recommendations are deduped by title slug.
  const aiItems = (value.recommendations || []).slice(0, 4).map(item => ({
    dedupeKey: recommendationDedupeKey('budget', data.month, item.title, 'ai'),
    title: item.title,
    explanation: item.explanation || '',
    priority: item.priority || 'medium',
    confidence: 0.65,
    evidence: { source: 'ai', month: data.month },
    sourceModule: 'budget',
    sourceRecordId: ''
  }))
  const recommendations = await syncRecommendations({
    feature: 'budget',
    periodKey: data.month,
    items: [...localRecommendations, ...aiItems]
  })

  return {
    insight,
    recommendations,
    source: usedAi ? 'ai' : 'local',
    meta,
    data
  }
}

export async function listBudgetInsights(limit = 10) {
  return aiRepo.listInsights({ feature: 'budget', limit })
}

export async function deleteBudgetInsight(id) {
  const insight = await aiRepo.getInsight(id)
  if (!insight || insight.feature !== 'budget') throw new Error('Budget insight not found.')
  await aiRepo.deleteInsight(id)
  return { deleted: true, id }
}

export async function deleteAllBudgetInsights() {
  await aiRepo.deleteInsightsByFeature('budget')
  return { deleted: true }
}

export { addDays, isoMonth, isValidISO }
