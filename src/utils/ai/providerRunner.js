// Pure multi-provider orchestration helper. Given candidate providers and a
// request function, it parses and validates structured AI output, falls back
// across providers, and always returns a local fallback instead of throwing.
// Injectable deps make it unit-testable without touching the network or DB.
import { parseJsonResponse } from './structured.js'

export function createFallbackResult(fallback, reason, extra = {}) {
  const value = typeof fallback === 'function' ? fallback({ reason }) : fallback
  return {
    ok: true,
    source: 'local',
    value,
    meta: {
      usedFallback: true,
      reason,
      provider: '',
      model: '',
      latencyMs: 0,
      errors: [],
      ...extra
    }
  }
}

// providers: [{ name, model, endpoint, timeoutMs, maxRetries }]
// request(provider, { messages }) -> { text, provider, model, usage, latencyMs }
// parse(text, provider) -> { ok, value, errors }
export async function runWithProviderFallback({
  feature = 'assistant',
  providers = [],
  request,
  parse = raw => {
    const value = parseJsonResponse(raw)
    return value ? { ok: true, value, errors: [] } : { ok: false, value: null, errors: ['Response was not valid JSON.'] }
  },
  fallback = null,
  recordUsage = null,
  enabled = true
} = {}) {
  const errors = []
  if (!enabled) {
    const result = createFallbackResult(fallback, 'ai_disabled', { errors })
    if (recordUsage) {
      try {
        await recordUsage({ feature, provider_name: '', model: '', latency_ms: 0, status: 'blocked', error_code: 'ai_disabled' })
      } catch {
        // Usage tracking must never break the local feature.
      }
    }
    return result
  }
  if (!Array.isArray(providers) || !providers.length) {
    const result = createFallbackResult(fallback, 'no_provider', { errors })
    if (recordUsage) {
      try {
        await recordUsage({ feature, provider_name: '', model: '', latency_ms: 0, status: 'fallback', error_code: 'no_provider' })
      } catch {
        // Ignore persistence errors; local result is still authoritative.
      }
    }
    return result
  }
  for (const provider of providers) {
    let raw = null
    const startedAt = Date.now()
    try {
      raw = await request(provider)
      const text = typeof raw === 'string' ? raw : raw?.text
      const parsed = parse(text, raw || {})
      if (!parsed?.ok) {
        const reasons = (parsed?.errors || ['The response did not pass validation.']).slice(0, 3)
        errors.push({ provider: provider.name || 'provider', code: 'validation_failed', message: reasons.join(' ') })
        if (recordUsage) {
          try {
            await recordUsage({
              feature,
              provider_name: provider.name || '',
              model: raw?.model || provider.model || '',
              request_tokens: raw?.usage?.prompt_tokens || 0,
              response_tokens: raw?.usage?.completion_tokens || 0,
              latency_ms: raw?.latencyMs ?? (Date.now() - startedAt),
              status: 'error',
              error_code: 'validation_failed'
            })
          } catch {
            // Ignore.
          }
        }
        continue
      }
      if (recordUsage) {
        try {
          await recordUsage({
            feature,
            provider_name: provider.name || '',
            model: raw?.model || provider.model || '',
            request_tokens: raw?.usage?.prompt_tokens || 0,
            response_tokens: raw?.usage?.completion_tokens || 0,
            latency_ms: raw?.latencyMs ?? (Date.now() - startedAt),
            status: 'success',
            error_code: ''
          })
        } catch {
          // Ignore.
        }
      }
      return {
        ok: true,
        source: 'ai',
        value: parsed.value,
        meta: {
          usedFallback: false,
          provider: provider.name || raw?.provider || '',
          providerDisplayName: raw?.provider || provider.name || '',
          model: raw?.model || provider.model || '',
          latencyMs: raw?.latencyMs ?? (Date.now() - startedAt),
          usage: raw?.usage || { prompt_tokens: 0, completion_tokens: 0 },
          requestId: raw?.requestId || '',
          fallbackReason: null,
          errors: []
        }
      }
    } catch (error) {
      const code = error?.code || 'provider_error'
      errors.push({ provider: provider.name || 'provider', code, message: String(error?.message || 'The provider request failed.').slice(0, 200) })
      if (recordUsage) {
        try {
          await recordUsage({
            feature,
            provider_name: provider.name || '',
            model: raw?.model || provider.model || '',
            request_tokens: 0,
            response_tokens: 0,
            latency_ms: raw?.latencyMs ?? (Date.now() - startedAt),
            status: 'error',
            error_code: String(code).slice(0, 60)
          })
        } catch {
          // Ignore.
        }
      }
    }
  }
  if (recordUsage) {
    try {
      await recordUsage({ feature, provider_name: '', model: '', latency_ms: 0, status: 'fallback', error_code: errors[0]?.code || 'provider_error' })
    } catch {
      // Ignore.
    }
  }
  return createFallbackResult(fallback, errors[0]?.code || 'provider_error', { errors })
}
