import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const serverPath = path.resolve(__dirname, '../../server/ai-gateway/server.mjs')

function waitForListening(child, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    let buffer = ''
    const timer = setTimeout(() => {
      reject(new Error(`gateway did not start in time: ${buffer}`))
    }, timeoutMs)
    const onData = chunk => {
      buffer += String(chunk)
      if (buffer.includes('Dawn AI gateway listening')) {
        clearTimeout(timer)
        cleanup()
        resolve(buffer)
      }
    }
    const onExit = code => {
      clearTimeout(timer)
      cleanup()
      reject(new Error(`gateway exited early with code ${code}: ${buffer}`))
    }
    function cleanup() {
      child.stdout.off('data', onData)
      child.stderr.off('data', onErr)
      child.off('exit', onExit)
    }
    const onErr = chunk => { buffer += String(chunk) }
    child.stdout.on('data', onData)
    child.stderr.on('data', onErr)
    child.on('exit', onExit)
  })
}

function stopChild(child) {
  return new Promise(resolve => {
    if (child.exitCode !== null || child.killed) return resolve()
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL') } catch { /* ignore */ }
      resolve()
    }, 3000)
    child.once('exit', () => {
      clearTimeout(timer)
      resolve()
    })
    try { child.kill() } catch {
      clearTimeout(timer)
      resolve()
    }
  })
}

test('reference gateway mock mode exposes health and completion endpoints without live providers', async () => {
  const port = 18000 + Math.floor(Math.random() * 20000)
  const child = spawn(process.execPath, [serverPath], {
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      DAWN_AI_PROVIDER: 'mock',
      DAWN_AI_GATEWAY_TOKEN: 'test-gateway-token',
      DAWN_AI_ALLOWED_ORIGIN: '*'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  })
  try {
    await waitForListening(child)
    const base = `http://127.0.0.1:${port}`

    const health = await fetch(`${base}/v1/ai/health`)
    assert.equal(health.status, 200)
    const healthBody = await health.json()
    assert.equal(healthBody.ok, true)
    assert.equal(healthBody.gateway, 'dawn-ai-gateway')
    assert.equal(healthBody.provider, 'mock')
    assert.equal(healthBody.mode, 'mock')
    assert.equal(healthBody.provider_configured, false)
    assert.ok(healthBody.features.includes('daily_plan'))

    const unauthorized = await fetch(`${base}/v1/ai/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ feature: 'answer', messages: [{ role: 'user', content: 'hi' }] })
    })
    assert.equal(unauthorized.status, 401)

    const completion = await fetch(`${base}/v1/ai/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer test-gateway-token' },
      body: JSON.stringify({ feature: 'answer', messages: [{ role: 'user', content: 'hi' }], max_tokens: 100 })
    })
    assert.equal(completion.status, 200)
    const body = await completion.json()
    assert.equal(body.ok, true)
    assert.equal(body.provider, 'mock')
    assert.equal(body.mock, true)
    const parsed = JSON.parse(body.text)
    assert.match(parsed.answer, /Mock gateway response/)
    assert.match(parsed.answer, /no live AI provider/i)

    const journalCompletion = await fetch(`${base}/v1/ai/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer test-gateway-token' },
      body: JSON.stringify({ feature: 'journal_insight', messages: [{ role: 'user', content: 'included' }] })
    })
    const journalBody = await journalCompletion.json()
    const journalParsed = JSON.parse(journalBody.text)
    assert.deepEqual(journalParsed.themes, [])
    assert.match(journalParsed.summary, /Mock gateway response/)

    const badJson = await fetch(`${base}/v1/ai/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer test-gateway-token' },
      body: '{ broken json'
    })
    assert.equal(badJson.status, 400)
    const badBody = await badJson.json()
    assert.equal(badBody.ok, false)

    const missing = await fetch(`${base}/v1/ai/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer test-gateway-token' },
      body: JSON.stringify({ feature: 'answer', messages: [] })
    })
    assert.equal(missing.status, 400)

    const notFound = await fetch(`${base}/nope`)
    assert.equal(notFound.status, 404)
  } finally {
    await stopChild(child)
  }
})
