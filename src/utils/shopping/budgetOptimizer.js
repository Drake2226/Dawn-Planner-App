// Deterministic, decimal-safe (integer minor units) shopping basket optimizer.
// Pure module: no database or network access. AI never computes authoritative
// totals; this engine is the single source of truth for basket math and budget
// compliance. Missing or non-comparable offers are reported, never invented.
import { packagesNeeded, unitPriceMinor, normalizeUnit } from './units.js'
import {
  evaluatePriceStatus,
  isSelectablePriceStatus,
  isVerifiedPriceStatus,
  priceStatusMeta
} from './priceFreshness.js'
import { STRATEGY_META, TRIP_TRANSPORT_DEFAULT_MINOR } from './constants.js'

function toSafeMinor(value) {
  const number = Number(value)
  return Number.isSafeInteger(number) && number >= 0 ? number : null
}

function storeKeyOf(offer) {
  return String(offer.branch_id ?? offer.store_id ?? offer.store_key ?? 'unspecified')
}

function storeLabelOf(offer) {
  return String(offer.branch_name || offer.store_name || offer.store_label || 'Selected store')
}

function normalizeOffer(raw, now) {
  if (!raw || typeof raw !== 'object') return null
  const priceMinor = toSafeMinor(raw.price_minor)
  if (priceMinor === null) return null
  const packageQuantity = Number(raw.package_quantity)
  const unit = normalizeUnit(raw.unit)
  if (!Number.isFinite(packageQuantity) || packageQuantity <= 0) return null
  const rawStatus = raw.price_status || raw.verification_status
  let status
  if (!rawStatus) {
    status = evaluatePriceStatus(raw, now)
  } else if (rawStatus === 'unavailable' || rawStatus === 'expired' || rawStatus === 'reference_estimate') {
    status = rawStatus
  } else {
    // Re-evaluate freshness against the observation timestamp even when the
    // caller already supplied a status label.
    status = evaluatePriceStatus({ ...raw, verification_status: rawStatus }, now)
  }
  const availability = String(raw.availability_status || 'unknown')
  const unitPrice = toSafeMinor(raw.unit_price_minor) ??
    unitPriceMinor(priceMinor, packageQuantity, unit)?.unitPriceMinor ?? null
  return {
    ...raw,
    requirement_index: raw.requirement_index === undefined ? null : Number(raw.requirement_index),
    variant_id: raw.variant_id ?? null,
    product_id: raw.product_id ?? null,
    price_minor: priceMinor,
    package_quantity: packageQuantity,
    unit,
    unit_price_minor: unitPrice,
    price_status: status,
    price_status_label: priceStatusMeta(status).label,
    is_verified: isVerifiedPriceStatus(status),
    availability_status: availability,
    store_key: storeKeyOf(raw),
    store_label: storeLabelOf(raw),
    distance_km: Number.isFinite(Number(raw.distance_km)) ? Number(raw.distance_km) : null,
    source_key: raw.source_key || ''
  }
}

function offerSelectable(offer) {
  if (!isSelectablePriceStatus(offer.price_status)) return false
  if (offer.price_status === 'reference_estimate') return false
  if (offer.availability_status === 'out_of_stock') return false
  return true
}

function lineForRequirement(requirement, offer) {
  const packages = packagesNeeded(requirement.quantity, requirement.unit, offer.package_quantity, offer.unit)
  if (packages === null) return null
  const lineTotal = offer.price_minor * packages
  if (!Number.isSafeInteger(lineTotal)) return null
  return { packages, lineTotal }
}

function cheapestLineFor(req, reqIndex, offers) {
  const candidates = []
  for (const offer of offers) {
    if (offer.requirement_index !== null && offer.requirement_index !== reqIndex) continue
    if (!offerSelectable(offer)) continue
    const line = lineForRequirement(req, offer)
    if (!line) continue
    candidates.push({ offer, ...line })
  }
  candidates.sort((a, b) =>
    a.lineTotal - b.lineTotal ||
    Number(b.offer.is_verified) - Number(a.offer.is_verified) ||
    (a.offer.distance_km ?? Infinity) - (b.offer.distance_km ?? Infinity)
  )
  return candidates[0] || null
}

function pickLine(requirement, reqIndex, offer, line) {
  return {
    requirement_index: reqIndex,
    requirement_name: requirement.name,
    requirement_quantity: requirement.quantity,
    requirement_unit: normalizeUnit(requirement.unit),
    essential: requirement.essential !== false,
    variant_id: offer.variant_id,
    product_id: offer.product_id,
    product_name: offer.product_name || requirement.name,
    brand: offer.brand || '',
    variant_label: offer.variant_label || '',
    store_id: offer.store_id ?? null,
    branch_id: offer.branch_id ?? null,
    store_key: offer.store_key,
    store_name: offer.store_name || offer.store_label,
    branch_name: offer.branch_name || '',
    store_label: offer.store_label,
    distance_km: offer.distance_km,
    quantity: requirement.quantity,
    unit: normalizeUnit(requirement.unit),
    package_quantity: offer.package_quantity,
    package_unit: offer.unit,
    packages: line.packages,
    unit_price_minor: offer.unit_price_minor,
    package_price_minor: offer.price_minor,
    line_total_minor: line.lineTotal,
    price_observation_id: offer.observation_id ?? null,
    price_status: offer.price_status,
    price_status_label: offer.price_status_label,
    source_key: offer.source_key,
    is_estimated: !offer.is_verified,
    is_verified: offer.is_verified,
    availability_status: offer.availability_status,
    observation_timestamp: offer.observation_timestamp || offer.retrieved_at || '',
    offer
  }
}

function summarizeStores(picks) {
  const map = new Map()
  for (const pick of picks) {
    if (!map.has(pick.store_key)) {
      map.set(pick.store_key, {
        store_key: pick.store_key,
        store_id: pick.store_id,
        branch_id: pick.branch_id,
        store_name: pick.store_name,
        branch_name: pick.branch_name,
        store_label: pick.store_label,
        distance_km: pick.distance_km
      })
    }
  }
  return [...map.values()]
}

function finalizeStrategy({
  key,
  picks,
  requirements,
  budgetMinor,
  budgetMode,
  transportEstimateMinor,
  notes = [],
  applicable = true
}) {
  let activePicks = [...picks]
  const droppedOptional = []
  const transportPerStore = Math.max(0, Number(transportEstimateMinor) || 0)
  const essentialCount = requirements.filter(req => req.essential !== false).length
  const effectiveEssential = (req) => req.essential !== false || essentialCount === 0

  const compute = items => {
    let subtotal = 0
    let estimatedCount = 0
    let verifiedCount = 0
    for (const item of items) {
      subtotal += item.line_total_minor
      if (item.is_estimated) estimatedCount += 1
      else verifiedCount += 1
    }
    const stores = summarizeStores(items)
    const transportMinor = transportPerStore * stores.length
    const totalMinor = subtotal + transportMinor
    const remaining = Number.isFinite(Number(budgetMinor)) ? Number(budgetMinor) - totalMinor : null
    return { subtotal, transportMinor, totalMinor, remaining, stores, estimatedCount, verifiedCount }
  }

  // Strict budgets never keep optional items that push the basket above budget.
  if (budgetMode === 'strict' && Number.isFinite(Number(budgetMinor))) {
    let totals = compute(activePicks)
    while (totals.totalMinor > Number(budgetMinor)) {
      const optionalPicks = activePicks
        .filter(pick => !effectiveEssential(requirements[pick.requirement_index] || {}))
        .sort((a, b) => b.line_total_minor - a.line_total_minor)
      if (!optionalPicks.length) break
      const removePick = optionalPicks[0]
      activePicks = activePicks.filter(pick => pick !== removePick)
      droppedOptional.push({
        requirement_index: removePick.requirement_index,
        requirement_name: removePick.requirement_name,
        reason: 'Optional item removed to stay within the strict budget.'
      })
      totals = compute(activePicks)
    }
  }

  const chosenByReq = new Map(activePicks.map(pick => [pick.requirement_index, pick]))
  const items = activePicks.map(({ offer, ...rest }) => rest)
  const missing = []
  for (let index = 0; index < requirements.length; index += 1) {
    const req = requirements[index]
    if (chosenByReq.has(index)) continue
    const dropped = droppedOptional.find(item => item.requirement_index === index)
    if (dropped) continue
    missing.push({
      requirement_index: index,
      requirement_name: req.name,
      quantity: req.quantity,
      unit: normalizeUnit(req.unit),
      essential: req.essential !== false,
      reason: req.essential === false ? 'Optional item has no priced offer.' : 'No comparable priced offer found at the eligible stores.'
    })
  }
  const totals = compute(activePicks)
  const missingEssential = missing.filter(item => item.essential || essentialCount === 0)
  const complete = missingEssential.length === 0 && items.length > 0
  const withBudget = Number.isFinite(Number(budgetMinor))
  const withinBudget = withBudget ? totals.totalMinor <= Number(budgetMinor) : null
  const overageMinor = withBudget ? Math.max(0, totals.totalMinor - Number(budgetMinor)) : 0
  const notesOut = [...notes]
  if (totals.transportMinor > 0) notesOut.push(`Transport estimate: ₱${(totals.transportMinor / 100).toFixed(2)} across ${totals.stores.length} store trip(s).`)
  if (transportPerStore === TRIP_TRANSPORT_DEFAULT_MINOR) notesOut.push('No transport cost was estimated; set a trip estimate if travel cost matters.')
  if (droppedOptional.length) notesOut.push(`${droppedOptional.length} optional item(s) left out to respect the strict budget.`)
  if (missing.length) notesOut.push(`${missing.length} requirement(s) have no comparable available price.`)

  return {
    key,
    label: STRATEGY_META[key]?.label || key,
    description: STRATEGY_META[key]?.desc || '',
    applicable: Boolean(applicable),
    complete,
    items,
    stores: totals.stores,
    storeCount: totals.stores.length,
    subtotalMinor: totals.subtotal,
    transportMinor: totals.transportMinor,
    totalMinor: totals.totalMinor,
    remainingBudgetMinor: totals.remaining,
    withinBudget,
    overageMinor,
    missing,
    droppedOptional,
    estimatedCount: totals.estimatedCount,
    verifiedCount: totals.verifiedCount,
    isFullyPriced: complete && missing.length === 0,
    isFullyVerified: complete && missing.length === 0 && totals.estimatedCount === 0,
    missingPriceCount: missing.length,
    requiresApproval: false,
    notes: notesOut
  }
}

function buildPickForStoreStoreMap(requirements, normalizedOffers, reqIndexes) {
  const stores = new Map()
  for (const offer of normalizedOffers) {
    if (!offerSelectable(offer)) continue
    if (!stores.has(offer.store_key)) stores.set(offer.store_key, offer)
  }
  const result = []
  for (const storeKey of stores.keys()) {
    const picks = []
    for (const reqIndex of reqIndexes) {
      const req = requirements[reqIndex]
      const storeOffers = normalizedOffers.filter(offer => offer.store_key === storeKey && (offer.requirement_index === null || offer.requirement_index === reqIndex))
      const best = cheapestLineFor(req, reqIndex, storeOffers)
      if (best) picks.push(pickLine(req, reqIndex, best.offer, best))
    }
    if (picks.length) result.push({ storeKey, picks })
  }
  return result
}

function pickOfferAtStoreForRequirement(req, reqIndex, offers, storeKey) {
  const storeOffers = offers.filter(offer => offer.store_key === storeKey && (offer.requirement_index === null || offer.requirement_index === reqIndex))
  const best = cheapestLineFor(req, reqIndex, storeOffers)
  return best ? pickLine(req, reqIndex, best.offer, best) : null
}

export function optimizeBasket({
  requirements = [],
  offers = [],
  budgetMinor = null,
  budgetMode = 'strict',
  transportEstimateMinor = TRIP_TRANSPORT_DEFAULT_MINOR,
  preferredBranchId = null,
  now = new Date()
} = {}) {
  const reqs = (Array.isArray(requirements) ? requirements : [])
    .filter(req => req && String(req.name || '').trim())
    .map(req => ({
      name: String(req.name).trim(),
      quantity: Number(req.quantity) > 0 ? Number(req.quantity) : 1,
      unit: normalizeUnit(req.unit),
      essential: req.essential !== false,
      brands: Array.isArray(req.brands) ? req.brands : [],
      notes: req.notes || ''
    }))
  const normalizedOffers = (Array.isArray(offers) ? offers : [])
    .map(offer => normalizeOffer(offer, now))
    .filter(Boolean)
  const normalizedBudget = budgetMinor === null || budgetMinor === undefined || budgetMinor === '' ? null : toSafeMinor(budgetMinor)
  const mode = budgetMode === 'flexible' ? 'flexible' : 'strict'
  const allIndexes = reqs.map((_, index) => index)
  if (!reqs.length) {
    return {
      requirements: reqs,
      strategies: {},
      recommendedStrategy: null,
      recommended: null,
      budgetMinor: normalizedBudget,
      budgetMode: mode,
      budgetStatus: 'no_requirements',
      confirmable: false,
      requiresApproval: false,
      missingCount: 0,
      isComplete: false,
      isFullyVerified: false,
      notes: ['Add at least one product or ingredient requirement.'],
      generatedAt: new Date(now || Date.now()).toISOString()
    }
  }

  const strategies = {}

  // A. Single-store baskets for every store with eligible offers.
  const storeBaskets = buildPickForStoreStoreMap(reqs, normalizedOffers, allIndexes)
    .map(({ storeKey, picks }) => {
      const strategy = finalizeStrategy({
        key: 'single_store',
        picks,
        requirements: reqs,
        budgetMinor: normalizedBudget,
        budgetMode: mode,
        transportEstimateMinor,
        notes: [`Single store: ${picks[0]?.store_label || 'store'}.`]
      })
      strategy.storeKey = storeKey
      strategy.storeLabel = picks[0]?.store_label || 'Store'
      return strategy
    })
    .sort((a, b) =>
      Number(b.complete) - Number(a.complete) ||
      (Number(a.withinBudget === false) - Number(b.withinBudget === false)) ||
      a.totalMinor - b.totalMinor ||
      b.items.length - a.items.length
    )
  const bestSingle = storeBaskets[0] || null
  if (bestSingle) strategies.single_store = bestSingle
  else {
    strategies.single_store = finalizeStrategy({
      key: 'single_store', picks: [], requirements: reqs, budgetMinor: normalizedBudget, budgetMode: mode, transportEstimateMinor,
      notes: ['No selectable price observations for these stores yet.'], applicable: false
    })
  }

  // B. Cheapest individual product across all selected stores.
  const individualPicks = []
  for (const index of allIndexes) {
    const best = cheapestLineFor(reqs[index], index, normalizedOffers)
    if (best) individualPicks.push(pickLine(reqs[index], index, best.offer, best))
  }
  strategies.cheapest_individual = finalizeStrategy({
    key: 'cheapest_individual',
    picks: individualPicks,
    requirements: reqs,
    budgetMinor: normalizedBudget,
    budgetMode: mode,
    transportEstimateMinor,
    notes: ['Each item uses its lowest comparable selectable price across the selected stores.']
  })

  // C. Multi-store trip: only applicable when more than one store is used and
  // total (with extra trip estimate) is not worse than the best single store.
  const multiStores = summarizeStores(individualPicks)
  if (multiStores.length > 1) {
    const multi = finalizeStrategy({
      key: 'multi_store',
      picks: individualPicks,
      requirements: reqs,
      budgetMinor: normalizedBudget,
      budgetMode: mode,
      transportEstimateMinor,
      notes: [`Split across ${multiStores.length} stores. Extra trip cost is included in the total.`]
    })
    const bestSingleTotal = strategies.single_store.applicable && strategies.single_store.complete ? strategies.single_store.totalMinor : null
    if (bestSingleTotal !== null && multi.complete) {
      multi.savingsVsSingleStoreMinor = bestSingleTotal - multi.totalMinor
      multi.worthwhile = multi.totalMinor < bestSingleTotal
      if (!multi.worthwhile) multi.notes.push('The extra trip cost is not lower than the best single-store basket, so multi-store is not recommended.')
      else multi.notes.push(`Saves ₱${((bestSingleTotal - multi.totalMinor) / 100).toFixed(2)} versus the best single-store basket after trip cost.`)
    } else {
      multi.worthwhile = multi.complete
    }
    strategies.multi_store = multi
  } else {
    strategies.multi_store = finalizeStrategy({
      key: 'multi_store', picks: individualPicks, requirements: reqs, budgetMinor: normalizedBudget, budgetMode: mode, transportEstimateMinor,
      notes: ['Only one store has usable offers, so a multi-store trip is not needed.'], applicable: false
    })
  }

  // D. Preferred store strategy: fill from preferred branch first, then other
  // stores for missing requirements.
  if (preferredBranchId !== null && preferredBranchId !== undefined && preferredBranchId !== '') {
    const preferredKey = String(preferredBranchId)
    const picks = []
    const notes = []
    let filledElsewhere = 0
    for (const index of allIndexes) {
      const preferredPick = pickOfferAtStoreForRequirement(reqs[index], index, normalizedOffers, preferredKey)
      if (preferredPick) {
        picks.push(preferredPick)
        continue
      }
      const fallback = cheapestLineFor(reqs[index], index, normalizedOffers)
      if (fallback && fallback.offer.store_key !== preferredKey) {
        picks.push(pickLine(reqs[index], index, fallback.offer, fallback))
        filledElsewhere += 1
      }
    }
    const preferredOffers = normalizedOffers.filter(offer => offer.store_key === preferredKey)
    if (!preferredOffers.length) {
      strategies.preferred_store = finalizeStrategy({
        key: 'preferred_store', picks: [], requirements: reqs, budgetMinor: normalizedBudget, budgetMode: mode, transportEstimateMinor,
        notes: ['Preferred store has no selectable price offers; choose another store or view the cheapest options.'], applicable: false
      })
    } else {
      if (filledElsewhere) notes.push(`${filledElsewhere} item(s) could not be priced at the preferred store and were filled from other selected stores.`)
      strategies.preferred_store = finalizeStrategy({
        key: 'preferred_store',
        picks,
        requirements: reqs,
        budgetMinor: normalizedBudget,
        budgetMode: mode,
        transportEstimateMinor,
        notes
      })
    }
  } else {
    strategies.preferred_store = finalizeStrategy({
      key: 'preferred_store', picks: [], requirements: reqs, budgetMinor: normalizedBudget, budgetMode: mode, transportEstimateMinor,
      notes: ['Select a preferred store to use this strategy.'], applicable: false
    })
  }

  // E. Budget-first strategy picks the lowest-total complete strategy that fits.
  const candidateKeys = ['single_store', 'cheapest_individual', 'multi_store', 'preferred_store']
  const applicableComplete = candidateKeys
    .map(key => strategies[key])
    .filter(strategy => strategy && strategy.applicable !== false && strategy.complete)

  // Prefer multi-store only when it beats the best single-store total, so we
  // never recommend a distant extra trip that costs more overall.
  const eligibleForRecommendation = applicableComplete.filter(strategy => {
    if (strategy.key === 'multi_store' && strategy.worthwhile === false) return false
    return true
  })

  const fitsBudget = strategy => normalizedBudget === null || strategy.totalMinor <= normalizedBudget
  const sortedComplete = [...eligibleForRecommendation].sort((a, b) =>
    a.totalMinor - b.totalMinor ||
    Number(b.isFullyVerified) - Number(a.isFullyVerified) ||
    a.storeCount - b.storeCount
  )
  const withinBudgetBest = sortedComplete.find(fitsBudget) || null

  let budgetFirstNotes = []
  let budgetFirstKey = ''
  if (normalizedBudget !== null) {
    const budgetCandidates = [...sortedComplete].sort((a, b) =>
      (fitsBudget(a) ? 0 : 1) - (fitsBudget(b) ? 0 : 1) ||
      (fitsBudget(a) ? a.totalMinor : a.overageMinor) - (fitsBudget(b) ? b.totalMinor : b.overageMinor) ||
      Number(b.isFullyVerified) - Number(a.isFullyVerified)
    )
    if (budgetCandidates.length) {
      budgetFirstKey = budgetCandidates[0].key
      budgetFirstNotes = [`Selected the lowest-cost ${STRATEGY_META[budgetCandidates[0].key]?.label || budgetCandidates[0].key} option that best fits the ${mode} budget.`]
    }
  } else {
    budgetFirstKey = sortedComplete[0]?.key || ''
    budgetFirstNotes = ['No budget entered, so the lowest-total complete basket is shown.']
  }
  if (budgetFirstKey && budgetFirstKey !== 'budget_constrained') {
    const source = strategies[budgetFirstKey]
    strategies.budget_constrained = {
      ...source,
      key: 'budget_constrained',
      label: STRATEGY_META.budget_constrained.label,
      description: STRATEGY_META.budget_constrained.desc,
      notes: [...source.notes, ...budgetFirstNotes]
    }
  } else {
    strategies.budget_constrained = finalizeStrategy({
      key: 'budget_constrained',
      picks: individualPicks,
      requirements: reqs,
      budgetMinor: normalizedBudget,
      budgetMode: mode,
      transportEstimateMinor,
      notes: ['No complete priced basket is available for the selected stores.'], applicable: false
    })
  }
  // Choose the recommended strategy. Strict mode never marks an over-budget
  // basket as confirmable; flexible mode requires explicit approval for overage.
  const recommendationCandidates = ['single_store', 'cheapest_individual', 'multi_store', 'preferred_store']
    .map(key => strategies[key])
    .filter(strategy => strategy && strategy.applicable !== false && strategy.complete)
  let recommendedStrategyKey = null
  if (recommendationCandidates.length) {
    const viable = recommendationCandidates.filter(strategy => {
      if (strategy.key === 'multi_store' && strategy.worthwhile === false) return false
      if (normalizedBudget !== null && mode === 'strict') return strategy.withinBudget === true
      return true
    })
    const rank = strategy => [
      strategy.totalMinor,
      Number(!strategy.isFullyVerified),
      strategy.storeCount,
      { single_store: 0, preferred_store: 1, multi_store: 2, cheapest_individual: 3 }[strategy.key] ?? 9
    ]
    const best = (list) => list.slice().sort((a, b) => {
      const left = rank(a)
      const right = rank(b)
      for (let i = 0; i < left.length; i += 1) {
        if (left[i] !== right[i]) return left[i] - right[i]
      }
      return 0
    })[0] || null
    const picked = best(viable)
    recommendedStrategyKey = picked ? picked.key : (withinBudgetBest ? withinBudgetBest.key : null)
  }
  // If no complete basket exists, still expose the best partial strategy so
  // missing prices are reported transparently (never confirmable).
  if (!recommendedStrategyKey) {
    const partial = ['single_store', 'cheapest_individual', 'preferred_store']
      .map(key => strategies[key])
      .filter(strategy => strategy && strategy.applicable !== false && strategy.items.length > 0)
      .sort((a, b) =>
        a.missingPriceCount - b.missingPriceCount ||
        a.totalMinor - b.totalMinor ||
        Number(b.isFullyVerified) - Number(a.isFullyVerified) ||
        a.storeCount - b.storeCount
      )[0] || null
    if (partial) recommendedStrategyKey = partial.key
  }

  let budgetStatus = 'incomplete'
  let recommended = null
  let confirmable = false
  let requiresApproval = false
  if (recommendedStrategyKey) {
    recommended = strategies[recommendedStrategyKey]
    if (mode === 'strict') {
      if (normalizedBudget === null) {
        budgetStatus = 'no_budget'
        confirmable = recommended.complete
      } else if (recommended.totalMinor <= normalizedBudget) {
        budgetStatus = 'within_budget'
        confirmable = recommended.complete
      } else {
        budgetStatus = 'over_budget'
        confirmable = false
      }
    } else {
      if (normalizedBudget === null) {
        budgetStatus = 'no_budget'
        confirmable = recommended.complete
      } else if (recommended.totalMinor <= normalizedBudget) {
        budgetStatus = 'within_budget'
        confirmable = recommended.complete
      } else {
        budgetStatus = 'over_budget_requires_approval'
        requiresApproval = true
        confirmable = recommended.complete
        recommended.requiresApproval = true
      }
    }
  } else {
    // Strict budget with only over-budget complete baskets: expose the
    // cheapest complete basket as a warning reference, never confirmable.
    const strictOver = sortedComplete[0] || null
    if (strictOver) {
      recommended = strictOver
      recommendedStrategyKey = strictOver.key
      recommended.requiresApproval = false
      budgetStatus = 'over_budget'
      confirmable = false
    } else {
      budgetStatus = 'incomplete'
      confirmable = false
    }
  }
  if (recommended && !recommended.complete) {
    confirmable = false
    requiresApproval = false
    recommended.requiresApproval = false
    budgetStatus = 'incomplete'
  }
  if (recommended) {
    recommended.withinBudget = normalizedBudget === null ? null : recommended.totalMinor <= normalizedBudget
    recommended.overageMinor = normalizedBudget === null ? 0 : Math.max(0, recommended.totalMinor - normalizedBudget)
    recommended.budgetStatus = budgetStatus
    recommended.confirmable = confirmable
    recommended.requiresApproval = requiresApproval
  }

  const baselineSingle = strategies.single_store.applicable && strategies.single_store.complete ? strategies.single_store : null
  if (recommended && baselineSingle) {
    recommended.savingsVsSingleStoreMinor = baselineSingle.totalMinor - recommended.totalMinor
  }

  const notes = []
  if (budgetStatus === 'over_budget') {
    notes.push('Strict budget: no complete priced basket fits the budget. The closest basket is shown for reference only and cannot be confirmed.')
  }
  if (budgetStatus === 'over_budget_requires_approval') {
    notes.push('Flexible budget: this basket is above the entered budget and needs your explicit approval before it can be used.')
  }
  if (budgetStatus === 'incomplete') {
    notes.push('Some requirements have no comparable available price. This basket is incomplete; missing prices are not estimated.')
  }
  if (normalizedBudget === null) notes.push('No budget entered; totals are calculated from available prices only.')
  const anyPrice = normalizedOffers.some(offerSelectable)
  if (!anyPrice) {
    notes.push('No selectable price observations are stored for these products at the selected stores yet. Add community/manual prices or configure an authorized price source.')
  }

  return {
    requirements: reqs,
    strategies,
    recommendedStrategy: recommendedStrategyKey,
    recommended,
    budgetMinor: normalizedBudget,
    budgetMode: mode,
    budgetStatus,
    confirmable,
    requiresApproval,
    missingCount: recommended ? recommended.missingPriceCount : reqs.length,
    isComplete: Boolean(recommendedComplete(recommended)),
    isFullyVerified: Boolean(recommended && recommended.isFullyVerified),
    transportEstimateMinor: Math.max(0, Number(transportEstimateMinor) || 0),
    notes,
    generatedAt: new Date(now || Date.now()).toISOString()
  }
}

function recommendedComplete(recommended) {
  return Boolean(recommended && recommended.complete)
}
