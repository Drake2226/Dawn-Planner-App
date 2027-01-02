// Client for the server-side grocery provider gateway. Provider API keys stay
// in the gateway environment; this module only receives normalized/raw public
// results, quota metadata, and provider status. No provider payload is written
// to durable local price history.
import * as aiRepo from 'src/database/repositories/aiRepository'
import * as shoppingRepo from 'src/database/repositories/shoppingRepository'
import { getGatewayToken } from 'src/services/ai/gatewayService'
import { normalizeGatewayBaseUrl } from 'src/services/ai/gatewayClient'
import { normalizeAzLabsComparison, azLabsMetaSummary, mapAzLabsStoreSlug } from 'src/utils/shopping/azlabs'
import { todayISO } from 'src/utils/dates'

const REQUEST_TIMEOUT_MS = 16000

export class GroceryGatewayError extends Error {
  constructor(code, message, { status = 0, retryAfter = null } = {}) {
    super(message || code)
    this.name = 'GroceryGatewayError'
    this.code = code
    this.status = status
    this.retryAfter = retryAfter
  }
}

export async function getGroceryGatewayConfig() {
  try {
    const providers = await aiRepo.listProviders()
    const usable = (providers || []).filter(item => item.enabled && item.endpoint)
    const provider = usable.find(item => item.is_default) || usable[0] || null
    if (!provider) return { configured: false, endpoint: '', token: '', reason: 'no_gateway' }
    const endpoint = normalizeGatewayBaseUrl(provider.endpoint)
    const token = await getGatewayToken()
    return { configured: Boolean(endpoint), endpoint, token, providerName: provider.name || 'Dawn AI Gateway' }
  } catch {
    return { configured: false, endpoint: '', token: '', reason: 'config_error' }
  }
}

async function requestGateway(path, { method = 'GET', query = null, body = null, fetchImpl = globalThis.fetch, timeoutMs = REQUEST_TIMEOUT_MS } = {}) {
  const config = await getGroceryGatewayConfig()
  if (!config.configured) {
    throw new GroceryGatewayError('gateway_not_configured', 'Configure and enable the Dawn AI gateway URL in Dawn AI Settings to use server-side grocery providers. Local community and manual prices still work.')
  }
  if (typeof fetchImpl !== 'function') throw new GroceryGatewayError('network_unavailable', 'Network requests are not available on this platform.')
  const url = new URL(`${config.endpoint}${path}`)
  for (const [key, value] of Object.entries(query || {})) {
    if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, value)
  }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const headers = { Accept: 'application/json' }
    if (config.token) headers.Authorization = `Bearer ${config.token}`
    if (body) headers['Content-Type'] = 'application/json'
    const response = await fetchImpl(url.toString(), {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal
    })
    let payload = null
    try { payload = await response.json() } catch { payload = null }
    if (!payload || typeof payload !== 'object') {
      throw new GroceryGatewayError('invalid_gateway_response', 'The grocery gateway returned an invalid response.', { status: response.status })
    }
    if (response.status === 401) throw new GroceryGatewayError('unauthorized', 'The gateway token was rejected. Check the Dawn AI gateway token.', { status: 401 })
    if (response.status === 404) throw new GroceryGatewayError('gateway_missing_route', 'The configured gateway does not expose grocery routes. Update and restart server/ai-gateway.', { status: 404 })
    if (!response.ok || payload.ok === false) {
      const error = new GroceryGatewayError(
        String(payload.error || 'gateway_error'),
        String(payload.message || `The grocery gateway request failed (${response.status}).`),
        { status: response.status, retryAfter: payload.retry_after ?? null }
      )
      error.payload = payload
      throw error
    }
    return payload
  } catch (error) {
    if (error instanceof GroceryGatewayError) throw error
    if (error?.name === 'AbortError') throw new GroceryGatewayError('timeout', 'The grocery provider request timed out. Cached and community prices remain available.')
    throw new GroceryGatewayError('network_error', 'Could not reach the grocery gateway. Cached and community prices remain available.')
  } finally {
    clearTimeout(timer)
  }
}

async function mirrorProviderStatus(provider) {
  if (!provider || !provider.key) return
  const local = await shoppingRepo.getProviderIntegration(provider.key)
  if (!local) return
  const quota = provider.quota || {}
  const day = todayISO()
  const month = String(day).slice(0, 7)
  const usedDay = Number(quota.daily_used)
  const usedMonth = Number(quota.monthly_used)
  try {
    await shoppingRepo.upsertProviderIntegration(provider.key, {
      integration_status: ['live', 'configured', 'supported_pending_key', 'disabled', 'unavailable'].includes(provider.integration_status)
        ? provider.integration_status
        : local.integration_status,
      monthly_quota: quota.monthly_limit ?? local.monthly_quota,
      daily_quota: quota.daily_limit ?? local.daily_quota,
      requests_used_day: Number.isFinite(usedDay) ? usedDay : local.requests_used_day,
      requests_used_month: Number.isFinite(usedMonth) ? usedMonth : local.requests_used_month,
      usage_day: Number.isFinite(usedDay) ? day : local.usage_day,
      usage_month: Number.isFinite(usedMonth) ? month : local.usage_month,
      last_successful_sync: provider.last_successful_sync || local.last_successful_sync,
      last_error: provider.last_error || '',
      config: { ...(local.config || {}), disabled_reason: provider.disabled_reason || '', terms_note: provider.terms_note || local.config?.terms_note || '' }
    })
  } catch {
    // Local mirror is best-effort and never blocks the live status response.
  }
}

export async function getProviderIntegrationStatus({ fetchImpl = globalThis.fetch } = {}) {
  let serverPayload = null
  let gatewayError = ''
  try {
    serverPayload = await requestGateway('/v1/grocery/providers/status', { fetchImpl })
    for (const provider of serverPayload.providers || []) await mirrorProviderStatus(provider)
  } catch (error) {
    gatewayError = String(error?.message || 'Grocery gateway is not configured.')
  }
  const localIntegrations = await shoppingRepo.listProviderIntegrations()
  const localLogs = await shoppingRepo.listProviderSyncLogs({ limit: 25 })
  const serverByKey = new Map((serverPayload?.providers || []).map(item => [item.key, item]))
  const providers = localIntegrations.map(local => {
    const remote = serverByKey.get(local.provider_name)
    return {
      ...local,
      server: remote || null,
      gateway_configured: Boolean(remote?.configured),
      quota: remote?.quota || null,
      message: remote?.message || remote?.disabled_reason || remote?.terms_note || local.config?.disabled_reason || ''
    }
  })
  return {
    gatewayConfigured: Boolean(serverPayload),
    gatewayError,
    fetchedAt: serverPayload?.fetched_at || '',
    providers,
    logs: localLogs,
    serverLogs: serverPayload ? [] : []
  }
}

export async function getProviderLogs({ provider = '', fetchImpl = globalThis.fetch } = {}) {
  const local = await shoppingRepo.listProviderSyncLogs({ providerName: provider, limit: 50 })
  let remote = []
  try {
    const payload = await requestGateway('/v1/grocery/providers/logs', { query: { provider, limit: 50 }, fetchImpl })
    remote = Array.isArray(payload.logs) ? payload.logs : []
  } catch {
    remote = []
  }
  return [...remote.map(item => ({ ...item, source: 'gateway' })), ...local.map(item => ({ ...item, source: 'device' }))]
    .sort((a, b) => String(b.at || b.created_at || '').localeCompare(String(a.at || a.created_at || '')))
    .slice(0, 80)
}

export async function fetchAzLabsComparison({ query = '', store = '', postcode = '', fetchImpl = globalThis.fetch } = {}) {
  const q = String(query || '').trim()
  if (!q) return { ok: false, error: 'q_required', message: 'Enter a product search term first.' }
  try {
    const payload = await requestGateway('/v1/grocery/azlabs/compare', {
      query: { q: q.slice(0, 80), store, postcode },
      fetchImpl
    })
    const normalized = normalizeAzLabsComparison(payload.data || {}, payload.meta || {})
    await shoppingRepo.createProviderSyncLog({
      provider_name: 'azlabs', action: 'compare', status: 'ok', http_status: 200,
      credits_charged: Number(payload.meta?.quota?.credits_charged) || 0,
      message: `${normalized.offerCount} live offer(s), ${payload.meta?.cached ? 'from short-lived cache' : 'fetched live'}`
    }).catch(() => {})
    return {
      ok: true,
      ...normalized,
      meta: azLabsMetaSummary(payload.meta || {}),
      cache: payload.meta || {}
    }
  } catch (error) {
    const code = String(error?.code || 'provider_error')
    const message = String(error?.message || 'AZ Labs is unavailable right now.')
    await shoppingRepo.createProviderSyncLog({
      provider_name: 'azlabs', action: 'compare', status: 'error',
      http_status: error?.status || null, message: `${code}: ${message}`.slice(0, 400)
    }).catch(() => {})
    return { ok: false, error: code, message, quota: error?.payload?.quota || null }
  }
}

export async function fetchAzLabsSearch({ query = '', store = '', fetchImpl = globalThis.fetch } = {}) {
  const q = String(query || '').trim()
  if (!q) return { ok: false, error: 'q_required', message: 'Enter a product search term first.' }
  try {
    const payload = await requestGateway('/v1/grocery/azlabs/search', { query: { q: q.slice(0, 80), store }, fetchImpl })
    return { ok: true, data: payload.data || {}, meta: azLabsMetaSummary(payload.meta || {}) }
  } catch (error) {
    return { ok: false, error: String(error?.code || 'provider_error'), message: String(error?.message || 'AZ Labs is unavailable right now.') }
  }
}

export async function fetchAzLabsHistory({ productId = '', q = '', store = '', from = '', to = '', fetchImpl = globalThis.fetch } = {}) {
  try {
    const payload = await requestGateway('/v1/grocery/azlabs/price-history', {
      query: { productId, q, store, from, to },
      fetchImpl
    })
    return { ok: true, data: payload.data || {}, meta: azLabsMetaSummary(payload.meta || {}) }
  } catch (error) {
    return { ok: false, error: String(error?.code || 'provider_error'), message: String(error?.message || 'AZ Labs price history is unavailable.') }
  }
}

export async function fetchAzLabsUsage({ fetchImpl = globalThis.fetch } = {}) {
  try {
    const payload = await requestGateway('/v1/grocery/azlabs/usage', { fetchImpl })
    return { ok: true, data: payload.data || {}, meta: azLabsMetaSummary(payload.meta || {}) }
  } catch (error) {
    return { ok: false, error: String(error?.code || 'provider_error'), message: String(error?.message || 'AZ Labs usage is unavailable.') }
  }
}

export async function syncAzLabsStoreCoverage({ fetchImpl = globalThis.fetch } = {}) {
  try {
    const payload = await requestGateway('/v1/grocery/azlabs/stores', { fetchImpl })
    const retailers = Array.isArray(payload.data?.retailers) ? payload.data.retailers : []
    const matched = []
    for (const item of retailers) {
      const slug = mapAzLabsStoreSlug(item.id, item.name)
      const local = await shoppingRepo.getGroceryRetailerBySlug(slug)
      if (!local) continue
      const included = item.includedInPlan === true
      await shoppingRepo.updateGroceryRetailer(local.id, {
        api_available: included ? true : local.api_available,
        source_provider: included ? 'azlabs' : local.source_provider,
        branch_coverage: included ? `AZ Labs: ${item.name || item.id}`.slice(0, 120) : local.branch_coverage,
        notes: included
          ? `${local.notes} Provider directory lists ${item.name || item.id}${item.coverage?.summary ? ` (${item.coverage.summary})` : ''}.`
          : local.notes
      }).catch(() => {})
      matched.push({ slug, provider_id: item.id, name: item.name || '', included_in_plan: included, coverage: item.coverage || null })
    }
    return { ok: true, plan: payload.data?.plan || 'free', count: retailers.length, matched, meta: azLabsMetaSummary(payload.meta || {}) }
  } catch (error) {
    return { ok: false, error: String(error?.code || 'provider_error'), message: String(error?.message || 'AZ Labs store directory is unavailable.') }
  }
}

export async function fetchApiHubSmProducts({ store, search = '', category = '', page = 1, limit = 50, fetchImpl = globalThis.fetch } = {}) {
  try {
    const payload = await requestGateway('/v1/grocery/apihub/smmarkets/products', {
      query: { store, search, category, page, limit },
      fetchImpl
    })
    return { ok: true, data: payload.data || {}, meta: payload.meta || {} }
  } catch (error) {
    return { ok: false, error: String(error?.code || 'provider_error'), message: String(error?.message || 'API Hub PH is unavailable.') }
  }
}
