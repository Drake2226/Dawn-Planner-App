// Dawn AI settings, provider metadata, encrypted gateway token and status.
// Provider API keys never enter this app: only the optional gateway access
// token is stored, encrypted in Preferences, and never written to SQLite.
import { Preferences } from '@capacitor/preferences'
import * as aiRepo from 'src/database/repositories/aiRepository'
import { encryptSecret, decryptSecret } from 'src/services/calendar/tokenVault'
import { cancelRecord, scheduleNotification } from 'src/services/NotificationService'
import { normalizeGatewayBaseUrl, checkGatewayHealth } from './gatewayClient'

const TOKEN_STORAGE_KEY = 'dawn.ai.gatewayToken.v1'
let sessionToken = ''

async function readEncryptedToken() {
  if (sessionToken) return sessionToken
  try {
    const stored = await Preferences.get({ key: TOKEN_STORAGE_KEY })
    if (!stored?.value) return ''
    const value = await decryptSecret(stored.value)
    return value || ''
  } catch {
    return ''
  }
}

export async function setGatewayToken(token) {
  const clean = String(token || '').trim()
  sessionToken = clean
  if (!clean) {
    try {
      await Preferences.remove({ key: TOKEN_STORAGE_KEY })
    } catch {
      // In-memory only.
    }
    return { stored: false, encrypted: false }
  }
  let encrypted = ''
  try {
    encrypted = await encryptSecret(clean)
  } catch {
    encrypted = ''
  }
  const encryptedAtRest = typeof encrypted === 'string' && encrypted.startsWith('vault:v1:')
  if (encryptedAtRest) {
    try {
      await Preferences.set({ key: TOKEN_STORAGE_KEY, value: encrypted })
      return { stored: true, encrypted: true }
    } catch {
      return { stored: false, encrypted: true }
    }
  }
  // Never persist a plaintext token. It stays for this session only.
  return { stored: false, encrypted: false }
}

export async function getGatewayToken() {
  return readEncryptedToken()
}

export async function clearGatewayToken() {
  sessionToken = ''
  try {
    await Preferences.remove({ key: TOKEN_STORAGE_KEY })
  } catch {
    // Ignore storage errors.
  }
}

export async function hasStoredGatewayToken() {
  try {
    const stored = await Preferences.get({ key: TOKEN_STORAGE_KEY })
    return Boolean(stored?.value)
  } catch {
    return Boolean(sessionToken)
  }
}

// ---------- Preferences ----------

function applyConsentInvariants(current, patch) {
  const next = { ...current, ...patch }
  if (patch.share_journal === false) {
    next.journal_analysis_enabled = false
    next.journal_emotion_analysis_enabled = false
  }
  if (patch.journal_emotion_analysis_enabled === true) {
    next.journal_analysis_enabled = true
  }
  if (patch.journal_analysis_enabled === true) {
    next.share_journal = true
  }
  if (next.journal_analysis_enabled && next.share_journal !== false) {
    next.share_journal = true
  }
  if (!next.journal_analysis_enabled) {
    next.journal_emotion_analysis_enabled = false
  }
  return next
}

export async function getAiPreferences() {
  const prefs = await aiRepo.ensurePreferences()
  return prefs
}

export async function updateAiPreferences(patch = {}) {
  const current = await aiRepo.ensurePreferences()
  const next = applyConsentInvariants(current, patch)
  const cleanPatch = {}
  for (const key of Object.keys(patch)) {
    if (next[key] !== undefined) cleanPatch[key] = next[key]
  }
  // Include implied changes (e.g. enabling emotion consent enables analysis).
  for (const key of ['journal_analysis_enabled', 'journal_emotion_analysis_enabled', 'share_journal']) {
    if (next[key] !== current[key]) cleanPatch[key] = next[key]
  }
  const saved = await aiRepo.updatePreferences(cleanPatch)
  // Withdrawing journal or emotion/theme consent invalidates insights that may
  // have been produced under the previous consent.
  const revokedJournal = current.journal_analysis_enabled && !next.journal_analysis_enabled
  const revokedEmotion = current.journal_emotion_analysis_enabled && !next.journal_emotion_analysis_enabled
  if (revokedJournal || revokedEmotion) {
    await aiRepo.deleteInsightsByFeature('journal').catch(() => {})
    await aiRepo.deleteRecommendationsByFeature('journal').catch(() => {})
  }
  if (['notify_morning_plan', 'notify_evening_review', 'morning_plan_time', 'evening_review_time', 'ai_enabled'].some(key => key in patch)) {
    try {
      await syncAiReminders()
    } catch {
      // Reminders are best-effort and never block saving settings.
    }
  }
  return saved
}

export async function syncAiReminders() {
  const prefs = await aiRepo.ensurePreferences()
  const active = prefs.ai_enabled
  const morningId = 'dawn-ai-morning-plan'
  const eveningId = 'dawn-ai-evening-review'
  if (active && prefs.notify_morning_plan && prefs.morning_plan_time) {
    await scheduleNotification({
      module: 'ai',
      recordId: morningId,
      title: 'Dawn AI · Daily plan ready',
      body: 'Open Dawn AI to review your priorities and plan for today.',
      at: `1970-01-01T${String(prefs.morning_plan_time).slice(0, 5)}`,
      repeatRule: 'daily',
      requestPermission: true
    })
  } else {
    await cancelRecord('ai', morningId)
  }
  if (active && prefs.notify_evening_review && prefs.evening_review_time) {
    await scheduleNotification({
      module: 'ai',
      recordId: eveningId,
      title: 'Dawn AI · Evening review',
      body: 'Take a moment to review today and prepare tomorrow.',
      at: `1970-01-01T${String(prefs.evening_review_time).slice(0, 5)}`,
      repeatRule: 'daily',
      requestPermission: true
    })
  } else {
    await cancelRecord('ai', eveningId)
  }
  return { synced: true }
}

// ---------- Providers ----------

export async function listAiProviders() {
  return aiRepo.listProviders()
}

export async function saveAiProvider(form = {}, { id = null } = {}) {
  const name = String(form.name || '').trim() || 'Dawn AI Gateway'
  const endpoint = String(form.endpoint || '').trim()
  if (endpoint) normalizeGatewayBaseUrl(endpoint)
  const model = String(form.model || 'default').trim() || 'default'
  const capabilities = form.capabilities && typeof form.capabilities === 'object'
    ? form.capabilities
    : { structured: true }
  const payload = {
    name,
    provider_type: 'gateway',
    endpoint,
    model,
    capabilities,
    enabled: Boolean(form.enabled),
    is_default: Boolean(form.is_default),
    priority: Math.max(0, Math.round(Number(form.priority) || 0)),
    timeout_ms: Math.max(3000, Math.min(120000, Math.round(Number(form.timeout_ms) || 20000))),
    max_retries: Math.max(0, Math.min(3, Math.round(Number(form.max_retries ?? 1))))
  }
  if (payload.enabled && !endpoint) throw new Error('Add a gateway URL before enabling this provider.')
  const existing = await aiRepo.listProviders()
  const hasUsableDefault = existing.some(item =>
    item.is_default && item.enabled && item.endpoint && Number(item.id) !== Number(id || 0)
  )
  if (id) {
    const target = existing.find(item => Number(item.id) === Number(id))
    if (!target) throw new Error('Provider not found.')
    // Enabling the first usable gateway makes it the default automatically.
    if (payload.enabled && endpoint && !hasUsableDefault && !target.is_default) payload.is_default = true
    if (target.is_default) payload.is_default = true
    return aiRepo.updateProvider(id, payload)
  }
  // The first provider, or the first usable one when none is active, becomes default.
  if (!existing.length || (payload.enabled && endpoint && !hasUsableDefault)) payload.is_default = true
  return aiRepo.createProvider(payload)
}

export async function deleteAiProvider(id) {
  const providers = await aiRepo.listProviders()
  const target = providers.find(item => Number(item.id) === Number(id))
  await aiRepo.deleteProvider(id)
  if (target?.is_default) {
    const remaining = (await aiRepo.listProviders()).filter(item => item.enabled)
    if (remaining.length) await aiRepo.setDefaultProvider(remaining[0].id)
  }
}

export async function setDefaultAiProvider(id) {
  const provider = await aiRepo.getProvider(id)
  if (!provider) throw new Error('Provider not found.')
  if (!provider.endpoint) throw new Error('Add a gateway URL before making this provider the default.')
  await aiRepo.updateProvider(id, { enabled: true })
  await aiRepo.setDefaultProvider(id)
  return aiRepo.getProvider(id)
}

export async function testAiProvider(id) {
  const provider = await aiRepo.getProvider(id)
  if (!provider) throw new Error('Provider not found.')
  if (!provider.endpoint) {
    await aiRepo.markProviderTested(id, { status: 'error', error: 'No gateway URL configured.' })
    return { ok: false, message: 'Add a gateway URL first.' }
  }
  try {
    const token = await readEncryptedToken()
    const health = await checkGatewayHealth({
      endpoint: provider.endpoint,
      token,
      timeoutMs: provider.timeout_ms
    })
    await aiRepo.markProviderTested(id, { status: 'ok', error: '' })
    const detail = health.providerConfigured
      ? `Connected to ${health.gateway}${health.provider || health.model ? ` · ${[health.provider, health.model].filter(Boolean).join(' / ')}` : ''}.`
      : `Connected to ${health.gateway}, but the gateway has no provider configured yet. Add provider credentials to the gateway environment.`
    return { ok: true, message: detail, health }
  } catch (error) {
    const message = String(error?.message || 'Could not reach the gateway.').slice(0, 300)
    await aiRepo.markProviderTested(id, { status: 'error', error: message })
    return { ok: false, message }
  }
}

export async function getAiStatus() {
  const [prefs, providers, usage] = await Promise.all([
    aiRepo.ensurePreferences(),
    aiRepo.listProviders(),
    aiRepo.getUsageSummary().catch(() => ({ requests: 0, success: 0, failures: 0, fallbacks: 0, request_tokens: 0, response_tokens: 0, avg_latency_ms: 0 }))
  ])
  const usable = providers.filter(provider => provider.enabled && provider.endpoint)
  return {
    preferences: prefs,
    providers,
    usableProviders: usable.length,
    hasUsableProvider: usable.length > 0,
    defaultProvider: usable.find(provider => provider.is_default) || usable[0] || null,
    usage,
    tokenStored: await hasStoredGatewayToken()
  }
}

export async function getAiUsage() {
  try {
    return await aiRepo.listUsage(50)
  } catch {
    return []
  }
}

export async function clearAiUsage() {
  await aiRepo.clearUsage()
}

export async function deleteAllAiGeneratedData() {
  await aiRepo.deleteAllAiGeneratedData()
}
