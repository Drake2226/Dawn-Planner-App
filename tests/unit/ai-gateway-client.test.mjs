import test from 'node:test'
import assert from 'node:assert/strict'
import {
  AiGatewayError,
  checkGatewayHealth,
  normalizeGatewayBaseUrl,
  requestGatewayCompletion
} from '../../src/services/ai/gatewayClient.js'

function jsonResponse(status, payload) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload
  }
}

test('gateway URL validation requires HTTPS except localhost development', () => {
  assert.equal(normalizeGatewayBaseUrl('https://ai.example.com/'), 'https://ai.example.com')
  assert.equal(normalizeGatewayBaseUrl('https://ai.example.com/v1/ai/'), 'https://ai.example.com')
  assert.equal(normalizeGatewayBaseUrl('http://localhost:8787/'), 'http://localhost:8787')
  assert.equal(normalizeGatewayBaseUrl('http://127.0.0.1:8787'), 'http://127.0.0.1:8787')
  assert.equal(normalizeGatewayBaseUrl(''), '')
  assert.throws(() => normalizeGatewayBaseUrl('http://ai.example.com'), error => error instanceof AiGatewayError && error.code === 'insecure_endpoint')
  assert.throws(() => normalizeGatewayBaseUrl('https://user:pass@ai.example.com'), error => error.code === 'invalid_endpoint')
  assert.throws(() => normalizeGatewayBaseUrl('not a url'), error => error.code === 'invalid_endpoint')
})

test('checkGatewayHealth calls /v1/ai/health with the bearer token and normalizes status', async () => {
  let seen = null
  const health = await checkGatewayHealth({
    endpoint: 'https://ai.example.com',
    token: 'secret-token',
    fetchImpl: async (url, options) => {
      seen = { url, options }
      return jsonResponse(200, { ok: true, gateway: 'dawn-ai-gateway', version: '1.0.0', provider_configured: true, provider: 'openai', model: 'gpt-4o-mini', features: ['daily_plan'] })
    }
  })
  assert.equal(seen.url, 'https://ai.example.com/v1/ai/health')
  assert.equal(seen.options.method, 'GET')
  assert.equal(seen.options.headers.Authorization, 'Bearer secret-token')
  assert.equal(health.ok, true)
  assert.equal(health.providerConfigured, true)
  assert.equal(health.provider, 'openai')
  assert.equal(health.model, 'gpt-4o-mini')
  assert.deepEqual(health.features, ['daily_plan'])
})

test('health check maps auth failures and missing endpoints', async () => {
  await assert.rejects(
    checkGatewayHealth({ endpoint: 'https://ai.example.com', fetchImpl: async () => jsonResponse(401, { ok: false }) }),
    error => error instanceof AiGatewayError && error.code === 'unauthorized' && error.status === 401 && error.retryable === false
  )
  await assert.rejects(
    checkGatewayHealth({ endpoint: '' }),
    error => error.code === 'missing_endpoint'
  )
  await assert.rejects(
    checkGatewayHealth({ endpoint: 'https://ai.example.com', fetchImpl: async () => jsonResponse(200, { ok: false, error: 'unsupported' }) }),
    error => error.code === 'gateway_unhealthy'
  )
})

test('requestGatewayCompletion posts normalized payload and maps usage fields', async () => {
  let seen = null
  const result = await requestGatewayCompletion({
    endpoint: 'https://ai.example.com/v1/ai',
    token: 'abc',
    model: 'custom-model',
    feature: 'budget_insight',
    messages: [{ role: 'system', content: 'rules' }, { role: 'user', content: 'facts' }],
    maxTokens: 1200,
    temperature: 0.1,
    promptVersion: 'dawn-ai-v1',
    fetchImpl: async (url, options) => {
      seen = { url, options }
      return jsonResponse(200, {
        ok: true,
        text: '{"summary":"ok"}',
        provider: 'openai',
        model: 'gpt-4o-mini',
        request_id: 'req-1',
        usage: { input_tokens: 33, output_tokens: 12 }
      })
    }
  })
  assert.equal(seen.url, 'https://ai.example.com/v1/ai/complete')
  assert.equal(seen.options.method, 'POST')
  assert.equal(seen.options.headers.Authorization, 'Bearer abc')
  const body = JSON.parse(seen.options.body)
  assert.equal(body.model, 'custom-model')
  assert.equal(body.feature, 'budget_insight')
  assert.equal(body.response_format.type, 'json_object')
  assert.equal(body.max_tokens, 1200)
  assert.equal(body.temperature, 0.1)
  assert.equal(body.metadata.prompt_version, 'dawn-ai-v1')
  assert.equal(body.messages.length, 2)
  assert.equal(result.text, '{"summary":"ok"}')
  assert.equal(result.provider, 'openai')
  assert.equal(result.model, 'gpt-4o-mini')
  assert.equal(result.requestId, 'req-1')
  assert.deepEqual(result.usage, { prompt_tokens: 33, completion_tokens: 12 })
  assert.equal(typeof result.latencyMs, 'number')
})

test('transient failures (5xx/429) retry and then succeed', async () => {
  let calls = 0
  const result = await requestGatewayCompletion({
    endpoint: 'https://ai.example.com',
    feature: 'answer',
    messages: [{ role: 'user', content: 'hi' }],
    maxRetries: 1,
    retryBaseMs: 0,
    fetchImpl: async () => {
      calls += 1
      if (calls === 1) return jsonResponse(503, { ok: false, error: 'down' })
      return jsonResponse(200, { ok: true, text: '{"answer":"recovered"}' })
    }
  })
  assert.equal(calls, 2)
  assert.equal(result.text, '{"answer":"recovered"}')

  let rateCalls = 0
  const rate = await requestGatewayCompletion({
    endpoint: 'https://ai.example.com',
    feature: 'answer',
    messages: [{ role: 'user', content: 'hi' }],
    maxRetries: 1,
    retryBaseMs: 0,
    fetchImpl: async () => {
      rateCalls += 1
      if (rateCalls === 1) return jsonResponse(429, {})
      return jsonResponse(200, { ok: true, content: '{"answer":"ok"}' })
    }
  })
  assert.equal(rateCalls, 2)
  assert.equal(rate.text, '{"answer":"ok"}')
})

test('auth errors and validation errors do not retry', async () => {
  let calls = 0
  await assert.rejects(
    requestGatewayCompletion({
      endpoint: 'https://ai.example.com',
      feature: 'answer',
      messages: [{ role: 'user', content: 'hi' }],
      maxRetries: 2,
      retryBaseMs: 0,
      fetchImpl: async () => {
        calls += 1
        return jsonResponse(401, { ok: false, error: 'unauthorized' })
      }
    }),
    error => error instanceof AiGatewayError && error.code === 'unauthorized' && error.retryable === false
  )
  assert.equal(calls, 1)

  calls = 0
  await assert.rejects(
    requestGatewayCompletion({
      endpoint: 'https://ai.example.com',
      feature: 'answer',
      messages: [{ role: 'user', content: 'hi' }],
      maxRetries: 2,
      retryBaseMs: 0,
      fetchImpl: async () => {
        calls += 1
        return jsonResponse(400, { ok: false })
      }
    }),
    error => error.code === 'invalid_request' && error.retryable === false
  )
  assert.equal(calls, 1)
})

test('empty provider responses and network failures fall back as retryable errors', async () => {
  let emptyCalls = 0
  await assert.rejects(
    requestGatewayCompletion({
      endpoint: 'https://ai.example.com',
      feature: 'answer',
      messages: [{ role: 'user', content: 'hi' }],
      maxRetries: 1,
      retryBaseMs: 0,
      fetchImpl: async () => {
        emptyCalls += 1
        return jsonResponse(200, { ok: true, text: '   ' })
      }
    }),
    error => error.code === 'empty_response'
  )
  assert.equal(emptyCalls, 2)

  let networkCalls = 0
  await assert.rejects(
    requestGatewayCompletion({
      endpoint: 'https://ai.example.com',
      feature: 'answer',
      messages: [{ role: 'user', content: 'hi' }],
      maxRetries: 1,
      retryBaseMs: 0,
      fetchImpl: async () => {
        networkCalls += 1
        throw new Error('offline')
      }
    }),
    error => error.code === 'network_error' && error.retryable === true
  )
  assert.equal(networkCalls, 2)
})

test('gateway requests omit Authorization when no token is configured and reject missing endpoint', async () => {
  let headers = null
  await requestGatewayCompletion({
    endpoint: 'http://localhost:8787',
    feature: 'answer',
    messages: [{ role: 'user', content: 'hi' }],
    fetchImpl: async (_url, options) => {
      headers = options.headers
      return jsonResponse(200, { ok: true, output_text: '{"answer":"local dev"}' })
    }
  })
  assert.equal(headers.Authorization, undefined)
  await assert.rejects(
    requestGatewayCompletion({ endpoint: '', messages: [{ role: 'user', content: 'x' }] }),
    error => error.code === 'missing_endpoint'
  )
})
