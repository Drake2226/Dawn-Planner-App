// Normalization for short-lived AZ Labs grocery results. Offers are normalized
// only when the provider returned an actual price; missing prices stay missing.
// AZ Labs results are not written into durable price history.
import { canonicalVerificationState } from './priceFreshness.js'
import { classifyRetailerSlug, retailerLabel } from './retailers.js'
import { unitPriceMinor, parsePackSize } from './units.js'

const STORE_SLUGS = {
  ph_smmarkets: 'sm_supermarket',
  ph_waltermart: 'waltermart',
  ph_landers: 'landers'
}

export function mapAzLabsStoreSlug(storeKey, storeName = '') {
  const key = String(storeKey || '').trim().toLowerCase()
  if (STORE_SLUGS[key]) return STORE_SLUGS[key]
  return classifyRetailerSlug(storeName || key)
}

function optionalMinor(value) {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) && number >= 0 ? Math.round(number * 100) : null
}

function sourceTimestamp(offer) {
  const observed = offer?.observedAt || offer?.priceObservedAtUtc || offer?.fetchedAt || null
  if (!observed) return null
  const date = new Date(observed)
  return Number.isFinite(date.getTime()) ? date.toISOString() : null
}

export function normalizeAzLabsOffer(offer = {}, { fetchedAt = new Date().toISOString(), ttlSeconds = 300 } = {}) {
  if (!offer || typeof offer !== 'object') return null
  const price = Number(offer.price)
  if (!Number.isFinite(price) || price <= 0 || price > 100000000) return null
  const storeKey = String(offer.store || '').trim()
  if (!storeKey) return null
  const retailerSlug = mapAzLabsStoreSlug(storeKey, offer.storeName || '')
  const size = String(offer.size || '').trim()
  const parsed = parsePackSize(size)
  const priceMinor = Math.round(price * 100)
  const unitInfo = unitPriceMinor(priceMinor, parsed.quantity, parsed.unit)
  const fetched = new Date(fetchedAt)
  const cacheExpiry = Number.isFinite(fetched.getTime()) ? new Date(fetched.getTime() + Math.max(0, ttlSeconds) * 1000).toISOString() : null
  const sourceKind = String(offer.sourceKind || 'unknown')
  const pricingScope = String(offer.pricingScope || 'national')
  return {
    provider: 'azlabs',
    source_key: 'azlabs',
    source_record_id: `azlabs:${storeKey}:${offer.productId || offer.name || ''}`.slice(0, 160),
    retailer_slug: retailerSlug,
    retailer_label: retailerLabel(retailerSlug),
    provider_store_key: storeKey,
    provider_store_name: String(offer.storeName || '').slice(0, 160),
    external_product_id: String(offer.productId || '').slice(0, 160),
    product_name: String(offer.name || '').slice(0, 240),
    size,
    package_quantity: parsed.quantity,
    unit: parsed.unit,
    price_minor: priceMinor,
    regular_price_minor: optionalMinor(offer.regularPrice ?? offer.oldPrice),
    promotional_price_minor: optionalMinor(offer.promotionalPrice),
    member_price_minor: optionalMinor(offer.memberPrice),
    unit_price_minor: unitInfo?.unitPriceMinor ?? null,
    normalized_unit: unitInfo?.normalizedUnit || parsed.unit,
    currency: 'PHP',
    availability_status: ['in_stock', 'out_of_stock'].includes(offer.stockState) ? offer.stockState : 'unknown',
    pricing_scope: pricingScope,
    price_location: String(offer.priceLocation || '').slice(0, 240),
    price_channel: String(offer.priceChannel || '').slice(0, 40),
    is_branch_specific: pricingScope === 'branch' && offer.priceBranchVerified === true,
    branch_external_id: String(offer.branchId || '').slice(0, 120),
    source_kind: sourceKind,
    observed_at: sourceTimestamp(offer),
    fetched_at: String(offer.fetchedAt || fetchedAt).slice(0, 40),
    cache_status: String(offer.cacheStatus || '').slice(0, 30),
    source_url: String(offer.retailerUrl || offer.url || '').slice(0, 700),
    retailer_url: String(offer.retailerUrl || offer.url || '').slice(0, 700),
    image_url: String(offer.imageUrl || '').slice(0, 600),
    source_attribution: String(offer.sourceAttribution || '').slice(0, 500),
    promotions: Array.isArray(offer.promotions) ? offer.promotions.slice(0, 8).map(item => String(item).slice(0, 160)) : [],
    barcodes: Array.isArray(offer.barcodes) ? offer.barcodes.slice(0, 8).map(item => String(item).slice(0, 40)) : [],
    verification_status: 'live',
    verification_state: canonicalVerificationState('live'),
    retention_policy: 'short_lived_cache',
    cache_expires_at: cacheExpiry,
    notes: 'Live AZ Labs provider result. Short-lived shopper-session cache only; not added to durable local price history.'
  }
}

export function normalizeAzLabsComparison(payload = {}, meta = {}) {
  const fetchedAt = meta.fetched_at || new Date().toISOString()
  const ttlSeconds = Number(meta.ttl_seconds) || 300
  const matches = Array.isArray(payload?.matches) ? payload.matches : []
  const normalized = matches.slice(0, 30).map(match => {
    const offers = (Array.isArray(match?.offers) ? match.offers : [])
      .map(offer => normalizeAzLabsOffer(offer, { fetchedAt, ttlSeconds }))
      .filter(Boolean)
    return {
      name: String(match?.name || '').slice(0, 240),
      size: String(match?.size || '').slice(0, 80),
      matched_by: String(match?.matchedBy || '').slice(0, 30),
      cheapest_stores: Array.isArray(match?.cheapestStores) ? match.cheapestStores.slice(0, 30).map(String) : [],
      lowest_price_stores: Array.isArray(match?.lowestPriceStores) ? match.lowestPriceStores.slice(0, 30).map(String) : [],
      offers
    }
  }).filter(match => match.offers.length)
  const allOffers = normalized.flatMap(match => match.offers)
  const cheapest = allOffers.slice().sort((a, b) => a.price_minor - b.price_minor)[0] || null
  return {
    matches: normalized,
    offerCount: allOffers.length,
    cheapest: cheapest ? {
      price_minor: cheapest.price_minor,
      retailer_label: cheapest.retailer_label,
      product_name: cheapest.product_name,
      source_record_id: cheapest.source_record_id
    } : null,
    fetchedAt
  }
}

export function azLabsMetaSummary(meta = {}) {
  return {
    cached: Boolean(meta.cached),
    cachedAt: meta.cached_at || '',
    fetchedAt: meta.fetched_at || '',
    ttlSeconds: Number(meta.ttl_seconds) || 0,
    quota: meta.quota || null
  }
}
