// Server-side grocery provider gateway. Extends the existing Dawn AI gateway
// process so provider API keys never enter the Dawn Planner app. Cached price
// results are short-lived and are never persisted as a local price archive.

const AZLABS_BASE = 'https://azlabs.ai/api/v1/grocery'
const APIHUBPH_BASE = 'https://apihubph.com/api/smmarkets'
const DEFAULT_TIMEOUT_MS = 15000

function boolEnv(value, fallback = false) {
  if (value === undefined || value === null || value === '') return fallback
  return ['1', 'true', 'yes', 'on'].includes(String(value).trim().toLowerCase())
}

function utcDay(date) {
  return date.toISOString().slice(0, 10)
}

function utcMonth(date) {
  return date.toISOString().slice(0, 7)
}

function safeNumber(value, fallback = null) {
  const number = Number(value)
  return Number.isFinite(number) ? number : fallback
}

function cleanQuery(value, max = 80) {
  return String(value ?? '').trim().slice(0, max)
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

export function normalizeAzLabsOffer(offer = {}, fallbackStore = '') {
  if (!offer || typeof offer !== 'object') return null
  const price = safeNumber(offer.price)
  const regular = safeNumber(offer.regularPrice ?? offer.oldPrice)
  const promotional = safeNumber(offer.promotionalPrice)
  const member = safeNumber(offer.memberPrice)
  const store = String(offer.store || fallbackStore || '').slice(0, 80)
  if (!store) return null
  return {
    provider: 'azlabs',
    retailer_provider_key: store,
    store_name: String(offer.storeName || '').slice(0, 160),
    external_product_id: String(offer.productId || offer.sku || '').slice(0, 160),
    product_name: String(offer.name || '').slice(0, 240),
    size: String(offer.size || '').slice(0, 80),
    price_minor: price === null ? null : Math.round(price * 100),
    regular_price_minor: regular === null ? null : Math.round(regular * 100),
    promotional_price_minor: promotional === null ? null : Math.round(promotional * 100),
    member_price_minor: member === null ? null : Math.round(member * 100),
    currency: String(offer.currency || 'PHP').toUpperCase().slice(0, 8),
    stock_status: ['in_stock', 'out_of_stock'].includes(offer.stockState) ? offer.stockState : (offer.stockState === 'unknown' || offer.inStock === false ? 'unknown' : 'unknown'),
    pricing_scope: String(offer.pricingScope || 'national').slice(0, 40),
    price_location: String(offer.priceLocation || offer.pricedAt || '').slice(0, 240),
    price_channel: String(offer.priceChannel || '').slice(0, 40),
    brick_verified: offer.priceBranchVerified === true,
    branch_id: String(offer.branchId || '').slice(0, 120),
    source_kind: String(offer.sourceKind || 'unknown').slice(0, 40),
    observed_at: offer.observedAt || offer.priceObservedAtUtc || null,
    fetched_at: offer.fetchedAt || null,
    cache_status: offer.cacheStatus || '',
    source_attribution: String(offer.sourceAttribution || '').slice(0, 500),
    retailer_url: String(offer.retailerUrl || offer.url || '').slice(0, 700),
    image_url: String(offer.imageUrl || '').slice(0, 600),
    unit_price: offer.unitPrice && typeof offer.unitPrice === 'object'
      ? { value: safeNumber(offer.unitPrice.value), per: String(offer.unitPrice.per || '').slice(0, 20), label: String(offer.unitPrice.label || '').slice(0, 80) }
      : null,
    promotions: Array.isArray(offer.promotions) ? offer.promotions.slice(0, 8).map(item => String(item).slice(0, 160)) : [],
    barcodes: Array.isArray(offer.barcodes) ? offer.barcodes.slice(0, 8).map(item => String(item).slice(0, 40)) : []
  }
}

export function normalizeAzLabsComparison(payload = {}) {
  const matches = Array.isArray(payload?.matches) ? payload.matches : []
  return matches.slice(0, 30).map(match => ({
    name: String(match?.name || '').slice(0, 240),
    size: String(match?.size || '').slice(0, 80),
    matched_by: String(match?.matchedBy || '').slice(0, 30),
    cheapest_stores: Array.isArray(match?.cheapestStores) ? match.cheapestStores.slice(0, 30).map(String) : [],
    lowest_price_stores: Array.isArray(match?.lowestPriceStores) ? match.lowestPriceStores.slice(0, 30).map(String) : [],
    saving_minor: safeNumber(match?.saving) === null ? null : Math.round(safeNumber(match.saving) * 100),
    offers: (Array.isArray(match?.offers) ? match.offers : [])
      .map(offer => (offer?.provider === 'azlabs' && offer?.price_minor !== undefined ? offer : normalizeAzLabsOffer(offer)))
      .filter(Boolean)
  })).filter(match => match.offers.length || match.name)
}

export function createGroceryGateway({
  env = process.env,
  fetchImpl = globalThis.fetch,
  now = () => new Date(),
  log = () => {},
  retryBaseMs = null
} = {}) {
  const config = {
    azlabsKey: String(env.AZLABS_API_KEY || '').trim(),
    azlabsEnabled: boolEnv(env.DAWN_GROCERY_AZLABS_ENABLED, true),
    azlabsMonthlyQuota: Math.max(1, safeNumber(env.AZLABS_MONTHLY_QUOTA, 250)),
    azlabsDailyQuota: Math.max(1, safeNumber(env.AZLABS_DAILY_QUOTA, 50)),
    apiHubKey: String(env.APIHUBPH_API_KEY || '').trim(),
    apiHubEnabled: boolEnv(env.DAWN_GROCERY_APIHUBPH_ENABLED, false),
    apiHubDailyQuota: 5000,
    timeoutMs: Math.max(1000, safeNumber(env.DAWN_GROCERY_TIMEOUT_MS, DEFAULT_TIMEOUT_MS)),
    retryBaseMs: Math.max(1, safeNumber(retryBaseMs ?? env.DAWN_GROCERY_RETRY_BASE_MS, 350))
  }

  const state = {
    cache: new Map(),
    inflight: new Map(),
    logs: [],
    usage: {
      azlabs: { day: '', month: '', usedDay: 0, usedMonth: 0, creditsCharged: 0, lastSuccess: null, lastError: '' },
      apihubph: { day: '', usedDay: 0, lastSuccess: null, lastError: '' }
    }
  }

  function rollUsage(provider) {
    const date = now()
    const day = utcDay(date)
    const month = utcMonth(date)
    const usage = state.usage[provider]
    if (usage.day !== day) {
      usage.day = day
      usage.usedDay = 0
    }
    if (provider === 'azlabs' && usage.month !== month) {
      usage.month = month
      usage.usedMonth = 0
    }
    return usage
  }

  function addLog(entry) {
    const row = { at: now().toISOString(), ...entry }
    state.logs.push(row)
    if (state.logs.length > 100) state.logs.splice(0, state.logs.length - 100)
    try { log(row) } catch { /* logging is best-effort */ }
  }

  function quotaSnapshot(provider) {
    if (provider === 'azlabs') {
      const usage = rollUsage('azlabs')
      return {
        monthly_limit: config.azlabsMonthlyQuota,
        monthly_used: usage.usedMonth,
        monthly_remaining: Math.max(0, config.azlabsMonthlyQuota - usage.usedMonth),
        daily_limit: config.azlabsDailyQuota,
        daily_used: usage.usedDay,
        daily_remaining: Math.max(0, config.azlabsDailyQuota - usage.usedDay),
        credits_charged: usage.creditsCharged,
        reset_at_utc: `${utcDay(now())}T24:00:00.000Z`
      }
    }
    if (provider === 'apihubph') {
      const usage = rollUsage('apihubph')
      return {
        daily_limit: config.apiHubDailyQuota,
        daily_used: usage.usedDay,
        daily_remaining: Math.max(0, config.apiHubDailyQuota - usage.usedDay)
      }
    }
    return null
  }

  function providerStatuses() {
    const az = state.usage.azlabs
    const apiHub = state.usage.apihubph
    return {
      ok: true,
      fetched_at: now().toISOString(),
      providers: [
        {
          key: 'azlabs',
          label: 'AZ Labs Grocery API',
          type: 'price_api',
          configured: Boolean(config.azlabsKey),
          enabled: config.azlabsEnabled,
          integration_status: config.azlabsKey && config.azlabsEnabled ? 'configured' : 'supported_pending_key',
          country: 'PH',
          plan: 'free',
          public_retailers: ['SM Markets', 'Waltermart', 'Landers'],
          coverage_note: 'Free tier: 250 requests/month, 50/day, 3 flagship PH stores. Paid coverage is never assumed.',
          quota: quotaSnapshot('azlabs'),
          last_successful_sync: az.lastSuccess,
          last_error: az.lastError,
          cache_entries: state.cache.size,
          permanent_archive_allowed: false,
          terms_note: 'AZ Labs results may be cached briefly for active shopper sessions; permanent customer-side price archiving is not permitted.'
        },
        {
          key: 'apihubph',
          label: 'API Hub PH — SM Markets',
          type: 'price_api',
          configured: Boolean(config.apiHubKey),
          enabled: config.apiHubEnabled && Boolean(config.apiHubKey),
          integration_status: config.apiHubEnabled && config.apiHubKey ? 'configured' : 'disabled',
          disabled_reason: config.apiHubEnabled && config.apiHubKey ? '' : 'Requires an API key, verified live responses, and confirmed commercial-use permission before activation.',
          quota: quotaSnapshot('apihubph'),
          last_successful_sync: apiHub.lastSuccess,
          last_error: apiHub.lastError,
          permanent_archive_allowed: false
        },
        {
          key: 'open_prices',
          label: 'Open Prices (Open Food Facts)',
          type: 'open_data',
          configured: true,
          enabled: true,
          integration_status: 'live',
          permanent_archive_allowed: true,
          note: 'Crowdsourced PHP observations. Not branch-specific.'
        },
        {
          key: 'community',
          label: 'Dawn local community / receipt reports',
          type: 'community',
          configured: true,
          enabled: true,
          integration_status: 'live',
          permanent_archive_allowed: true,
          note: 'On-device reports and manual observations. Requires moderation before being treated as verified.'
        },
        {
          key: 'government_reference',
          label: 'DTI / PSA / DA reference prices',
          type: 'reference',
          configured: false,
          enabled: false,
          integration_status: 'disabled',
          permanent_archive_allowed: true,
          note: 'Reference only. Never shown as a branch retail price.'
        }
      ]
    }
  }

  async function fetchWithTimeout(url, options = {}) {
    if (typeof fetchImpl !== 'function') throw Object.assign(new Error('fetch_unavailable'), { code: 'fetch_unavailable' })
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), config.timeoutMs)
    try {
      return await fetchImpl(url, { ...options, signal: controller.signal })
    } catch (error) {
      if (controller.signal.aborted || error?.name === 'AbortError') {
        throw Object.assign(new Error('provider_timeout'), { code: 'provider_timeout', retryable: true })
      }
      throw Object.assign(new Error('provider_unreachable'), { code: 'provider_unreachable', retryable: true })
    } finally {
      clearTimeout(timer)
    }
  }

  async function readJsonSafe(response) {
    try { return await response.json() } catch { return null }
  }

  async function withRetry(fn, { maxRetries = 2 } = {}) {
    let lastError
    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      try {
        return await fn(attempt)
      } catch (error) {
        lastError = error
        if (!error?.retryable || attempt >= maxRetries) break
        const retryAfter = safeNumber(error?.retryAfter, null)
        const delay = retryAfter !== null ? Math.min(2000, Math.max(0, retryAfter * 1000)) : Math.min(2000, config.retryBaseMs * 2 ** attempt)
        await sleep(delay)
      }
    }
    throw lastError
  }

  function getCache(key) {
    const entry = state.cache.get(key)
    if (!entry) return null
    if (entry.expiresAt <= now().getTime()) {
      state.cache.delete(key)
      return null
    }
    return entry
  }

  function setCache(key, payload, ttlSeconds) {
    state.cache.set(key, {
      payload,
      cachedAt: now().toISOString(),
      expiresAt: now().getTime() + Math.max(0, ttlSeconds) * 1000,
      ttlSeconds
    })
    if (state.cache.size > 200) {
      const oldest = [...state.cache.entries()].sort((a, b) => a[1].expiresAt - b[1].expiresAt)[0]
      if (oldest) state.cache.delete(oldest[0])
    }
  }

  function validateAzQuery(searchParams) {
    const q = cleanQuery(searchParams.get('q'), 80)
    if (!q) throw Object.assign(new Error('q_required'), { status: 400, code: 'q_required' })
    const params = { q }
    for (const [key, max] of [['store', 200], ['postcode', 20], ['zip', 20], ['limit', 2], ['max_observation_age_days', 3], ['max_cache_age_seconds', 5], ['include', 20], ['recovery', 5]]) {
      const value = cleanQuery(searchParams.get(key), max)
      if (value) params[key] = value
    }
    return params
  }

  async function azlabsRequest({ action, path, params = {}, method = 'GET', body = null, ttlSeconds, quotaUnits = 1, requireQuery = true }) {
    if (!config.azlabsEnabled) {
      return { status: 503, payload: { ok: false, error: 'provider_disabled', message: 'AZ Labs integration is disabled in the gateway configuration.' } }
    }
    if (!config.azlabsKey) {
      return {
        status: 503,
        payload: {
          ok: false,
          error: 'provider_not_configured',
          message: 'Set AZLABS_API_KEY in the server gateway environment. No live prices are requested without a key.'
        }
      }
    }
    const url = new URL(`${AZLABS_BASE}${path}`)
    url.searchParams.set('country', 'PH')
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, value)
    }
    if (requireQuery && action !== 'stores' && action !== 'usage' && !url.searchParams.get('q') && !url.searchParams.get('productId')) {
      return { status: 400, payload: { ok: false, error: 'q_required', message: 'A product query is required.' } }
    }
    const cacheKey = `${action}:${url.pathname}?${url.searchParams.toString()}`
    if (ttlSeconds > 0) {
      const cached = getCache(cacheKey)
      if (cached) {
        return {
          status: 200,
          payload: {
            ok: true,
            provider: 'azlabs',
            action,
            data: cached.payload,
            meta: { cached: true, cached_at: cached.cachedAt, ttl_seconds: cached.ttlSeconds, quota: quotaSnapshot('azlabs') }
          }
        }
      }
      if (state.inflight.has(cacheKey)) return state.inflight.get(cacheKey)
    }

    const usage = rollUsage('azlabs')
    if (quotaUnits > 0 && (usage.usedDay + quotaUnits > config.azlabsDailyQuota || usage.usedMonth + quotaUnits > config.azlabsMonthlyQuota)) {
      return {
        status: 429,
        payload: {
          ok: false,
          error: 'quota_exhausted',
          message: 'AZ Labs free-tier request limit reached. Cached and community prices remain available.',
          quota: quotaSnapshot('azlabs')
        }
      }
    }

    const work = (async () => {
      const started = now().getTime()
      try {
        const response = await withRetry(async () => {
          const headers = { Accept: 'application/json', Authorization: `Bearer ${config.azlabsKey}`, 'X-AZLabs-Client': 'direct' }
          if (body) headers['Content-Type'] = 'application/json'
          const res = await fetchWithTimeout(url.toString(), {
            method,
            headers,
            body: body ? JSON.stringify(body) : undefined
          })
          const payload = await readJsonSafe(res)
          if (res.status === 429) {
            const err = Object.assign(new Error('rate_limited'), { code: 'rate_limited', status: 429, retryable: false, retryAfter: safeNumber(res.headers.get('retry-after'), null), payload })
            throw err
          }
          if (res.status === 401 || res.status === 403) {
            throw Object.assign(new Error(res.status === 401 ? 'provider_unauthorized' : 'provider_forbidden'), { code: res.status === 401 ? 'provider_unauthorized' : 'provider_forbidden', status: 503, retryable: false, payload })
          }
          if (res.status >= 500) {
            throw Object.assign(new Error('provider_unavailable'), { code: 'provider_unavailable', status: 502, retryable: true, payload })
          }
          if (!res.ok) {
            throw Object.assign(new Error('provider_rejected_request'), { code: 'provider_rejected_request', status: res.status, retryable: false, payload })
          }
          if (!payload || typeof payload !== 'object') {
            throw Object.assign(new Error('invalid_provider_response'), { code: 'invalid_provider_response', status: 502, retryable: false })
          }
          return { payload, headers: res.headers }
        })

        usage.usedDay += 1
        usage.usedMonth += 1
        usage.creditsCharged += Math.max(0, safeNumber(quotedHeader(response.headers, 'x-azl-credits-charged'), 0))
        usage.lastSuccess = now().toISOString()
        usage.lastError = ''
        if (ttlSeconds > 0) setCache(cacheKey, response.payload, ttlSeconds)
        addLog({
          provider: 'azlabs',
          action,
          status: 'ok',
          http_status: 200,
          credits_charged: Math.max(0, safeNumber(quotedHeader(response.headers, 'x-azl-credits-charged'), 0)),
          duration_ms: now().getTime() - started,
          message: `${action} completed${ttlSeconds > 0 ? ' (cached)' : ''}`
        })
        return {
          status: 200,
          payload: {
            ok: true,
            provider: 'azlabs',
            action,
            data: response.payload,
            meta: {
              cached: false,
              ttl_seconds: ttlSeconds,
              fetched_at: now().toISOString(),
              quota: quotaSnapshot('azlabs'),
              upstream_remaining: {
                daily: safeNumber(quotedHeader(response.headers, 'x-azl-ratelimit-remaining'), null),
                monthly: safeNumber(quotedHeader(response.headers, 'x-azl-monthly-remaining'), null)
              }
            }
          }
        }
      } catch (error) {
        usage.lastError = String(error?.code || error?.message || 'provider_error').slice(0, 120)
        addLog({
          provider: 'azlabs',
          action,
          status: 'error',
          http_status: safeNumber(error?.status, 502),
          credits_charged: 0,
          duration_ms: now().getTime() - started,
          message: usage.lastError
        })
        const code = String(error?.code || 'provider_error')
        const status = safeNumber(error?.status, code === 'rate_limited' ? 429 : code === 'provider_timeout' ? 504 : 502)
        return {
          status,
          payload: {
            ok: false,
            error: code,
            message: code === 'rate_limited'
              ? 'AZ Labs rate limit or quota was reached. Cached and community prices remain available.'
              : code === 'provider_unauthorized'
                ? 'AZ Labs rejected the server API key.'
                : code === 'provider_forbidden'
                  ? 'The AZ Labs key plan does not cover that retailer or feature.'
                  : code === 'provider_timeout'
                    ? 'AZ Labs did not respond in time.'
                    : code === 'invalid_provider_response'
                      ? 'AZ Labs returned an invalid response.'
                      : 'AZ Labs is unavailable right now. Cached and community prices remain available.',
            quota: quotaSnapshot('azlabs'),
            upstream_error: error?.payload?.error?.code || undefined
          }
        }
      } finally {
        if (ttlSeconds > 0) state.inflight.delete(cacheKey)
      }
    })()

    if (ttlSeconds > 0) state.inflight.set(cacheKey, work)
    return work
  }

  function quotedHeader(headers, name) {
    if (!headers) return null
    if (typeof headers.get === 'function') return headers.get(name)
    return headers[name] ?? null
  }

  async function apiHubRequest({ action, path, params = {}, ttlSeconds = 300 }) {
    if (!config.apiHubEnabled || !config.apiHubKey) {
      return {
        status: 503,
        payload: {
          ok: false,
          error: 'provider_disabled',
          message: 'API Hub PH integration is disabled. It requires an API key, verified live responses, and confirmed commercial-use permission.'
        }
      }
    }
    const usage = rollUsage('apihubph')
    if (usage.usedDay >= config.apiHubDailyQuota) {
      return { status: 429, payload: { ok: false, error: 'quota_exhausted', quota: quotaSnapshot('apihubph') } }
    }
    const url = new URL(`${APIHUBPH_BASE}${path}`)
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, value)
    }
    const cacheKey = `apihubph:${action}:${url.searchParams.toString()}`
    const cached = getCache(cacheKey)
    if (cached) {
      return { status: 200, payload: { ok: true, provider: 'apihubph', action, data: cached.payload, meta: { cached: true, cached_at: cached.cachedAt, quota: quotaSnapshot('apihubph') } } }
    }
    const started = now().getTime()
    try {
      const response = await withRetry(async () => {
        const res = await fetchWithTimeout(url.toString(), { headers: { Accept: 'application/json', Authorization: `Bearer ${config.apiHubKey}` } })
        const payload = await readJsonSafe(res)
        if (res.status === 401 || res.status === 403) throw Object.assign(new Error('provider_unauthorized'), { code: 'provider_unauthorized', status: 503 })
        if (res.status === 429) throw Object.assign(new Error('rate_limited'), { code: 'rate_limited', status: 429, retryAfter: safeNumber(res.headers.get('retry-after'), null) })
        if (res.status >= 500) throw Object.assign(new Error('provider_unavailable'), { code: 'provider_unavailable', status: 502, retryable: true })
        if (!res.ok) throw Object.assign(new Error('provider_rejected_request'), { code: 'provider_rejected_request', status: res.status })
        if (!payload || typeof payload !== 'object') throw Object.assign(new Error('invalid_provider_response'), { code: 'invalid_provider_response', status: 502 })
        return payload
      })
      usage.usedDay += 1
      usage.lastSuccess = now().toISOString()
      usage.lastError = ''
      if (ttlSeconds > 0) setCache(cacheKey, response, ttlSeconds)
      addLog({ provider: 'apihubph', action, status: 'ok', http_status: 200, credits_charged: 0, duration_ms: now().getTime() - started, message: `${action} completed` })
      return { status: 200, payload: { ok: true, provider: 'apihubph', action, data: response, meta: { cached: false, quota: quotaSnapshot('apihubph') } } }
    } catch (error) {
      usage.lastError = String(error?.code || error?.message || 'provider_error').slice(0, 120)
      addLog({ provider: 'apihubph', action, status: 'error', http_status: safeNumber(error?.status, 502), credits_charged: 0, duration_ms: now().getTime() - started, message: usage.lastError })
      return { status: safeNumber(error?.status, 502), payload: { ok: false, error: usage.lastError, message: 'API Hub PH request failed. No prices were fabricated.', quota: quotaSnapshot('apihubph') } }
    }
  }

  async function handle({ method = 'GET', pathname = '', searchParams = new URLSearchParams(), body = null } = {}) {
    const path = String(pathname || '')
    if (path === '/v1/grocery/providers/status' && method === 'GET') return { status: 200, payload: providerStatuses() }
    if (path === '/v1/grocery/providers/logs' && method === 'GET') {
      const provider = cleanQuery(searchParams.get('provider'), 40)
      const limit = Math.min(100, Math.max(1, safeNumber(searchParams.get('limit'), 50)))
      const logs = state.logs.filter(item => !provider || item.provider === provider).slice(-limit).reverse()
      return { status: 200, payload: { ok: true, logs } }
    }
    if (path === '/v1/grocery/azlabs/stores' && method === 'GET') {
      return azlabsRequest({ action: 'stores', path: '/stores', params: {}, ttlSeconds: 86400, quotaUnits: 0, requireQuery: false })
    }
    if (path === '/v1/grocery/azlabs/compare' && method === 'GET') {
      let params
      try { params = validateAzQuery(searchParams) } catch (error) { return { status: error.status || 400, payload: { ok: false, error: error.code || 'invalid_request' } } }
      return azlabsRequest({ action: 'compare', path: '/compare', params, ttlSeconds: 300 })
    }
    if (path === '/v1/grocery/azlabs/search' && method === 'GET') {
      let params
      try { params = validateAzQuery(searchParams) } catch (error) { return { status: error.status || 400, payload: { ok: false, error: error.code || 'invalid_request' } } }
      return azlabsRequest({ action: 'search', path: '/search', params, ttlSeconds: 300 })
    }
    if (path === '/v1/grocery/azlabs/price-history' && method === 'GET') {
      const params = {}
      for (const [key, max] of [['productId', 160], ['q', 80], ['store', 200], ['size', 40], ['priceLocation', 200], ['from', 10], ['to', 10], ['branchId', 120], ['limit', 3]]) {
        const value = cleanQuery(searchParams.get(key), max)
        if (value) params[key] = value
      }
      if (!params.q && !params.productId) return { status: 400, payload: { ok: false, error: 'q_or_productId_required', message: 'Provide q or productId for AZ Labs hosted price history.' } }
      return azlabsRequest({ action: 'price-history', path: '/price-history', params, ttlSeconds: 0 })
    }
    if (path === '/v1/grocery/azlabs/usage' && method === 'GET') {
      return azlabsRequest({ action: 'usage', path: '/usage', params: {}, ttlSeconds: 0, quotaUnits: 0, requireQuery: false })
    }
    if (path === '/v1/grocery/azlabs/basket' && method === 'POST') {
      if (!body || !Array.isArray(body.items) || !body.items.length) return { status: 400, payload: { ok: false, error: 'items_required', message: 'Provide a grocery basket with at least one item.' } }
      if (body.items.length > 30) return { status: 400, payload: { ok: false, error: 'too_many_items', message: 'AZ Labs supports up to 30 basket items.' } }
      const params = {}
      for (const [key, max] of [['store', 200], ['diet', 30]]) {
        const value = cleanQuery(body[key], max)
        if (value) params[key] = value
      }
      return azlabsRequest({ action: 'basket', path: '/optimize-basket', params, method: 'POST', body: { items: body.items.slice(0, 30) }, ttlSeconds: 300, quotaUnits: 1 })
    }
    if (path === '/v1/grocery/apihub/smmarkets/categories' && method === 'GET') {
      const store = cleanQuery(searchParams.get('store'), 120)
      if (!store) return { status: 400, payload: { ok: false, error: 'store_required' } }
      return apiHubRequest({ action: 'apihub-categories', path: '/categories', params: { store }, ttlSeconds: 86400 })
    }
    if (path === '/v1/grocery/apihub/smmarkets/products' && method === 'GET') {
      const store = cleanQuery(searchParams.get('store'), 120)
      if (!store) return { status: 400, payload: { ok: false, error: 'store_required' } }
      const params = { store }
      for (const [key, max] of [['category', 80], ['search', 80], ['page', 4], ['limit', 3]]) {
        const value = cleanQuery(searchParams.get(key), max)
        if (value) params[key] = value
      }
      return apiHubRequest({ action: 'apihub-products', path: '/products', params, ttlSeconds: 300 })
    }
    if (path === '/v1/grocery/apihub/smmarkets/barcode' && method === 'GET') {
      const store = cleanQuery(searchParams.get('store'), 120)
      const barcode = cleanQuery(searchParams.get('barcode'), 20)
      if (!store || !barcode) return { status: 400, payload: { ok: false, error: 'store_and_barcode_required' } }
      return apiHubRequest({ action: 'apihub-barcode', path: '/barcode', params: { store, barcode }, ttlSeconds: 86400 })
    }
    return { status: 404, payload: { ok: false, error: 'not_found' } }
  }

  return { config, handle, providerStatuses, normalizeAzLabsComparison, normalizeAzLabsOffer }
}
