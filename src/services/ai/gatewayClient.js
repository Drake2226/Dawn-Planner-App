// Server-side AI gateway transport. The app only talks to the configured
// gateway over HTTPS; provider API keys live on the gateway, never here.
// No prompt content or tokens are logged by this module.

export class AiGatewayError extends Error {
  constructor(code, message, { status = 0, retryable = false, cause = null } = {}) {
    super(message || code)
    this.name = 'AiGatewayError'
    this.code = code
    this.status = status
    this.retryable = retryable
    this.cause = cause
  }
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]'])

export function normalizeGatewayBaseUrl(endpoint) {
  const raw = String(endpoint || '').trim()
  if (!raw) return ''
  let url
  try {
    url = new URL(raw)
  } catch {
    throw new AiGatewayError('invalid_endpoint', 'Gateway URL is not valid. Use an https:// address.')
  }
  const localHttp = url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname.toLowerCase())
  if (url.protocol !== 'https:' && !localHttp) {
    throw new AiGatewayError('insecure_endpoint', 'Gateway URL must use https:// (http:// is allowed only for localhost development).')
  }
  if (url.username || url.password) {
    throw new AiGatewayError('invalid_endpoint', 'Do not put credentials in the gateway URL. Use the gateway token field instead.')
  }
  let base = url.toString().replace(/\/+$/, '')
  if (base.endsWith('/v1/ai')) base = base.slice(0, -'/v1/ai'.length)
  return base
}

function retryDelayMs(attempt) {
  return Math.min(4000, 350 * 2 ** attempt)
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function mapHttpError(status) {
  if (status === 401 || status === 403) {
    return new AiGatewayError('unauthorized', 'The AI gateway rejected the request. Check the gateway token or gateway provider settings.', { status, retryable: false })
  }
  if (status === 408) return new AiGatewayError('timeout', 'The AI request timed out.', { status, retryable: true })
  if (status === 429) return new AiGatewayError('rate_limited', 'The AI service is busy. Try again shortly.', { status, retryable: true })
  if (status >= 500) return new AiGatewayError('provider_unavailable', 'The AI gateway or provider is unavailable right now.', { status, retryable: true })
  if (status === 404) return new AiGatewayError('not_found', 'The configured gateway endpoint was not found. Check the gateway URL.', { status, retryable: false })
  if (status === 400 || status === 422) return new AiGatewayError('invalid_request', 'The gateway could not process the AI request.', { status, retryable: false })
  return new AiGatewayError('http_error', `The AI gateway returned an unexpected response (${status}).`, { status, retryable: status >= 500 })
}

async function fetchWithTimeout(fetchImpl, url, options, timeoutMs) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(new Error('timeout')), timeoutMs)
  try {
    return await fetchImpl(url, { ...options, signal: controller.signal })
  } catch (error) {
    if (controller.signal.aborted) {
      throw new AiGatewayError('timeout', 'The AI request timed out.', { retryable: true, cause: error })
    }
    throw new AiGatewayError('network_error', 'Could not reach the AI gateway. Check your connection and the gateway URL.', { retryable: true, cause: error })
  } finally {
    clearTimeout(timer)
  }
}

function buildHeaders(token) {
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json' }
  const clean = String(token || '').trim()
  if (clean) headers.Authorization = `Bearer ${clean}`
  return headers
}

export async function checkGatewayHealth({ endpoint, token = '', fetchImpl = globalThis.fetch, timeoutMs = 12000 } = {}) {
  const base = normalizeGatewayBaseUrl(endpoint)
  if (!base) throw new AiGatewayError('missing_endpoint', 'Add your AI gateway URL first.')
  if (typeof fetchImpl !== 'function') throw new AiGatewayError('network_error', 'Fetch is not available on this platform.')
  const response = await fetchWithTimeout(
    fetchImpl,
    `${base}/v1/ai/health`,
    { method: 'GET', headers: buildHeaders(token) },
    Math.max(2000, Math.min(30000, Number(timeoutMs) || 12000))
  )
  let payload = null
  try {
    payload = await response.json()
  } catch {
    payload = null
  }
  if (!response.ok) throw mapHttpError(response.status)
  if (!payload || payload.ok === false) {
    throw new AiGatewayError('gateway_unhealthy', payload?.error && typeof payload.error === 'string' ? payload.error : 'The AI gateway reported that it is not ready.')
  }
  return {
    ok: true,
    gateway: String(payload.gateway || 'dawn-ai-gateway').slice(0, 80),
    version: String(payload.version || '').slice(0, 40),
    providerConfigured: Boolean(payload.provider_configured ?? payload.providerConfigured),
    provider: String(payload.provider || '').slice(0, 80),
    model: String(payload.model || '').slice(0, 120),
    features: Array.isArray(payload.features) ? payload.features.map(item => String(item).slice(0, 40)).slice(0, 20) : []
  }
}

// Sends one completion request to the gateway with bounded retries for
// transient failures. Returns the normalized response; never includes headers.
export async function requestGatewayCompletion({
  endpoint,
  token = '',
  model = '',
  feature = 'assistant',
  messages = [],
  maxTokens = 1600,
  temperature = 0.2,
  timeoutMs = 20000,
  maxRetries = 1,
  fetchImpl = globalThis.fetch,
  promptVersion = '',
  purpose = 'user_requested',
  retryBaseMs = null
} = {}) {
  const base = normalizeGatewayBaseUrl(endpoint)
  if (!base) throw new AiGatewayError('missing_endpoint', 'Add an AI gateway URL in Dawn AI settings.')
  if (typeof fetchImpl !== 'function') throw new AiGatewayError('network_error', 'Fetch is not available on this platform.')
  const attempts = Math.max(1, Math.min(3, Number(maxRetries ?? 1) + 1))
  const timeout = Math.max(3000, Math.min(120000, Number(timeoutMs) || 20000))
  const body = JSON.stringify({
    model: String(model || '').trim() || undefined,
    feature: String(feature || 'assistant').slice(0, 60),
    messages: (messages || []).slice(0, 30).map(message => ({
      role: ['system', 'user', 'assistant'].includes(message?.role) ? message.role : 'user',
      content: String(message?.content ?? '').slice(0, 24000)
    })),
    response_format: { type: 'json_object' },
    max_tokens: Math.max(64, Math.min(8000, Number(maxTokens) || 1600)),
    temperature: Math.max(0, Math.min(1, Number(temperature) || 0.2)),
    metadata: { prompt_version: String(promptVersion || '').slice(0, 60), purpose: String(purpose || 'user_requested').slice(0, 60) }
  })
  let lastError = null
  const startedAt = Date.now()
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const response = await fetchWithTimeout(
        fetchImpl,
        `${base}/v1/ai/complete`,
        { method: 'POST', headers: buildHeaders(token), body },
        timeout
      )
      let payload = null
      try {
        payload = await response.json()
      } catch {
        payload = null
      }
      if (!response.ok) throw mapHttpError(response.status)
      if (!payload || typeof payload !== 'object') {
        throw new AiGatewayError('invalid_response', 'The AI gateway returned an empty or invalid response.', { retryable: true })
      }
      const text = typeof payload.text === 'string'
        ? payload.text
        : typeof payload.content === 'string'
          ? payload.content
          : typeof payload.output_text === 'string'
            ? payload.output_text
            : ''
      if (!text.trim()) {
        throw new AiGatewayError('empty_response', 'The AI provider returned an empty response.', { retryable: true })
      }
      const usage = payload.usage && typeof payload.usage === 'object' ? payload.usage : {}
      return {
        text,
        provider: String(payload.provider || '').slice(0, 80),
        model: String(payload.model || model || '').slice(0, 120),
        requestId: String(payload.request_id || payload.id || '').slice(0, 120),
        usage: {
          prompt_tokens: Number(usage.prompt_tokens ?? usage.input_tokens ?? usage.request_tokens) || 0,
          completion_tokens: Number(usage.completion_tokens ?? usage.output_tokens ?? usage.response_tokens) || 0
        },
        latencyMs: Date.now() - startedAt
      }
    } catch (error) {
      const normalized = error instanceof AiGatewayError
        ? error
        : new AiGatewayError('network_error', 'Could not reach the AI gateway.', { retryable: true, cause: error })
      lastError = normalized
      const canRetry = normalized.retryable && attempt < attempts - 1
      if (!canRetry) throw normalized
      const delay = typeof retryBaseMs === 'number' ? retryBaseMs : retryDelayMs(attempt)
      if (delay > 0) await sleep(delay)
    }
  }
  throw lastError || new AiGatewayError('network_error', 'Could not reach the AI gateway.')
}
