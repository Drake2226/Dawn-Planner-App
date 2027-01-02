// AI orchestration: reads enabled gateway providers, calls the gateway with
// configured timeouts/retries, validates structured output and falls back
// locally. Feature logic stays in its own deterministic module.
import * as aiRepo from 'src/database/repositories/aiRepository'
import { AI_PROMPT_VERSION } from 'src/utils/ai/structured'
import { runWithProviderFallback } from 'src/utils/ai/providerRunner'
import { requestGatewayCompletion } from './gatewayClient'
import { getGatewayToken } from './gatewayService'

export async function runStructuredAi({
  feature,
  messages,
  parse,
  fallback,
  maxTokens = 1600,
  temperature = 0.2
} = {}) {
  let prefs = null
  let providers = []
  try {
    prefs = await aiRepo.ensurePreferences()
    if (prefs?.ai_enabled) providers = await aiRepo.getActiveProviders()
  } catch {
    prefs = null
    providers = []
  }
  const enabled = prefs ? Boolean(prefs.ai_enabled) : false
  const token = await getGatewayToken().catch(() => '')
  return runWithProviderFallback({
    feature: feature || 'assistant',
    enabled,
    providers,
    request: provider => requestGatewayCompletion({
      endpoint: provider.endpoint,
      token,
      model: provider.model && provider.model !== 'default' ? provider.model : '',
      feature,
      messages,
      maxTokens,
      temperature,
      timeoutMs: provider.timeout_ms,
      maxRetries: provider.max_retries,
      promptVersion: AI_PROMPT_VERSION
    }),
    parse,
    fallback,
    recordUsage: usage => aiRepo.addUsage(usage).catch(() => {})
  })
}

export async function getAiReadiness() {
  try {
    const prefs = await aiRepo.ensurePreferences()
    const providers = await aiRepo.getActiveProviders()
    const usable = (providers || []).filter(provider => provider.enabled && provider.endpoint)
    return {
      enabled: Boolean(prefs?.ai_enabled),
      hasProvider: usable.length > 0,
      providerCount: usable.length,
      defaultProvider: usable[0] || null,
      reason: !prefs?.ai_enabled ? 'ai_disabled' : usable.length ? '' : 'no_provider'
    }
  } catch {
    return { enabled: false, hasProvider: false, providerCount: 0, defaultProvider: null, reason: 'storage_error' }
  }
}
