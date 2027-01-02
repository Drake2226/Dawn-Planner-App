#!/usr/bin/env node
// Dawn AI reference gateway. Provider API keys live ONLY in this server's
// environment; the Dawn Planner app never receives or stores them. Requests
// and prompts are not logged. Run with Node 18+.
//
// Environment:
//   PORT                       default 8787
//   DAWN_AI_GATEWAY_TOKEN      optional Bearer token required from the app
//   DAWN_AI_PROVIDER           mock | openai | anthropic | gemini (default mock)
//   DAWN_AI_ALLOWED_ORIGIN     CORS origin (default *)
//   OPENAI_API_KEY, OPENAI_BASE_URL (default https://api.openai.com/v1), OPENAI_MODEL
//   ANTHROPIC_API_KEY, ANTHROPIC_BASE_URL, ANTHROPIC_MODEL
//   GEMINI_API_KEY, GEMINI_BASE_URL, GEMINI_MODEL
//   DAWN_AI_MOCK_MODEL         model label shown in mock mode (default mock-local)
import http from 'node:http'
import { timingSafeEqual } from 'node:crypto'
import { createGroceryGateway } from './grocery.mjs'

const VERSION = '1.0.0'
const GATEWAY_NAME = 'dawn-ai-gateway'
const PORT = Number(process.env.PORT || 8787)
const HOST = process.env.HOST || '0.0.0.0'
const GATEWAY_TOKEN = String(process.env.DAWN_AI_GATEWAY_TOKEN || '').trim()
const ALLOWED_ORIGIN = String(process.env.DAWN_AI_ALLOWED_ORIGIN || '*').trim() || '*'
const MAX_BODY_BYTES = 256 * 1024
const groceryGateway = createGroceryGateway()

function safeEqual(a, b) {
  const left = Buffer.from(String(a || ''))
  const right = Buffer.from(String(b || ''))
  if (left.length !== right.length) return false
  return timingSafeEqual(left, right)
}

function providerConfig() {
  const requested = String(process.env.DAWN_AI_PROVIDER || 'mock').trim().toLowerCase()
  if (requested === 'openai' && process.env.OPENAI_API_KEY) {
    return {
      name: 'openai',
      model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
      apiKey: process.env.OPENAI_API_KEY,
      baseUrl: String(process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '')
    }
  }
  if (requested === 'anthropic' && process.env.ANTHROPIC_API_KEY) {
    return {
      name: 'anthropic',
      model: process.env.ANTHROPIC_MODEL || 'claude-3-5-haiku-latest',
      apiKey: process.env.ANTHROPIC_API_KEY,
      baseUrl: String(process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com').replace(/\/+$/, '')
    }
  }
  if (requested === 'gemini' && process.env.GEMINI_API_KEY) {
    return {
      name: 'gemini',
      model: process.env.GEMINI_MODEL || 'gemini-2.0-flash',
      apiKey: process.env.GEMINI_API_KEY,
      baseUrl: String(process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com').replace(/\/+$/, '')
    }
  }
  // Mock mode is deterministic and makes no external request. It exists for
  // local development and transport tests; it is not a live AI provider.
  return {
    name: 'mock',
    model: process.env.DAWN_AI_MOCK_MODEL || 'mock-local',
    apiKey: '',
    baseUrl: ''
  }
}

function mockTextFor(feature) {
  // Test/development responses only. They clearly state that no provider was called.
  const marker = 'Mock gateway response — no live AI provider was called.'
  if (feature === 'daily_plan') {
    return JSON.stringify({ summary: marker, priorities: [], schedule: [], postponed: [], warnings: ['Mock gateway mode: review items locally.'] })
  }
  if (feature === 'budget_insight' || feature === 'habit_insight') {
    return JSON.stringify({ summary: marker, points: [], recommendations: [] })
  }
  if (feature === 'journal_insight') {
    return JSON.stringify({ summary: marker, observations: [], themes: [], questions: [], support_suggestion: '' })
  }
  if (feature === 'weekly_review') {
    return JSON.stringify({ summary: marker, highlights: [], challenges: [], suggestions: [], focus_next_week: [], reflection_questions: [] })
  }
  if (feature === 'control_action') {
    return JSON.stringify({ action_type: 'none', clarification: 'Mock gateway mode cannot build actions; common commands are handled by the local parser.' })
  }
  return JSON.stringify({ answer: marker, basis: 'mock gateway (no provider data)', is_estimate: false, points: [] })
}

function normalizeMessages(messages) {
  if (!Array.isArray(messages) || !messages.length) return null
  return messages.slice(0, 30).map(message => ({
    role: ['system', 'user', 'assistant'].includes(message?.role) ? message.role : 'user',
    content: String(message?.content ?? '').slice(0, 24000)
  }))
}

async function callOpenAi(provider, body) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 60000)
  try {
    const response = await fetch(`${provider.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${provider.apiKey}` },
      body: JSON.stringify({
        model: body.model && body.model !== 'default' ? body.model : provider.model,
        messages: body.messages,
        max_tokens: body.max_tokens || 1600,
        temperature: body.temperature ?? 0.2,
        response_format: body.response_format || { type: 'json_object' }
      }),
      signal: controller.signal
    })
    const payload = await response.json().catch(() => null)
    if (!response.ok) throw new Error(`upstream_${response.status}`)
    const text = payload?.choices?.[0]?.message?.content
    if (typeof text !== 'string') throw new Error('upstream_empty_response')
    return {
      text,
      provider: 'openai',
      model: payload.model || provider.model,
      usage: {
        prompt_tokens: Number(payload?.usage?.prompt_tokens) || 0,
        completion_tokens: Number(payload?.usage?.completion_tokens) || 0
      }
    }
  } finally {
    clearTimeout(timer)
  }
}

async function callAnthropic(provider, body) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 60000)
  try {
    const system = body.messages.filter(message => message.role === 'system').map(message => message.content).join('\n\n')
    const messages = body.messages
      .filter(message => message.role !== 'system')
      .map(message => ({ role: message.role === 'assistant' ? 'assistant' : 'user', content: message.content }))
    if (!messages.length) messages.push({ role: 'user', content: 'Return an empty JSON object for: ' + (body.feature || 'assistant') })
    const response = await fetch(`${provider.baseUrl}/v1/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': provider.apiKey,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: body.model && body.model !== 'default' ? body.model : provider.model,
        max_tokens: body.max_tokens || 1600,
        temperature: body.temperature ?? 0.2,
        system: system || undefined,
        messages
      }),
      signal: controller.signal
    })
    const payload = await response.json().catch(() => null)
    if (!response.ok) throw new Error(`upstream_${response.status}`)
    const text = (payload?.content || []).filter(block => block?.type === 'text').map(block => block.text).join('')
    if (!text) throw new Error('upstream_empty_response')
    return {
      text,
      provider: 'anthropic',
      model: payload.model || provider.model,
      usage: {
        prompt_tokens: Number(payload?.usage?.input_tokens) || 0,
        completion_tokens: Number(payload?.usage?.output_tokens) || 0
      }
    }
  } finally {
    clearTimeout(timer)
  }
}

async function callGemini(provider, body) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 60000)
  try {
    const model = body.model && body.model !== 'default' ? body.model : provider.model
    const system = body.messages.filter(message => message.role === 'system').map(message => message.content).join('\n\n')
    const contents = body.messages
      .filter(message => message.role !== 'system')
      .map(message => ({ role: message.role === 'assistant' ? 'model' : 'user', parts: [{ text: message.content }] }))
    if (!contents.length) contents.push({ role: 'user', parts: [{ text: `Return JSON for ${body.feature || 'assistant'}` }] })
    const response = await fetch(`${provider.baseUrl}/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(provider.apiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: system ? { parts: [{ text: system }] } : undefined,
        contents,
        generationConfig: {
          temperature: body.temperature ?? 0.2,
          maxOutputTokens: body.max_tokens || 1600,
          responseMimeType: 'application/json'
        }
      }),
      signal: controller.signal
    })
    const payload = await response.json().catch(() => null)
    if (!response.ok) throw new Error(`upstream_${response.status}`)
    const text = (payload?.candidates?.[0]?.content?.parts || []).map(part => part.text || '').join('')
    if (!text) throw new Error('upstream_empty_response')
    const usage = payload?.usageMetadata || {}
    return {
      text,
      provider: 'gemini',
      model,
      usage: {
        prompt_tokens: Number(usage.promptTokenCount) || 0,
        completion_tokens: Number(usage.candidatesTokenCount) || 0
      }
    }
  } finally {
    clearTimeout(timer)
  }
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Access-Control-Allow-Origin': ALLOWED_ORIGIN
  })
  res.end(body)
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', chunk => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('payload_too_large'), { status: 413 }))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (!chunks.length) return resolve({})
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('invalid_json')
        resolve(parsed)
      } catch {
        reject(Object.assign(new Error('invalid_json'), { status: 400 }))
      }
    })
    req.on('error', () => reject(Object.assign(new Error('read_failed'), { status: 400 })))
  })
}

function authorized(req) {
  if (!GATEWAY_TOKEN) return true
  const header = String(req.headers.authorization || '')
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : ''
  return Boolean(token) && safeEqual(token, GATEWAY_TOKEN)
}

const server = http.createServer(async (req, res) => {
  const startedAt = Date.now()
  const url = new URL(req.url || '/', 'http://localhost')
  const method = String(req.method || 'GET').toUpperCase()
  let status = 500
  let featureLabel = ''

  function finish(code, payload) {
    status = code
    sendJson(res, code, payload)
  }

  try {
    if (method === 'OPTIONS') {
      status = 204
      res.writeHead(204, {
        'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type',
        'Access-Control-Max-Age': '600'
      })
      res.end()
      return
    }
    if (url.pathname === '/v1/ai/health' && method === 'GET') {
      const provider = providerConfig()
      return finish(200, {
        ok: true,
        gateway: GATEWAY_NAME,
        version: VERSION,
        provider_configured: provider.name !== 'mock',
        provider: provider.name,
        model: provider.model,
        mode: provider.name === 'mock' ? 'mock' : 'live',
        features: ['daily_plan', 'budget_insight', 'habit_insight', 'journal_insight', 'weekly_review', 'answer', 'control_action'],
        grocery_gateway: true
      })
    }
    if (url.pathname.startsWith('/v1/grocery/')) {
      if (!authorized(req)) return finish(401, { ok: false, error: 'unauthorized' })
      const body = method === 'GET' ? null : await readJson(req)
      featureLabel = `grocery:${url.pathname.split('/').slice(-2).join('/')}`.slice(0, 40)
      const result = await groceryGateway.handle({
        method,
        pathname: url.pathname,
        searchParams: url.searchParams,
        body
      })
      return finish(result.status, result.payload)
    }
    if (url.pathname === '/v1/ai/complete' && method === 'POST') {
      if (!authorized(req)) return finish(401, { ok: false, error: 'unauthorized' })
      const body = await readJson(req)
      featureLabel = String(body.feature || 'assistant').slice(0, 40)
      const messages = normalizeMessages(body.messages)
      if (!messages) return finish(400, { ok: false, error: 'messages_required' })
      if (messages.reduce((sum, message) => sum + message.content.length, 0) > 200000) {
        return finish(413, { ok: false, error: 'request_too_large' })
      }
      const provider = providerConfig()
      if (provider.name === 'mock') {
        return finish(200, {
          ok: true,
          text: mockTextFor(featureLabel),
          provider: 'mock',
          model: provider.model,
          usage: { prompt_tokens: 0, completion_tokens: 0 },
          mock: true
        })
      }
      let result
      if (provider.name === 'openai') result = await callOpenAi(provider, { ...body, messages })
      else if (provider.name === 'anthropic') result = await callAnthropic(provider, { ...body, messages })
      else result = await callGemini(provider, { ...body, messages })
      return finish(200, { ok: true, ...result })
    }
    return finish(404, { ok: false, error: 'not_found' })
  } catch (error) {
    const code = error?.status === 413 ? 413 : error?.status === 400 ? 400 : 502
    // Never include upstream bodies, request content or secrets in errors/logs.
    const errorCode = String(error?.message || 'gateway_error').startsWith('upstream_') ? 'provider_error' : (code === 413 ? 'payload_too_large' : code === 400 ? 'bad_request' : 'gateway_error')
    return finish(code, { ok: false, error: errorCode })
  } finally {
    // Metadata-only request log: no bodies, prompts, tokens or keys.
    const line = JSON.stringify({ at: new Date().toISOString(), method, path: url.pathname, status, ms: Date.now() - startedAt, feature: featureLabel || undefined })
    process.stdout.write(`${line}\n`)
  }
})

server.listen(PORT, HOST, () => {
  const provider = providerConfig()
  process.stdout.write(`${JSON.stringify({
    message: 'Dawn AI gateway listening',
    gateway: GATEWAY_NAME,
    version: VERSION,
    port: PORT,
    provider: provider.name,
    model: provider.model,
    mode: provider.name === 'mock' ? 'mock (development only)' : 'live',
    token_required: Boolean(GATEWAY_TOKEN)
  })}\n`)
})
