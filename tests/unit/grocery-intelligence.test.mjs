import test from 'node:test'
import assert from 'node:assert/strict'
import { GROCERY_RETAILERS, classifyRetailerSlug, integrationStatusLabel } from '../../src/utils/shopping/retailers.js'
import { parsePackSize, unitPriceMinor } from '../../src/utils/shopping/units.js'
import { canonicalVerificationState, DEFAULT_FRESHNESS_POLICY, evaluatePriceStatus } from '../../src/utils/shopping/priceFreshness.js'
import { normalizeAzLabsComparison, normalizeAzLabsOffer } from '../../src/utils/shopping/azlabs.js'

test('registry includes all 12 retailers with honest non-live integration statuses', () => {
  assert.equal(GROCERY_RETAILERS.length, 12)
  assert.equal(new Set(GROCERY_RETAILERS.map(item => item.slug)).size, 12)
  const names = GROCERY_RETAILERS.map(item => item.name)
  for (const required of ['SM Supermarket', 'Puregold', 'Robinsons Supermarket', 'S&R', 'Landers', 'WalterMart', 'SM Hypermarket', 'Savemore', 'Metro Supermarket', "Marketplace by Rustan's", 'Shopwise']) {
    assert.ok(names.includes(required), `missing retailer ${required}`)
  }
  assert.ok(GROCERY_RETAILERS.every(item => item.integrationStatus !== 'live'))
  assert.deepEqual(
    GROCERY_RETAILERS.filter(item => item.integrationStatus === 'supported_pending_key').map(item => item.slug).sort(),
    ['landers', 'sm_supermarket', 'waltermart']
  )
  assert.match(integrationStatusLabel('supported_pending_key'), /key required/i)
})

test('retailer classification distinguishes store formats without guessing', () => {
  assert.equal(classifyRetailerSlug('SM Supermarket Makati'), 'sm_supermarket')
  assert.equal(classifyRetailerSlug('SM Hypermarket Sucat'), 'sm_hypermarket')
  assert.equal(classifyRetailerSlug('Savemore Market'), 'savemore')
  assert.equal(classifyRetailerSlug('Puregold Jr. Panay'), 'puregold')
  assert.equal(classifyRetailerSlug("Marketplace by Rustan's"), 'marketplace_rustans')
  assert.equal(classifyRetailerSlug('S&R Membership Shopping'), 'snr')
  assert.equal(classifyRetailerSlug('WalterMart Tagaytay'), 'waltermart')
  assert.equal(classifyRetailerSlug('Aling Nena Grocery'), 'other_grocery')
  assert.equal(classifyRetailerSlug('Shopwise Express'), 'shopwise')
})

test('pack size parsing separates liters, milliliters, multipacks, and count packs', () => {
  assert.deepEqual(parsePackSize('1L'), { quantity: 1, unit: 'l' })
  assert.deepEqual(parsePackSize('500 ml'), { quantity: 500, unit: 'ml' })
  assert.deepEqual(parsePackSize('6x500ml'), { quantity: 3000, unit: 'ml' })
  assert.deepEqual(parsePackSize('2-pack'), { quantity: 2, unit: 'pc' })
  assert.deepEqual(parsePackSize('unknown'), { quantity: 1, unit: 'pc' })
  assert.equal(unitPriceMinor(10500, 1, 'l').unitPriceMinor, 10500)
  assert.equal(unitPriceMinor(5250, 500, 'ml').unitPriceMinor, 10500)
})

test('freshness policy uses 24 hours for retailer listings and canonical status names', () => {
  const now = new Date('2026-01-20T12:00:00Z')
  assert.equal(DEFAULT_FRESHNESS_POLICY.retailerListingMaxDays, 1)
  assert.equal(evaluatePriceStatus({ verification_status: 'live', observation_timestamp: '2026-01-19T20:00:00Z' }, now), 'live')
  assert.equal(evaluatePriceStatus({ verification_status: 'live', observation_timestamp: '2026-01-19T06:00:00Z' }, now), 'recently_verified')
  assert.equal(canonicalVerificationState('live'), 'verified_retailer_listing')
  assert.equal(canonicalVerificationState('recently_verified'), 'recently_checked')
  assert.equal(canonicalVerificationState('community_verified'), 'admin_verified')
  assert.equal(canonicalVerificationState('unverified'), 'user_reported')
  assert.equal(canonicalVerificationState('reference_estimate'), 'government_reference')
  assert.equal(canonicalVerificationState('expired'), 'stale')
  assert.equal(canonicalVerificationState('unavailable'), 'unavailable')
})

test('AZ Labs client normalization keeps missing prices missing and preserves provenance and price types', () => {
  const fetchedAt = '2026-12-23T13:47:02.034Z'
  const offer = normalizeAzLabsOffer({
    store: 'ph_landers',
    storeName: 'Landers',
    productId: 'p-1',
    name: 'Fresh Milk 1L',
    size: '1L',
    price: 105,
    regularPrice: 110,
    memberPrice: 99,
    stockState: 'unknown',
    pricingScope: 'national',
    sourceKind: 'catalogue',
    fetchedAt,
    observedAt: '2026-12-23',
    sourceAttribution: 'Landers via AZ Labs',
    retailerUrl: 'https://retailer.example/milk'
  }, { fetchedAt, ttlSeconds: 300 })
  assert.equal(offer.price_minor, 10500)
  assert.equal(offer.regular_price_minor, 11000)
  assert.equal(offer.member_price_minor, 9900)
  assert.equal(offer.retailer_slug, 'landers')
  assert.equal(offer.retailer_label, 'Landers')
  assert.equal(offer.package_quantity, 1)
  assert.equal(offer.unit, 'l')
  assert.equal(offer.unit_price_minor, 10500)
  assert.equal(offer.normalized_unit, 'L')
  assert.equal(offer.availability_status, 'unknown')
  assert.equal(offer.verification_status, 'live')
  assert.equal(offer.verification_state, 'verified_retailer_listing')
  assert.equal(offer.retention_policy, 'short_lived_cache')
  assert.ok(offer.cache_expires_at)
  assert.equal(offer.source_attribution, 'Landers via AZ Labs')
  assert.equal(offer.retailer_url, 'https://retailer.example/milk')

  assert.equal(normalizeAzLabsOffer({ store: 'ph_landers', name: 'No price', price: null }), null)
  assert.equal(normalizeAzLabsOffer({ store: '', name: 'No store', price: 10 }), null)

  const result = normalizeAzLabsComparison({
    matches: [
      { name: 'Fresh Milk 1L', size: '1L', offers: [{ store: 'ph_landers', storeName: 'Landers', productId: 'p1', name: 'Fresh Milk 1L', size: '1L', price: 105 }, { store: 'ph_waltermart', storeName: 'WalterMart', productId: 'p2', name: 'Fresh Milk 1L', size: '1L', price: 99 }] },
      { name: 'Unpriced item', size: '1kg', offers: [{ store: 'ph_landers', name: 'No price', price: null }] }
    ]
  }, { fetched_at: fetchedAt, ttl_seconds: 300 })
  assert.equal(result.matches.length, 1)
  assert.equal(result.offerCount, 2)
  assert.equal(result.cheapest.price_minor, 9900)
  assert.equal(result.cheapest.retailer_label, 'WalterMart')
  assert.equal(result.matches[0].offers[0].source_key, 'azlabs')
})
