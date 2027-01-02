import test from 'node:test'
import assert from 'node:assert/strict'
import { createGroceryGateway, normalizeAzLabsComparison, normalizeAzLabsOffer } from '../../server/ai-gateway/grocery.mjs'

function response(status, body, headers = {}) {
  const map = new Map(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), String(value)]))
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: name => map.get(String(name).toLowerCase()) ?? null },
    async json() { return body }
  }
}

function searchParams(query = {}) {
  return new URLSearchParams(query)
}

test('grocery gateway reports honest status without provider keys', async () => {
  const gateway = createGroceryGateway({ env: {} })
  const { status, payload } = await gateway.handle({ method: 'GET', pathname: '/v1/grocery/providers/status' })
  assert.equal(status, 200)
  const az = payload.providers.find(item => item.key === 'azlabs')
  assert.equal(az.configured, false)
  assert.equal(az.integration_status, 'supported_pending_key')
  assert.equal(az.quota.monthly_limit, 250)
  assert.equal(az.quota.daily_limit, 50)
  assert.equal(az.permanent_archive_allowed, false)
  const apiHub = payload.providers.find(item => item.key === 'apihubph')
  assert.equal(apiHub.enabled, false)
  assert.match(apiHub.disabled_reason, /API key/i)
})

test('AZ Labs compare refuses to call upstream without a key and keeps keys out of responses', async () => {
  let calls = 0
  const gateway = createGroceryGateway({
    env: {},
    fetchImpl: async () => { calls += 1; return response(200, {}) }
  })
  const missing = await gateway.handle({
    method: 'GET',
    pathname: '/v1/grocery/azlabs/compare',
    searchParams: searchParams({ q: 'rice 5kg' })
  })
  assert.equal(missing.status, 503)
  assert.equal(missing.payload.error, 'provider_not_configured')
  assert.equal(calls, 0)

  const secret = 'sk-azl-test-secret'
  const captured = []
  const live = createGroceryGateway({
    env: { AZLABS_API_KEY: secret, AZLABS_DAILY_QUOTA: '10', AZLABS_MONTHLY_QUOTA: '20' },
    fetchImpl: async (url, options) => {
      captured.push({ url, options })
      return response(200, {
        matches: [{ name: 'Rice 5kg', size: '5kg', offers: [{ store: 'ph_landers', price: 388.95, storeName: 'Landers', stockState: 'unknown', pricingScope: 'national', sourceKind: 'catalogue', fetchedAt: '2026-12-23T13:47:02Z', retailerUrl: 'https://example.test/rice' }] }]
      }, {
        'X-AZL-RateLimit-Remaining': '9',
        'X-AZL-Monthly-Remaining': '19',
        'X-AZL-Credits-Charged': '1'
      })
    }
  })
  const result = await live.handle({
    method: 'GET',
    pathname: '/v1/grocery/azlabs/compare',
    searchParams: searchParams({ q: 'rice 5kg' })
  })
  assert.equal(result.status, 200)
  assert.equal(captured.length, 1)
  assert.equal(captured[0].options.headers.Authorization, `Bearer ${secret}`)
  assert.match(captured[0].url, /country=PH/)
  assert.match(captured[0].url, /q=rice\+5kg/)
  assert.equal(JSON.stringify(result.payload).includes(secret), false)
  assert.equal(result.payload.meta.quota.daily_used, 1)
  assert.equal(result.payload.meta.quota.monthly_used, 1)
  assert.equal(result.payload.meta.upstream_remaining.daily, 9)

  // Second identical request is served from the short-lived cache, not upstream.
  const cached = await live.handle({
    method: 'GET',
    pathname: '/v1/grocery/azlabs/compare',
    searchParams: searchParams({ q: 'rice 5kg' })
  })
  assert.equal(cached.status, 200)
  assert.equal(cached.payload.meta.cached, true)
  assert.equal(captured.length, 1)
  assert.equal(cached.payload.meta.quota.daily_used, 1)
})

test('AZ Labs quota guard returns 429 before exceeding the configured free-tier limit', async () => {
  let calls = 0
  const gateway = createGroceryGateway({
    env: { AZLABS_API_KEY: 'key', AZLABS_DAILY_QUOTA: '2', AZLABS_MONTHLY_QUOTA: '10' },
    fetchImpl: async () => { calls += 1; return response(200, { matches: [] }) }
  })
  for (let i = 0; i < 2; i += 1) {
    const ok = await gateway.handle({ method: 'GET', pathname: '/v1/grocery/azlabs/compare', searchParams: searchParams({ q: `item ${i}` }) })
    assert.equal(ok.status, 200)
  }
  const blocked = await gateway.handle({ method: 'GET', pathname: '/v1/grocery/azlabs/compare', searchParams: searchParams({ q: 'item 3' }) })
  assert.equal(blocked.status, 429)
  assert.equal(blocked.payload.error, 'quota_exhausted')
  assert.equal(calls, 2)
})

test('AZ Labs provider failures are normalized and never fabricated', async () => {
  const gateway = createGroceryGateway({
    env: { AZLABS_API_KEY: 'bad-key' },
    fetchImpl: async () => response(401, { error: { code: 'invalid_api_key', message: 'no' } })
  })
  const unauthorized = await gateway.handle({ method: 'GET', pathname: '/v1/grocery/azlabs/search', searchParams: searchParams({ q: 'milk' }) })
  assert.equal(unauthorized.status, 503)
  assert.equal(unauthorized.payload.error, 'provider_unauthorized')
  assert.match(unauthorized.payload.message, /rejected the server API key/i)

  const rateLimited = createGroceryGateway({
    env: { AZLABS_API_KEY: 'key' },
    fetchImpl: async () => response(429, { error: { code: 'daily_limit' } }, { 'Retry-After': '60' })
  })
  const limited = await rateLimited.handle({ method: 'GET', pathname: '/v1/grocery/azlabs/compare', searchParams: searchParams({ q: 'milk' }) })
  assert.equal(limited.status, 429)
  assert.equal(limited.payload.error, 'rate_limited')

  const timeout = createGroceryGateway({
    env: { AZLABS_API_KEY: 'key' },
    fetchImpl: async () => { throw Object.assign(new Error('Aborted'), { name: 'AbortError' }) }
  })
  const timedOut = await timeout.handle({ method: 'GET', pathname: '/v1/grocery/azlabs/compare', searchParams: searchParams({ q: 'milk' }) })
  assert.equal(timedOut.status, 504)
  assert.equal(timedOut.payload.error, 'provider_timeout')

  const invalid = createGroceryGateway({
    env: { AZLABS_API_KEY: 'key' },
    fetchImpl: async () => response(200, null)
  })
  const bad = await invalid.handle({ method: 'GET', pathname: '/v1/grocery/azlabs/compare', searchParams: searchParams({ q: 'milk' }) })
  assert.equal(bad.status, 502)
  assert.equal(bad.payload.error, 'invalid_provider_response')
})

test('AZ Labs retries transient upstream failures with backoff', async () => {
  let calls = 0
  const gateway = createGroceryGateway({
    env: { AZLABS_API_KEY: 'key' },
    retryBaseMs: 1,
    fetchImpl: async () => {
      calls += 1
      if (calls < 2) return response(503, { error: { code: 'temporarily_unavailable' } })
      return response(200, { matches: [] })
    }
  })
  const result = await gateway.handle({ method: 'GET', pathname: '/v1/grocery/azlabs/search', searchParams: searchParams({ q: 'eggs' }) })
  assert.equal(result.status, 200)
  assert.equal(calls, 2)
})

test('AZ Labs request validation requires a query and rejects oversized items', async () => {
  const gateway = createGroceryGateway({ env: { AZLABS_API_KEY: 'key' }, fetchImpl: async () => response(200, {}) })
  const missing = await gateway.handle({ method: 'GET', pathname: '/v1/grocery/azlabs/compare', searchParams: searchParams({}) })
  assert.equal(missing.status, 400)
  assert.equal(missing.payload.error, 'q_required')
  const basket = await gateway.handle({ method: 'POST', pathname: '/v1/grocery/azlabs/basket', body: { items: [] } })
  assert.equal(basket.status, 400)
  const history = await gateway.handle({ method: 'GET', pathname: '/v1/grocery/azlabs/price-history', searchParams: searchParams({}) })
  assert.equal(history.status, 400)
})

test('API Hub PH stays disabled unless explicitly enabled with a key', async () => {
  const gateway = createGroceryGateway({ env: { APIHUBPH_API_KEY: 'key' }, fetchImpl: async () => response(200, {}) })
  const disabled = await gateway.handle({ method: 'GET', pathname: '/v1/grocery/apihub/smmarkets/products', searchParams: searchParams({ store: 'sm_supermarket_makati' }) })
  assert.equal(disabled.status, 503)
  assert.equal(disabled.payload.error, 'provider_disabled')

  const enabled = createGroceryGateway({
    env: { APIHUBPH_API_KEY: 'secret', DAWN_GROCERY_APIHUBPH_ENABLED: 'true' },
    fetchImpl: async (url, options) => {
      assert.equal(options.headers.Authorization, 'Bearer secret')
      assert.match(url, /store=sm_supermarket_makati/)
      return response(200, { products: [] })
    }
  })
  const ok = await enabled.handle({ method: 'GET', pathname: '/v1/grocery/apihub/smmarkets/products', searchParams: searchParams({ store: 'sm_supermarket_makati', search: 'milk' }) })
  assert.equal(ok.status, 200)
  assert.equal(ok.payload.meta.quota.daily_used, 1)
})

test('AZ Labs normalization preserves provenance, member price, and pack size separately', () => {
  const offer = normalizeAzLabsOffer({
    store: 'ph_smmarkets',
    storeName: 'SM Markets',
    productId: '123',
    name: 'Fresh Milk 1L',
    size: '1L',
    price: 105,
    regularPrice: 110,
    memberPrice: 99,
    stockState: 'unknown',
    pricingScope: 'national',
    sourceKind: 'catalogue',
    fetchedAt: '2026-12-23T13:47:02Z',
    sourceAttribution: 'SM Markets via AZ Labs',
    retailerUrl: 'https://retailer.example/milk'
  })
  assert.equal(offer.price_minor, 10500)
  assert.equal(offer.regular_price_minor, 11000)
  assert.equal(offer.member_price_minor, 9900)
  assert.equal(offer.stock_status, 'unknown')
  assert.equal(offer.size, '1L')
  assert.equal(offer.source_attribution, 'SM Markets via AZ Labs')
  assert.equal(offer.retailer_url, 'https://retailer.example/milk')
  const normalized = normalizeAzLabsComparison({
    matches: [{ name: 'Fresh Milk', size: '1L', offers: [offer], cheapestStores: [], lowestPriceStores: ['ph_smmarkets'] }]
  })
  assert.equal(normalized.length, 1)
  assert.equal(normalized[0].offers.length, 1)
  assert.equal(normalizeAzLabsOffer({ store: '', price: null }), null)
})
