// Provider adapters for grocery price retrieval. Retailer adapters are built
// behind a common interface and clearly report when no authorized live price
// source is configured. No scraping, no fabricated prices, no client-side
// retailer credentials.
//
// To integrate an authorized retailer or partner feed later, configure it on a
// server-side provider proxy and point the corresponding adapter's fetch
// function there. Public/crowdsourced sources can be used directly.
import { buildOpenPricesUrl, openPricesMatchesLocation } from 'src/utils/connectors'
import { fromMajor } from 'src/utils/money'
import { normalizeUnit } from 'src/utils/shopping/units'
import { normalizeIdentifier } from 'src/utils/shopping/productMatching'

const NETWORK_TIMEOUT_MS = 15000

async function fetchJson(url, { timeoutMs = NETWORK_TIMEOUT_MS } = {}) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('You are offline. Connect to the internet to refresh prices; cached observations remain available.')
  }
  if (typeof fetch !== 'function') throw new Error('Network requests are not available on this platform.')
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null
  try {
    const response = await fetch(url, { method: 'GET', headers: { Accept: 'application/json' }, signal: controller?.signal })
    if (!response.ok) throw new Error(`Price source request failed (${response.status}).`)
    return await response.json()
  } catch (error) {
    if (error?.name === 'AbortError') throw new Error('Price source request timed out.')
    if (/offline|failed to fetch|networkerror|load failed/i.test(String(error?.message || ''))) {
      throw new Error('Price source is unavailable right now. Cached prices keep their original timestamps.')
    }
    throw error instanceof Error ? error : new Error('Price source request failed.')
  } finally {
    if (timer) clearTimeout(timer)
  }
}

function unavailableProvider(key, label, message) {
  return {
    key,
    label,
    type: 'retailer',
    supportsBranchPricing: true,
    configured: false,
    available: false,
    async searchPrices() {
      return { key, label, available: false, observations: [], message }
    }
  }
}

const NO_RETAILER_SOURCE = 'No authorized live pricing feed is configured for this retailer. Branch locations remain discoverable; live branch prices are unavailable until an authorized partner/catalog feed is connected. Verified community or historical observations may be shown separately.'

export const PuregoldPriceProvider = unavailableProvider('puregold', 'Puregold', NO_RETAILER_SOURCE)
export const RobinsonsPriceProvider = unavailableProvider('robinsons_supermarket', 'Robinsons Supermarket', NO_RETAILER_SOURCE)
export const SMPriceProvider = unavailableProvider('sm_supermarket', 'SM Supermarket', NO_RETAILER_SOURCE)
export const IndependentGroceryPriceProvider = {
  ...unavailableProvider('independent_grocery', 'Independent grocery / partner feed', 'No authorized independent grocery price feed is configured. Neighborhood stores can use verified community or manual observations.'),
  type: 'partner'
}

function parseOpenPricesQuantity(product = {}, pricePer = '') {
  const raw = String(product.quantity || '').trim().toLowerCase()
  const match = raw.match(/(\d+(?:[.,]\d+)?)\s*(kg|kilos?|kilograms?|g|grams?|l|liters?|litres?|ml|pcs?|pieces?|cl|centiliters?)/i)
  if (match) {
    const quantity = Number(match[1].replace(',', '.'))
    if (Number.isFinite(quantity) && quantity > 0) return { package_quantity: quantity, unit: normalizeUnit(match[2]) }
  }
  const per = String(pricePer || '').trim().toUpperCase()
  if (per === 'KILOGRAM' || per === 'KG') return { package_quantity: 1, unit: 'kg' }
  if (per === 'LITER' || per === 'L') return { package_quantity: 1, unit: 'l' }
  return { package_quantity: 1, unit: 'pc' }
}

function mapOpenPricesCategory(item = {}) {
  const product = item.product || {}
  const text = [product.product_name, product.product_name_en, ...(Array.isArray(product.categories_tags) ? product.categories_tags : [])].filter(Boolean).join(' ').toLowerCase()
  if (/beverage|drink|water|juice|soda|coffee|tea/.test(text)) return 'beverages'
  if (/snack|biscuit|cookie|chip|candy|chocolate/.test(text)) return 'snacks'
  if (/dairy|milk|cheese|yogurt/.test(text)) return 'dairy'
  if (/egg/.test(text)) return 'eggs'
  if (/meat|chicken|pork|beef|poultry/.test(text)) return 'meat_poultry'
  if (/seafood|fish/.test(text)) return 'seafood'
  if (/frozen/.test(text)) return 'frozen'
  if (/bread|bakery|cake|pastry/.test(text)) return 'bakery'
  if (/rice|grain|cereal|flour|pasta|noodle/.test(text)) return 'rice_grains'
  if (/oil|vinegar|condiment|sauce|spice/.test(text)) return 'condiments'
  if (/canned|preserved|sardine/.test(text)) return 'canned_goods'
  if (/fruit/.test(text)) return 'fruits'
  if (/vegetable/.test(text)) return 'vegetables'
  return 'grocery_essentials'
}

function tokenize(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(token => token && token.length > 1)
}

function openPricesMatchesQuery(item, query) {
  const tokens = tokenize(query)
  if (!tokens.length) return true
  const haystack = tokenize([
    item?.product?.product_name,
    item?.product?.product_name_en,
    item?.product?.brands,
    item?.product_name,
    item?.product_code
  ].filter(Boolean).join(' ')).join(' ')
  if (!haystack) return false
  const matched = tokens.filter(token => haystack.includes(token)).length
  return matched >= Math.max(1, Math.ceil(tokens.length * 0.5))
}

// Normalizes one Open Prices API item into a transparent observation draft.
// Open Prices observations are crowdsourced and are never branch-specific.
export function normalizeOpenPricesObservation(item, { currency = 'PHP', location = null } = {}) {
  if (!item || typeof item !== 'object') return null
  const product = item.product || {}
  const name = String(product.product_name || product.product_name_en || item.product_name || '').trim()
  if (!name) return null
  const price = Number(item.price)
  if (!Number.isFinite(price) || price <= 0 || price > 100000000) return null
  const itemCurrency = String(item.currency || currency || 'PHP').trim().toUpperCase()
  if (itemCurrency !== String(currency || 'PHP').toUpperCase()) return null
  const date = String(item.date || '').trim()
  const observedDate = /^\d{4}-\d{2}-\d{2}/.test(date) ? date : ''
  if (!observedDate) return null
  if (location && !openPricesMatchesLocation(item, location)) return null
  const parsed = parseOpenPricesQuantity(product, item.price_per)
  const priceMinor = fromMajor(price, itemCurrency)
  const barcode = String(product.code || item.product_code || product.product_code || '').trim()
  const locationName = [item.location?.osm_name, item.location?.osm_address_city, item.location?.osm_address_country_code]
    .map(value => String(value || '').trim()).filter(Boolean).join(', ')
  return {
    product_name: name.slice(0, 200),
    brand: String(product.brands || product.brand || '').trim().slice(0, 120),
    category_slug: mapOpenPricesCategory(item),
    variant_label: String(product.quantity || '').trim().slice(0, 120),
    package_quantity: parsed.package_quantity,
    unit: parsed.unit,
    barcode,
    image_url: String(product.image_url || product.image_front_url || '').trim().slice(0, 500),
    price_minor: priceMinor,
    currency: itemCurrency,
    observation_timestamp: observedDate,
    published_at: observedDate,
    verification_status: 'unverified',
    availability_status: 'unknown',
    source_key: 'open_prices',
    source_record_id: String(item.id ?? `${name}|${observedDate}|${price}`).slice(0, 160),
    source_url: item.id ? `https://prices.openfoodfacts.org/api/v1/prices/${encodeURIComponent(item.id)}` : 'https://prices.openfoodfacts.org/',
    notes: `Crowdsourced Open Prices observation${locationName ? ` (${locationName})` : ''}. Not branch-specific unless the source states a branch.`,
    is_branch_specific: false,
    raw_price_per: String(item.price_per || '')
  }
}

export const OpenPricesProvider = {
  key: 'open_prices',
  label: 'Open Prices (Open Food Facts)',
  type: 'crowdsourced',
  supportsBranchPricing: false,
  configured: true,
  async searchPrices({ query = '', currency = 'PHP', location = null, size = 100 } = {}) {
    try {
      const payload = await fetchJson(buildOpenPricesUrl({ currency, page: 1, size: Math.max(1, Math.min(100, Number(size) || 100)) }))
      const items = Array.isArray(payload?.items) ? payload.items : []
      const observations = []
      for (const item of items) {
        if (!openPricesMatchesQuery(item, query)) continue
        const normalized = normalizeOpenPricesObservation(item, { currency, location })
        if (normalized) observations.push(normalized)
      }
      return { key: 'open_prices', label: 'Open Prices (Open Food Facts)', available: true, observations, fetched: items.length, message: observations.length ? `${observations.length} crowdsourced observation(s) returned.` : 'Open Prices returned no matching PHP observations. Try a different product term or add a community/manual price.' }
    } catch (error) {
      return { key: 'open_prices', label: 'Open Prices (Open Food Facts)', available: false, observations: [], message: String(error?.message || 'Open Prices could not be reached.') }
    }
  }
}

export const CommunityPriceProvider = {
  key: 'community',
  label: 'Community / manual observations',
  type: 'community',
  supportsBranchPricing: true,
  configured: true,
  async searchPrices() {
    // Community and manual observations are stored locally and read by the
    // aggregation service from price_observations; this adapter simply marks
    // the local source as available.
    return { key: 'community', label: 'Community / manual observations', available: true, observations: [], message: 'Stored observations are included from this device.' }
  }
}

export const GovernmentReferencePriceProvider = {
  key: 'government_reference',
  label: 'Government reference prices (PSA / DA / DTI)',
  type: 'reference',
  supportsBranchPricing: false,
  configured: false,
  async searchPrices() {
    return {
      key: 'government_reference',
      label: 'Government reference prices (PSA / DA / DTI)',
      available: false,
      observations: [],
      message: 'Government benchmark feeds are reference data only and are never converted into branch-specific supermarket prices. Existing benchmark import tools remain separate from store comparison.'
    }
  }
}

export const RETAILER_PRICE_PROVIDERS = [PuregoldPriceProvider, RobinsonsPriceProvider, SMPriceProvider, IndependentGroceryPriceProvider]
export const ALL_PRICE_PROVIDERS = [...RETAILER_PRICE_PROVIDERS, OpenPricesProvider, CommunityPriceProvider, GovernmentReferencePriceProvider]

export async function collectExternalPriceResults({ query = '', currency = 'PHP', location = null } = {}) {
  const results = []
  for (const provider of ALL_PRICE_PROVIDERS) {
    if (provider.key === 'community') continue
    try {
      const result = await provider.searchPrices({ query, currency, location })
      results.push(result)
    } catch (error) {
      results.push({ key: provider.key, label: provider.label, available: false, observations: [], message: String(error?.message || 'Provider unavailable.') })
    }
  }
  return results
}

export { NETWORK_TIMEOUT_MS }
