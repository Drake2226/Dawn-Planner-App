// Shopping session + budget optimization orchestration. Authoritative totals
// are calculated by the deterministic optimizer in integer minor units; AI is
// only used for intent extraction, meal planning and explanation.
import * as shoppingRepo from 'src/database/repositories/shoppingRepository'
import * as aiRepo from 'src/database/repositories/aiRepository'
import { formatMoney } from 'src/utils/money'
import { optimizeBasket } from 'src/utils/shopping/budgetOptimizer'
import { STRATEGY_META } from 'src/utils/shopping/constants'
import { interpretShoppingRequest, explainOptimization } from './shoppingAiService'
import { getOffersForRequirements } from './groceryPriceService'

async function preferences() {
  try {
    return await aiRepo.ensurePreferences()
  } catch {
    return {}
  }
}

export async function createSession(data = {}) {
  return shoppingRepo.createShoppingSession({
    title: data.title || 'Shopping session',
    category_slug: data.categorySlug || 'food_groceries',
    status: 'draft',
    budget_minor: data.budgetMinor ?? null,
    budget_mode: data.budgetMode === 'flexible' ? 'flexible' : 'strict',
    request_text: data.requestText || '',
    requirements: data.requirements || [],
    location: data.location || {},
    context: data.context || {}
  })
}

// Interprets natural language and creates/updates a shopping session with
// requirements. A user-stated budget is required for budget checks; if the
// parser did not find one, the caller can supply budgetMinor explicitly.
export async function planFromRequest({ sessionId = null, text = '', budgetMinor = undefined, budgetMode = undefined, categorySlug = undefined, location = null } = {}) {
  const prefs = await preferences()
  const interpreted = await interpretShoppingRequest(text, { prefs, sessionId })
  const parsedBudget = budgetMinor !== undefined && budgetMinor !== null && budgetMinor !== ''
    ? Math.max(0, Math.round(Number(budgetMinor) || 0))
    : interpreted.budgetMinor
  const budget = Number.isFinite(Number(parsedBudget)) ? Number(parsedBudget) : null
  const mode = budgetMode ? (budgetMode === 'flexible' ? 'flexible' : 'strict') : interpreted.budgetMode
  const category = categorySlug || interpreted.categorySlug || 'food_groceries'
  const context = {
    summary: interpreted.summary,
    days: interpreted.days,
    people: interpreted.people,
    mealsPerDay: interpreted.mealsPerDay,
    dietaryPreferences: interpreted.dietaryPreferences,
    brands: interpreted.brands,
    warnings: interpreted.warnings,
    source: interpreted.source,
    meta: interpreted.meta,
    assumptions: interpreted.warnings
  }
  let session
  if (sessionId) {
    const existing = await shoppingRepo.getShoppingSession(sessionId)
    if (!existing) throw new Error('Shopping session not found.')
    session = await shoppingRepo.updateShoppingSession(sessionId, {
      title: text.slice(0, 80) || existing.title,
      category_slug: category,
      budget_minor: budget,
      budget_mode: mode,
      request_text: text.slice(0, 2000),
      requirements: interpreted.requirements,
      context: { ...existing.context, ...context },
      status: 'draft',
      ...(location ? { location } : {})
    })
  } else {
    session = await shoppingRepo.createShoppingSession({
      title: text.slice(0, 80) || 'Shopping session',
      category_slug: category,
      status: 'draft',
      budget_minor: budget,
      budget_mode: mode,
      request_text: text.slice(0, 2000),
      requirements: interpreted.requirements,
      location: location || {},
      context
    })
  }
  return { session, interpreted, budgetMinor: budget, budgetMode: mode, categorySlug: category }
}

export async function saveSessionRequirements(sessionId, { requirements = undefined, budgetMinor = undefined, budgetMode = undefined, categorySlug = undefined, title = undefined, context = undefined, location = undefined } = {}) {
  const existing = await shoppingRepo.getShoppingSession(sessionId)
  if (!existing) throw new Error('Shopping session not found.')
  const patch = {}
  if (Array.isArray(requirements)) patch.requirements = requirements.map(item => ({
    name: String(item.name || '').trim(),
    quantity: Math.max(0.0001, Number(item.quantity) || 1),
    unit: String(item.unit || 'pc'),
    essential: item.essential !== false,
    notes: item.notes || '',
    brands: Array.isArray(item.brands) ? item.brands : []
  })).filter(item => item.name)
  if (budgetMinor !== undefined) {
    if (budgetMinor === null || budgetMinor === '') patch.budget_minor = null
    else if (Number.isFinite(Number(budgetMinor)) && Number(budgetMinor) >= 0) patch.budget_minor = Math.round(Number(budgetMinor))
    else throw new Error('Enter a valid budget amount.')
  }
  if (budgetMode !== undefined) patch.budget_mode = budgetMode === 'flexible' ? 'flexible' : 'strict'
  if (categorySlug !== undefined) patch.category_slug = categorySlug
  if (title !== undefined) patch.title = String(title).slice(0, 160)
  if (context !== undefined) patch.context = { ...existing.context, ...context }
  if (location !== undefined) patch.location = { ...existing.location, ...location }
  return shoppingRepo.updateShoppingSession(sessionId, patch)
}

// Re-evaluates budget flags when the user manually chooses another strategy.
export function applySelectedStrategy(optimization, strategyKey) {
  if (!optimization || !strategyKey || !optimization.strategies?.[strategyKey]) return optimization
  const strategy = optimization.strategies[strategyKey]
  const budgetMinor = optimization.budgetMinor
  const mode = optimization.budgetMode === 'flexible' ? 'flexible' : 'strict'
  const next = JSON.parse(JSON.stringify(optimization))
  const chosen = next.strategies[strategyKey]
  let budgetStatus = 'incomplete'
  let confirmable = false
  let requiresApproval = false
  if (chosen.applicable !== false && chosen.complete) {
    if (budgetMinor === null || budgetMinor === undefined) {
      budgetStatus = 'no_budget'
      confirmable = true
    } else if (chosen.totalMinor <= budgetMinor) {
      budgetStatus = 'within_budget'
      confirmable = true
    } else if (mode === 'strict') {
      budgetStatus = 'over_budget'
      confirmable = false
    } else {
      budgetStatus = 'over_budget_requires_approval'
      confirmable = true
      requiresApproval = true
    }
  }
  chosen.withinBudget = budgetMinor === null || budgetMinor === undefined ? null : chosen.totalMinor <= budgetMinor
  chosen.overageMinor = budgetMinor === null || budgetMinor === undefined ? 0 : Math.max(0, chosen.totalMinor - budgetMinor)
  chosen.budgetStatus = budgetStatus
  chosen.confirmable = confirmable
  chosen.requiresApproval = requiresApproval
  next.recommendedStrategy = strategyKey
  next.recommended = chosen
  next.budgetStatus = budgetStatus
  next.confirmable = confirmable
  next.requiresApproval = requiresApproval
  next.missingCount = chosen.missingPriceCount
  next.isComplete = Boolean(chosen.complete)
  next.isFullyVerified = Boolean(chosen.isFullyVerified)
  next.notes = [...(next.notes || [])]
  if (budgetStatus === 'over_budget') next.notes.push('Selected strategy exceeds the strict budget and cannot be confirmed. Increase budget, switch to flexible mode, or choose another strategy.')
  if (budgetStatus === 'over_budget_requires_approval') next.notes.push('Selected strategy exceeds the budget and needs explicit approval in flexible mode.')
  if (budgetStatus === 'incomplete') next.notes.push('Selected strategy is incomplete because some prices are missing.')
  return next
}

async function persistPlan({ sessionId, optimization, advice = null, requestText = '' }) {
  const recommended = optimization.recommended
  if (!recommended) return null
  const items = (recommended.items || []).map(item => ({
    variant_id: item.variant_id,
    product_name: item.product_name,
    brand: item.brand,
    store_id: item.store_id,
    branch_id: item.branch_id,
    quantity: item.quantity,
    unit: item.unit,
    packages: item.packages,
    package_price_minor: item.package_price_minor,
    unit_price_minor: item.unit_price_minor,
    line_total_minor: item.line_total_minor,
    price_observation_id: item.price_observation_id,
    price_status: item.price_status,
    source_key: item.source_key,
    is_estimated: item.is_estimated,
    sort_order: 0
  }))
  const summary = advice?.summary || `${STRATEGY_META[recommended.key]?.label || recommended.key}: ${formatMoney(recommended.totalMinor || 0, 'PHP')} for ${items.length} priced item(s).`
  return shoppingRepo.createShoppingPlan({
    session_id: sessionId,
    strategy: recommended.key,
    summary,
    budget_minor: optimization.budgetMinor,
    estimated_total_minor: recommended.totalMinor,
    transport_estimate_minor: recommended.transportMinor,
    remaining_budget_minor: recommended.remainingBudgetMinor,
    is_fully_priced: recommended.isFullyPriced,
    missing_price_count: recommended.missingPriceCount,
    provider_name: advice?.source === 'ai' ? advice.meta?.provider || '' : '',
    model: advice?.source === 'ai' ? advice.meta?.model || '' : '',
    source: advice?.source === 'ai' ? 'ai' : 'local',
    plan_json: {
      request_text: String(requestText || '').slice(0, 1000),
      budget_mode: optimization.budgetMode,
      budget_status: optimization.budgetStatus,
      confirmable: optimization.confirmable,
      requiresApproval: optimization.requiresApproval,
      isComplete: optimization.isComplete,
      isFullyVerified: optimization.isFullyVerified,
      notes: optimization.notes,
      strategies: optimization.strategies,
      advice,
      generated_at: optimization.generatedAt
    }
  }, items)
}

// Runs deterministic optimization for a session using stored branch-specific
// observations and persists the plan plus optional AI explanation.
export async function optimizeSession(sessionId, { transportEstimateMinor = 0, preferredBranchId = null, withAdvice = true, requestText = '' } = {}) {
  const session = await shoppingRepo.getShoppingSession(sessionId)
  if (!session) throw new Error('Shopping session not found.')
  const requirements = session.requirements || []
  if (!requirements.length) throw new Error('Add at least one product or ingredient requirement before optimizing.')
  const selectedStores = await shoppingRepo.listSelectedStores(sessionId)
  const branchIds = selectedStores.map(branch => branch.id)
  const center = session.location && Number.isFinite(Number(session.location.latitude)) && Number.isFinite(Number(session.location.longitude))
    ? { latitude: Number(session.location.latitude), longitude: Number(session.location.longitude) }
    : null
  const { offers, matches, branches } = await getOffersForRequirements(requirements, { branchIds, center })
  const optimization = optimizeBasket({
    requirements,
    offers,
    budgetMinor: session.budget_minor,
    budgetMode: session.budget_mode,
    transportEstimateMinor,
    preferredBranchId
  })
  if (!branchIds.length) {
    optimization.notes.unshift('No store branches are selected yet. Select nearby Puregold, Robinsons Supermarket, SM Supermarket or other grocery branches before comparing branch prices.')
  }
  optimization.selectedStores = branches
  optimization.offerMatches = matches
  await shoppingRepo.createOptimizationResult({
    session_id: sessionId,
    budgetMode: optimization.budgetMode,
    strategies: optimization.strategies,
    recommendedStrategy: optimization.recommendedStrategy || ''
  }).catch(() => {})
  const updatedSession = await shoppingRepo.updateShoppingSession(sessionId, { status: optimization.recommended ? 'planned' : session.status })
  let advice = null
  if (withAdvice && optimization.recommended) {
    const prefs = await preferences()
    advice = await explainOptimization({
      optimization,
      requestText: requestText || session.request_text,
      prefs,
      sessionId
    }).catch(() => null)
  }
  const plan = optimization.recommended
    ? await persistPlan({ sessionId, optimization, advice, requestText: requestText || session.request_text })
    : null
  if (advice && plan) {
    for (const rec of advice.recommendations || []) {
      await shoppingRepo.createShoppingAiRecommendation({
        session_id: sessionId, plan_id: plan.id, kind: 'optimization_advice',
        title: rec.title, explanation: rec.explanation, payload: { priority: rec.priority, source: advice.source }
      }).catch(() => {})
    }
  }
  return { session: updatedSession, optimization, plan, advice, offerMatches: matches, selectedStores }
}

export async function saveOptimizationChoice(sessionId, optimization, advice = null, { transportEstimateMinor = 0 } = {}) {
  const session = await shoppingRepo.getShoppingSession(sessionId)
  if (!session) throw new Error('Shopping session not found.')
  const plan = await persistPlan({ sessionId, optimization, advice, requestText: session.request_text })
  return plan
}

export async function getSession(sessionId) {
  return shoppingRepo.getShoppingSession(sessionId)
}

export async function listSessions(limit = 30) {
  return shoppingRepo.listShoppingSessions(limit)
}

export async function deleteSession(sessionId) {
  await shoppingRepo.deleteShoppingSession(sessionId)
  return { deleted: true, id: sessionId }
}
