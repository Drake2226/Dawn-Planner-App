import test from 'node:test'
import assert from 'node:assert/strict'
import { runWithProviderFallback } from '../../src/utils/ai/providerRunner.js'

const providers = [
  { name: 'first', model: 'model-a' },
  { name: 'second', model: 'model-b' }
]

test('provider runner returns validated AI output from the first working provider', async () => {
  const usage = []
  const result = await runWithProviderFallback({
    feature: 'budget_insight',
    providers,
    request: async provider => ({
      text: JSON.stringify({ summary: `ok from ${provider.name}` }),
      model: provider.model,
      usage: { prompt_tokens: 10, completion_tokens: 5 },
      latencyMs: 12
    }),
    parse: text => {
      const value = JSON.parse(text)
      return value.summary ? { ok: true, value, errors: [] } : { ok: false, value: null, errors: ['missing summary'] }
    },
    fallback: { summary: 'local' },
    recordUsage: row => usage.push(row)
  })
  assert.equal(result.ok, true)
  assert.equal(result.source, 'ai')
  assert.equal(result.value.summary, 'ok from first')
  assert.equal(result.meta.usedFallback, false)
  assert.equal(result.meta.provider, 'first')
  assert.equal(result.meta.model, 'model-a')
  assert.equal(usage.length, 1)
  assert.equal(usage[0].status, 'success')
  assert.equal(usage[0].request_tokens, 10)
  assert.equal(usage[0].response_tokens, 5)
})

test('provider runner falls back to the next provider on request errors or invalid output', async () => {
  const usage = []
  const calls = []
  const result = await runWithProviderFallback({
    feature: 'daily_plan',
    providers,
    request: async provider => {
      calls.push(provider.name)
      if (provider.name === 'first') {
        const error = new Error('Gateway failed')
        error.code = 'provider_unavailable'
        throw error
      }
      return { text: '{ not valid json', model: provider.model }
    },
    parse: text => {
      try {
        return { ok: true, value: JSON.parse(text), errors: [] }
      } catch {
        return { ok: false, value: null, errors: ['Response was not valid JSON.'] }
      }
    },
    fallback: () => ({ summary: 'local fallback plan' }),
    recordUsage: row => usage.push(row)
  })
  assert.deepEqual(calls, ['first', 'second'])
  assert.equal(result.ok, true)
  assert.equal(result.source, 'local')
  assert.equal(result.value.summary, 'local fallback plan')
  assert.equal(result.meta.usedFallback, true)
  assert.equal(result.meta.errors.length, 2)
  assert.equal(result.meta.errors[0].provider, 'first')
  assert.equal(result.meta.errors[0].code, 'provider_unavailable')
  assert.equal(result.meta.errors[1].provider, 'second')
  assert.equal(result.meta.errors[1].code, 'validation_failed')
  assert.deepEqual(usage.map(row => row.status), ['error', 'error', 'fallback'])
})

test('provider runner returns local fallback when all providers throw and never throws', async () => {
  const result = await runWithProviderFallback({
    feature: 'answer',
    providers,
    request: async () => { throw new Error('network died') },
    fallback: 'local answer'
  })
  assert.equal(result.ok, true)
  assert.equal(result.source, 'local')
  assert.equal(result.value, 'local answer')
  assert.equal(result.meta.errors.length, 2)
  assert.equal(result.meta.errors[0].code, 'provider_error')
})

test('provider runner skips provider calls when AI is disabled or no provider exists', async () => {
  let called = false
  const disabled = await runWithProviderFallback({
    feature: 'answer',
    enabled: false,
    providers,
    request: async () => { called = true; return { text: '{}' } },
    fallback: 'local'
  })
  assert.equal(called, false)
  assert.equal(disabled.source, 'local')
  assert.equal(disabled.meta.reason, 'ai_disabled')
  assert.equal(disabled.value, 'local')

  const none = await runWithProviderFallback({
    feature: 'answer',
    providers: [],
    request: async () => { called = true; return { text: '{}' } },
    fallback: 'local none'
  })
  assert.equal(called, false)
  assert.equal(none.source, 'local')
  assert.equal(none.meta.reason, 'no_provider')
  assert.equal(none.value, 'local none')
})

test('usage recording failures never break the feature result', async () => {
  const result = await runWithProviderFallback({
    feature: 'answer',
    providers: [providers[0]],
    request: async () => ({ text: '{"answer":"hi"}' }),
    parse: () => ({ ok: true, value: { answer: 'hi' }, errors: [] }),
    fallback: { answer: 'local' },
    recordUsage: async () => { throw new Error('db unavailable') }
  })
  assert.equal(result.ok, true)
  assert.equal(result.source, 'ai')
  assert.equal(result.value.answer, 'hi')
})

test('default parser enables JSON validation and rejects non-JSON as fallback', async () => {
  const good = await runWithProviderFallback({
    feature: 'answer',
    providers: [providers[0]],
    request: async () => ({ text: '{"answer":"json ok"}' }),
    fallback: { answer: 'local' }
  })
  assert.equal(good.source, 'ai')
  assert.equal(good.value.answer, 'json ok')
  const bad = await runWithProviderFallback({
    feature: 'answer',
    providers: [providers[0]],
    request: async () => ({ text: 'plain prose, not JSON' }),
    fallback: { answer: 'local' }
  })
  assert.equal(bad.source, 'local')
  assert.equal(bad.value.answer, 'local')
})
