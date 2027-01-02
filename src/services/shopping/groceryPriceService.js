// Grocery price aggregation service. Retrieves actual observations from
// available authorized/public sources, stores immutable price history and
// reports provider unavailability transparently. Never fabricates prices or
// turns location-level observations into branch-specific prices.
import * as shoppingRepo from 'src/database/repositories/shoppingRepository'
import { parseMoney, fromMajor } from 'src/utils/money'
import { isValidISO, todayISO } from 'src/utils/dates'
import { normalizeIdentifier } from 'src/utils/shopping/productMatching'
import { unitPriceMinor } from 'src/utils/shopping/units'
import {
  canonicalVerificationState,
  evaluatePriceStatus,
  isSelectablePriceStatus,
  isVerifiedPriceStatus,
  priceStatusLabel,
  priceStatusMeta
} from 'src/utils/shopping/priceFreshness'
import { PRICE_SOURCE_INFO } from 'src/utils/shopping/constants'
import { haversineKm } from 'src/utils/shopping/storeClassification'
import {
  ALL_PRICE_PROVIDERS,
  OpenPricesProvider,
  RETAILER_PRICE_PROVIDERS,
  CommunityPriceProvider,
  GovernmentReferencePriceProvider,
  collectExternalPriceResults,
  normalizeOpenPricesObservation
} from './priceProviders'
import { ingestCatalogProduct, searchCatalog, getProductDetail } from './productService'
import { evaluatePriceAlertsForVariant } from './trackingService'

function nowISO() {
  return new Date().toISOString()
}

export async function listSupportedRetailers() {
  return shoppingRepo.listGroceryRetailers({ activeOnly: true })
}

export function listProviderStatuses() {
  return ALL_PRICE_PROVIDERS.map(provider => {
    const meta = PRICE_SOURCE_INFO[provider.key] || {}
    return {
      key: provider.key,
      label: provider.label,
      type: provider.type,
      configured: Boolean(provider.configured),
      supportsBranchPricing: Boolean(provider.supportsBranchPricing),
      available: provider.key === 'community' ? true : provider.configured,
      message: provider.configured
        ? provider.key === 'open_prices'
          ? 'Crowdsourced PHP prices. Not branch-specific.'
          : 'Manual and verified community prices on this device.'
        : provider.key === 'government_reference'
          ? 'Reference data only — never branch selling prices.'
          : 'No authorized live price feed. Prices show unavailable unless observed.'
    }
  })
}

function sourceLabel(sourceKey) {
  return PRICE_SOURCE_INFO[sourceKey]?.label || sourceKey || 'Unknown source'
}

export function enrichObservation(observation, { now = new Date(), center = null } = {}) {
  if (!observation) return null
  const status = evaluatePriceStatus(observation, now)
  const meta = priceStatusMeta(status)
  const unitInfo = unitPriceMinor(observation.price_minor, observation.package_quantity || observation.quantity || 1, observation.unit || 'pc')
  const latitude = observation.branch_latitude
  const longitude = observation.branch_longitude
  const distanceKm = center && Number.isFinite(Number(latitude)) && Number.isFinite(Number(longitude))
    ? haversineKm(center, { latitude, longitude })
    : null
  return {
    ...observation,
    price_minor: Number(observation.price_minor) || 0,
    unit_price_minor: observation.price_per_unit_minor ?? unitInfo?.unitPriceMinor ?? null,
    normalized_unit: unitInfo?.normalizedUnit || 'pc',
    package_quantity: Number(observation.package_quantity || observation.quantity || 1),
    effective_status: status,
    effective_status_label: priceStatusLabel(status),
    effective_status_tone: meta.tone,
    canonical_verification_state: observation.verification_state || canonicalVerificationState(status),
    is_verified: isVerifiedPriceStatus(status),
    is_selectable: isSelectablePriceStatus(status) && status !== 'reference_estimate',
    is_branch_specific: Boolean(Number(observation.is_branch_specific) && observation.branch_id),
    source_label: sourceLabel(observation.source_key),
    branch_label: observation.branch_name || observation.branch_label || '',
    distance_km: distanceKm,
    distance_km_source: distanceKm === null ? '' : 'straight-line'
  }
}

async function saveExternalObservation(observation) {
  const { variant, created } = await ingestCatalogProduct({
    product_name: observation.product_name,
    brand: observation.brand,
    category_slug: observation.category_slug,
    variant_label: observation.variant_label,
    package_quantity: observation.package_quantity,
    unit: observation.unit,
    barcode: observation.barcode,
    image_url: observation.image_url,
    source: observation.source_key,
    specifications: observation.specifications || {}
  })
  const duplicate = await shoppingRepo.findObservationBySourceRecord(observation.source_key, observation.source_record_id, variant.id, null)
  if (duplicate) return { observation: duplicate, variant, created, duplicate: true }
  const unitInfo = unitPriceMinor(observation.price_minor, observation.package_quantity, observation.unit)
  const saved = await shoppingRepo.createPriceObservation({
    product_id: variant.product_id,
    variant_id: variant.id,
    store_id: null,
    branch_id: null,
    establishment_category_key: 'other_grocery',
    price_minor: observation.price_minor,
    currency: observation.currency || 'PHP',
    price_per_unit_minor: unitInfo?.unitPriceMinor ?? null,
    unit: observation.unit || 'pc',
    quantity: observation.package_quantity || 1,
    observation_timestamp: observation.observation_timestamp,
    published_at: observation.published_at || null,
    retrieved_at: nowISO(),
    verified_at: null,
    verification_status: observation.verification_status || 'unverified',
    availability_status: observation.availability_status || 'unknown',
    source_key: observation.source_key,
    source_record_id: observation.source_record_id,
    source_url: observation.source_url || '',
    is_branch_specific: false,
    notes: observation.notes || '',
    submitted_by: ''
  })
  await evaluatePriceAlertsForVariant(variant.id, saved).catch(() => {})
  return { observation: saved, variant, created, duplicate: false }
}

// Refreshes available price sources for a product query and stores new
// observations. Provider failures are isolated and reported per provider.
export async function refreshPrices({
  query = '',
  categorySlug = '',
  currency = 'PHP',
  location = null,
  size = 100,
  fetchProviders = true
} = {}) {
  const text = String(query || '').trim()
  const providerResults = []
  let stored = 0
  let duplicates = 0
  let newProducts = 0
  if (fetchProviders && text) {
    const results = await collectExternalPriceResults({ query: text, currency, location })
    providerResults.push(...results)
    const openResult = results.find(item => item.key === 'open_prices')
    for (const observation of openResult?.observations || []) {
      try {
        const saved = await saveExternalObservation(observation)
        if (saved.duplicate) duplicates += 1
        else {
          stored += 1
          if (saved.created) newProducts += 1
        }
      } catch {
        // Skip a malformed item without failing the whole aggregation.
      }
    }
  } else {
    for (const provider of [...RETAILER_PRICE_PROVIDERS, CommunityPriceProvider, GovernmentReferencePriceProvider]) {
      const status = listProviderStatuses().find(item => item.key === provider.key)
      providerResults.push({
        key: provider.key,
        label: provider.label,
        available: Boolean(status?.available && provider.key === 'community'),
        observations: [],
        message: provider.key === 'community'
          ? 'Manual/community prices from this device.'
          : status?.message || 'No authorized live price feed.'
      })
    }
    if (!text) providerResults.push({
      key: 'open_prices',
      label: OpenPricesProvider.label,
      available: false,
      observations: [],
      message: 'Enter a product search term and press Refresh prices to query Open Prices.'
    })
  }
  const variants = text || categorySlug
    ? await searchCatalog({ query: text, categorySlug, limit: 60 })
    : []
  return {
    query: text,
    categorySlug,
    variants,
    providerResults,
    storedObservations: stored,
    duplicateObservations: duplicates,
    newProducts,
    refreshedAt: nowISO(),
    offline: typeof navigator !== 'undefined' && navigator.onLine === false
  }
}

function pickLatestByBranch(observations = []) {
  const map = new Map()
  for (const observation of observations) {
    const key = String(observation.branch_id)
    if (!map.has(key)) map.set(key, observation)
  }
  return map
}

// Builds comparison rows for catalog variants against selected branches plus
// separate unbranched crowdsourced/reference observations. Missing prices are
// explicitly absent (never invented).
export async function getCatalogPriceData({
  query = '',
  categorySlug = '',
  selectedBranchIds = [],
  center = null,
  now = new Date(),
  variantLimit = 60
} = {}) {
  const variants = await searchCatalog({ query, categorySlug, limit: variantLimit })
  const variantIds = variants.map(item => item.id)
  const observations = variantIds.length
    ? await shoppingRepo.listObservations({ variantIds, limit: 800 })
    : []
  const enriched = observations.map(observation => enrichObservation(observation, { now, center }))
  const branchIds = [...new Set((selectedBranchIds || []).map(Number).filter(Number.isFinite))]
  const branchSet = new Set(branchIds)
  const branches = []
  for (const id of branchIds) {
    const branch = await shoppingRepo.getBranch(id)
    if (branch) branches.push({ ...branch, distance_km: center ? haversineKm(center, branch) : null })
  }
  const byVariant = new Map()
  for (const observation of enriched) {
    if (!byVariant.has(observation.variant_id)) byVariant.set(observation.variant_id, [])
    byVariant.get(observation.variant_id).push(observation)
  }
  const rows = variants.map(variant => {
    const all = byVariant.get(variant.id) || []
    const branchObservations = all.filter(observation => observation.branch_id !== null && branchSet.has(Number(observation.branch_id)))
    const latestByBranch = pickLatestByBranch(branchObservations)
    const branchPrices = {}
    for (const branch of branches) {
      const observation = latestByBranch.get(String(branch.id)) || null
      branchPrices[String(branch.id)] = observation
    }
    const selectable = branchObservations
      .filter(observation => observation.is_selectable && observation.availability_status !== 'out_of_stock')
    const cheapest = selectable.slice().sort((a, b) =>
      a.price_minor - b.price_minor ||
      Number(b.is_verified) - Number(a.is_verified) ||
      String(b.observation_timestamp).localeCompare(String(a.observation_timestamp))
    )[0] || null
    const unbranched = all.filter(observation => observation.branch_id === null).slice(0, 4)
    const missingBranches = branches.filter(branch => !branchPrices[String(branch.id)]).map(branch => branch.id)
    return {
      variant,
      branch_prices: branchPrices,
      unbranched_observations: unbranched,
      cheapest_branch_id: cheapest ? cheapest.branch_id : null,
      cheapest_price_minor: cheapest ? cheapest.price_minor : null,
      missing_branch_ids: missingBranches,
      has_any_price: Boolean(all.length)
    }
  })
  return {
    query: String(query || ''),
    categorySlug: String(categorySlug || ''),
    rows,
    branches,
    providerStatuses: listProviderStatuses(),
    generatedAt: nowISO()
  }
}

export function parsePriceInputToMinor(value, currency = 'PHP') {
  // `value` is a major-unit price as typed by a user (for example "250.50").
  // Integer minor units are passed through dedicated `*_minor` parameters.
  const text = String(value ?? '').trim().replace(/[₱]/g, '').trim()
  if (!text) throw new Error('Enter a price.')
  const minor = parseMoney(text, currency)
  if (!Number.isFinite(minor) || minor < 0) throw new Error('Enter a valid price (for example 250 or 250.50).')
  return minor
}

// Adds a user-observed price at a specific branch. It is stored as an
// unverified branch-specific observation; it never triggers price alerts until
// it is verified through moderation/community verification.
export async function addManualPrice({
  variant_id,
  branch_id,
  price = null,
  price_minor = null,
  currency = 'PHP',
  observation_date = todayISO(),
  availability_status = 'unknown',
  notes = ''
} = {}) {
  const variant = await shoppingRepo.getVariant(variant_id)
  if (!variant) throw new Error('Choose a product variant from the catalog first.')
  const branch = await shoppingRepo.getBranch(branch_id)
  if (!branch) throw new Error('Choose a store branch for this price observation.')
  let priceMinor
  if (price_minor !== null && price_minor !== undefined && price_minor !== '') {
    if (!Number.isFinite(Number(price_minor)) || Number(price_minor) < 0) throw new Error('Enter a valid price.')
    priceMinor = Math.round(Number(price_minor))
  } else {
    priceMinor = parsePriceInputToMinor(price, currency)
  }
  const date = isValidISO(observation_date) ? observation_date : todayISO()
  const unitInfo = unitPriceMinor(priceMinor, variant.package_quantity, variant.unit)
  const saved = await shoppingRepo.createPriceObservation({
    product_id: variant.product_id,
    variant_id: variant.id,
    store_id: branch.store_id || null,
    branch_id: branch.id,
    establishment_category_key: branch.category_key,
    price_minor: priceMinor,
    currency,
    price_per_unit_minor: unitInfo?.unitPriceMinor ?? null,
    unit: variant.unit,
    quantity: variant.package_quantity,
    observation_timestamp: `${date}T12:00:00`,
    published_at: null,
    retrieved_at: nowISO(),
    verified_at: null,
    verification_status: 'unverified',
    verification_state: canonicalVerificationState('unverified'),
    availability_status: ['in_stock', 'out_of_stock', 'unknown'].includes(availability_status) ? availability_status : 'unknown',
    source_key: 'manual',
    source_record_id: `manual:${variant.id}:${branch.id}:${Date.now()}`,
    source_url: '',
    retailer_id: branch.retailer_id || null,
    is_branch_specific: true,
    pricing_scope: 'branch',
    price_location: [branch.name, branch.branch_name].filter(Boolean).join(' · ').slice(0, 240),
    retention_policy: 'durable',
    notes: String(notes || 'User-observed price (unverified).').slice(0, 1000),
    submitted_by: 'device-user'
  })
  await shoppingRepo.updateBranchPriceSync(branch.id, 'community_only', nowISO()).catch(() => {})
  return enrichObservation(saved)
}

export async function submitCommunityPrice(form = {}) {
  let productName = String(form.product_name || '').trim()
  let brand = String(form.brand || '').trim()
  let variantLabel = String(form.variant_label || '').trim()
  let barcode = String(form.barcode || '').trim()
  let categorySlug = String(form.category_slug || 'food_groceries').trim()
  let packageQuantity = Number(form.package_quantity) > 0 ? Number(form.package_quantity) : null
  let unit = form.unit || ''
  if (form.variant_id) {
    const variant = await shoppingRepo.getVariant(form.variant_id)
    if (!variant) throw new Error('Product variant not found.')
    productName = productName || variant.product_name || variant.name
    brand = brand || variant.brand
    variantLabel = variantLabel || variant.variant_label || ''
    barcode = barcode || variant.barcode || ''
    categorySlug = categorySlug || variant.category_slug
    packageQuantity = packageQuantity || variant.package_quantity
    unit = unit || variant.unit
  }
  if (!productName) throw new Error('Product name is required.')
  const priceMinor = parsePriceInputToMinor(form.price, form.currency || 'PHP')
  if (priceMinor <= 0) throw new Error('A community price must be greater than zero.')
  let promotionalMinor = null
  if (form.promotional_price !== undefined && form.promotional_price !== null && String(form.promotional_price).trim() !== '') {
    promotionalMinor = parsePriceInputToMinor(form.promotional_price, form.currency || 'PHP')
    if (promotionalMinor <= 0) throw new Error('A promotional price must be greater than zero.')
  }
  const date = isValidISO(form.observation_date) ? form.observation_date : todayISO()
  let branchId = form.branch_id ? Number(form.branch_id) : null
  let storeId = form.store_id ? Number(form.store_id) : null
  let categoryKey = ['puregold', 'robinsons_supermarket', 'sm_supermarket', 'other_grocery'].includes(form.establishment_category_key)
    ? form.establishment_category_key : 'other_grocery'
  if (branchId) {
    const branch = await shoppingRepo.getBranch(branchId)
    if (!branch) throw new Error('Selected store branch was not found.')
    storeId = storeId || branch.store_id || null
    categoryKey = branch.category_key
  }
  return shoppingRepo.createCommunitySubmission({
    product_name: productName,
    brand,
    variant_label: variantLabel,
    category_slug: categorySlug,
    barcode,
    store_id: storeId,
    branch_id: branchId,
    establishment_category_key: categoryKey,
    price_minor: priceMinor,
    promotional_price_minor: promotionalMinor,
    currency: form.currency || 'PHP',
    quantity: packageQuantity || 1,
    unit: unit || 'pc',
    observation_date: date,
    receipt_image_ref: form.receipt_image_ref || '',
    shelf_image_ref: form.shelf_image_ref || '',
    notes: form.notes || ''
  })
}

export async function listCommunitySubmissions({ status = '', limit = 100 } = {}) {
  return shoppingRepo.listCommunitySubmissions({ status, limit })
}

// Moderates a community submission. Only a verified submission creates a
// community_verified observation and can trigger price alerts. Rejections are
// preserved with a note.
export async function reviewCommunitySubmission(id, { decision = 'verified', note = '', reviewedBy = 'local-admin' } = {}) {
  const submission = await shoppingRepo.getCommunitySubmission(id)
  if (!submission) throw new Error('Community price submission not found.')
  if (submission.status !== 'pending') throw new Error('This submission has already been reviewed.')
  const reviewedAt = nowISO()
  if (decision === 'needs_evidence') {
    const pending = await shoppingRepo.updateCommunitySubmission(id, {
      verification_note: String(note || 'Additional receipt or shelf-label evidence requested.').slice(0, 500),
      evidence_request_note: String(note || 'Additional receipt or shelf-label evidence requested.').slice(0, 500),
      reviewed_at: reviewedAt
    })
    return { submission: pending, observation: null, triggered: [] }
  }
  if (decision !== 'verified') {
    const rejected = await shoppingRepo.updateCommunitySubmission(id, {
      status: 'rejected', verification_note: String(note || '').slice(0, 500), reviewed_at: reviewedAt
    })
    return { submission: rejected, observation: null, triggered: [] }
  }
  const parsed = { package_quantity: Number(submission.quantity) || 1, unit: submission.unit || 'pc' }
  const { variant } = await ingestCatalogProduct({
    product_name: submission.product_name,
    brand: submission.brand,
    category_slug: submission.category_slug,
    variant_label: submission.variant_label,
    package_quantity: parsed.package_quantity,
    unit: parsed.unit,
    barcode: submission.barcode,
    source: 'community'
  })
  const branch = submission.branch_id ? await shoppingRepo.getBranch(submission.branch_id) : null
  const unitInfo = unitPriceMinor(submission.price_minor, parsed.package_quantity, parsed.unit)
  const observation = await shoppingRepo.createPriceObservation({
    product_id: variant.product_id,
    variant_id: variant.id,
    store_id: branch?.store_id || submission.store_id || null,
    branch_id: branch?.id || null,
    retailer_id: branch?.retailer_id || null,
    establishment_category_key: branch?.category_key || submission.establishment_category_key || 'other_grocery',
    price_minor: submission.price_minor,
    regular_price_minor: null,
    promotional_price_minor: submission.promotional_price_minor ?? null,
    currency: submission.currency || 'PHP',
    price_per_unit_minor: unitInfo?.unitPriceMinor ?? null,
    unit: parsed.unit,
    quantity: parsed.package_quantity,
    observation_timestamp: `${submission.observation_date}T12:00:00Z`,
    published_at: null,
    retrieved_at: reviewedAt,
    verified_at: reviewedAt,
    verification_status: 'community_verified',
    verification_state: canonicalVerificationState('community_verified'),
    availability_status: 'unknown',
    source_key: 'community',
    source_record_id: `community:${submission.id}`,
    source_url: '',
    is_branch_specific: Boolean(branch),
    pricing_scope: branch ? 'branch' : 'unknown',
    price_location: branch ? [branch.name, branch.branch_name].filter(Boolean).join(' · ').slice(0, 240) : '',
    retention_policy: 'durable',
    notes: `${submission.notes ? `${submission.notes} · ` : ''}${note ? `Verification note: ${note}` : 'Community observation verified.'}`.slice(0, 1000),
    submitted_by: String(reviewedBy || 'local-admin').slice(0, 120)
  })
  await shoppingRepo.updateCommunitySubmission(id, {
    status: 'verified', verification_note: String(note || '').slice(0, 500), reviewed_at: reviewedAt,
    resulting_observation_id: observation.id, verified_by: String(reviewedBy || 'local-admin').slice(0, 120), verified_at: reviewedAt
  })
  if (branch) await shoppingRepo.updateBranchPriceSync(branch.id, 'community_only', reviewedAt).catch(() => {})
  const triggered = await evaluatePriceAlertsForVariant(variant.id, observation).catch(() => [])
  return {
    submission: await shoppingRepo.getCommunitySubmission(id),
    observation: enrichObservation(observation),
    triggered
  }
}

export async function getPriceHistory(variantId, { branchId = null } = {}) {
  const variant = await shoppingRepo.getVariant(variantId)
  if (!variant) throw new Error('Product variant not found.')
  const history = (await shoppingRepo.listObservationHistory(variantId, { branchId, limit: 120 }))
    .map(observation => enrichObservation(observation))
  const prices = history.filter(item => item.is_selectable).map(item => item.price_minor)
  return {
    variant,
    branch_id: branchId ? Number(branchId) : null,
    history,
    summary: {
      count: history.length,
      lowest_price_minor: prices.length ? Math.min(...prices) : null,
      highest_price_minor: prices.length ? Math.max(...prices) : null,
      latest: history.length ? history[history.length - 1] : null
    }
  }
}

// Builds branch-specific offers for optimizer requirements. Unbranched
// crowdsourced/reference observations are intentionally NOT converted into
// branch offers; they are shown separately in comparison views.
export async function getOffersForRequirements(requirements = [], { branchIds = [], center = null, now = new Date(), perRequirementVariants = 10 } = {}) {
  const branches = []
  for (const id of [...new Set((branchIds || []).map(Number).filter(Number.isFinite))]) {
    const branch = await shoppingRepo.getBranch(id)
    if (branch) branches.push({ ...branch, distance_km: center ? haversineKm(center, branch) : null })
  }
  const branchMap = new Map(branches.map(branch => [String(branch.id), branch]))
  const offers = []
  const matches = []
  for (let reqIndex = 0; reqIndex < (requirements || []).length; reqIndex += 1) {
    const req = requirements[reqIndex]
    const variants = await searchCatalog({ query: req.name, limit: perRequirementVariants })
    const variantSummary = []
    for (const variant of variants) {
      variantSummary.push({ variant_id: variant.id, product_name: variant.product_name || variant.name, brand: variant.brand, package_quantity: variant.package_quantity, unit: variant.unit })
      const observations = await shoppingRepo.listObservations({ variantId: variant.id, limit: 80 })
      const latestPerBranch = new Map()
      for (const observation of observations) {
        if (observation.branch_id === null || observation.branch_id === undefined) continue
        const key = String(observation.branch_id)
        if (!branchMap.has(key)) continue
        if (!latestPerBranch.has(key)) latestPerBranch.set(key, observation)
      }
      for (const [branchKey, observation] of latestPerBranch.entries()) {
        const branch = branchMap.get(branchKey)
        const enriched = enrichObservation(observation, { now, center })
        offers.push({
          requirement_index: reqIndex,
          variant_id: variant.id,
          product_id: variant.product_id,
          product_name: variant.product_name || variant.name,
          brand: variant.brand || '',
          variant_label: variant.variant_label || '',
          package_quantity: variant.package_quantity,
          unit: variant.unit,
          price_minor: enriched.price_minor,
          unit_price_minor: enriched.unit_price_minor,
          price_status: enriched.effective_status,
          source_key: enriched.source_key,
          branch_id: branch.id,
          store_id: branch.store_id || null,
          store_name: branch.store_name || branch.name,
          branch_name: branch.branch_name ? `${branch.name} · ${branch.branch_name}` : branch.name,
          branch_label: branch.name,
          category_key: branch.category_key,
          distance_km: branch.distance_km,
          availability_status: enriched.availability_status,
          observation_id: enriched.id,
          observation_timestamp: enriched.observation_timestamp,
          retrieved_at: enriched.retrieved_at
        })
      }
    }
    matches.push({ requirement_index: reqIndex, requirement_name: req.name, variants: variantSummary })
  }
  return { offers, matches, branches }
}

export { getProductDetail, fromMajor, normalizeIdentifier, normalizeOpenPricesObservation }
