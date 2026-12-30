import * as budgetRepo from 'src/database/repositories/budgetRepository'
import { piniaInstance } from 'src/stores'
import { useUiStore } from 'src/stores/ui'
import { useSettingsStore } from 'src/stores/settings'
import { isValidISO, todayISO } from 'src/utils/dates'
import { EXPENSE_CATEGORIES, categoryMeta } from 'src/utils/budgetCategories'
import { summarizeBenchmarks } from 'src/utils/recommendationEngine'
import { BENCHMARK_CSV_MAX_ROWS, parseBenchmarkCsv } from 'src/utils/benchmarkCsv'
import {
  buildOpenFoodFactsUrl,
  buildOpenPricesUrl,
  buildPsaOpenstatQuery,
  connectorFor,
  isValidBarcode,
  normalizeBarcode,
  normalizeOpenFoodFactsProduct,
  normalizeOpenPricesItems,
  normalizePsaOpenstatCpi,
  OPEN_FOOD_FACTS_SOURCE_KEY,
  OPEN_FOOD_FACTS_TEST_BARCODE,
  OPEN_PRICES_DEFAULT_SIZE,
  OPEN_PRICES_SOURCE_KEY,
  PSA_OPENSTAT_SOURCE_KEY,
  PSA_OPENSTAT_TABLE_URL,
  psaOpenstatLocations,
  psaOpenstatSelection,
  resolvePsaOpenstatLocation
} from 'src/utils/connectors'

const NETWORK_TIMEOUT_MS = 20000
const OPEN_FOOD_FACTS_TIMEOUT_MS = 15000
const CUSTOM_SOURCE_PREFIX = 'custom'

function uiRef() {
  return useUiStore(piniaInstance)
}

// The user's saved reference location. Reference data is pulled for this area
// only; it is stored on the device with the other settings.
function referenceLocation() {
  const settings = piniaInstance ? useSettingsStore(piniaInstance) : null
  const location = settings?.location
  if (location && typeof location === 'object' && String(location.label || '').trim()) {
    const label = String(location.label).trim()
    return {
      code: String(location.code || '0'),
      label,
      name: String(location.name || label).trim()
    }
  }
  return { code: '0', label: 'Philippines', name: 'Philippines' }
}

function safeParse(text, fallback) {
  try {
    return JSON.parse(text) ?? fallback
  } catch {
    return fallback
  }
}

function round2(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100
}

function cleanFileName(name) {
  return String(name || '').split(/[\\/]/).pop().replace(/[\u0000-\u001f]/g, '').trim().slice(0, 120)
}

function slugifySourceName(name) {
  const slug = String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
  return slug || 'source'
}

function validateSourceUrl(value) {
  const url = String(value || '').trim()
  if (!url) return ''
  if (url.length > 500 || !/^https?:\/\/\S+$/i.test(url)) {
    throw new Error('Source URL must start with http:// or https://.')
  }
  return url
}

function summarizeSkipped(skipped = []) {
  const counts = new Map()
  for (const entry of skipped) counts.set(entry.reason, (counts.get(entry.reason) || 0) + 1)
  return [...counts.entries()].map(([reason, count]) => `${reason} (${count})`).join(', ')
}

// ---------- Integrations ----------

export async function listIntegrations() {
  const [sources, logs] = await Promise.all([
    budgetRepo.listIntegrationSources(),
    budgetRepo.listSyncLogs({ limit: 100 })
  ])
  const lastLogBySource = new Map()
  for (const log of logs) {
    if (!lastLogBySource.has(log.source_key)) lastLogBySource.set(log.source_key, log)
  }
  const mapped = sources.map(source => {
    const log = lastLogBySource.get(source.key) || null
    const config = safeParse(source.config, {})
    const connector = connectorFor(source.key)
    return {
      ...source,
      config,
      connector,
      mode: config.mode || connector?.mode || '',
      auth_required: Boolean(source.auth_required),
      configured: Boolean(config.configured),
      last_sync: log
        ? { status: log.status, records: log.records, message: log.message, finished_at: log.finished_at }
        : null,
      freshness: source.last_synced_at ? 'synced' : 'never'
    }
  })
  return {
    sources: mapped,
    connectedCount: mapped.filter(item => item.status === 'connected').length,
    pendingCount: mapped.filter(item => item.status === 'pending').length,
    errorCount: mapped.filter(item => item.status === 'error').length,
    lastSyncAt: mapped.reduce((latest, item) => (item.last_synced_at && (!latest || item.last_synced_at > latest) ? item.last_synced_at : latest), null)
  }
}

export async function getSourceStatus(key) {
  const source = await budgetRepo.getIntegrationSource(key)
  if (!source) throw new Error('Integration not found.')
  const logs = await budgetRepo.listSyncLogs({ sourceKey: key, limit: 10 })
  return { source, logs }
}

function recordSyncFailure(sourceKey, message, startedAt) {
  const finishedAt = new Date().toISOString()
  return (async () => {
    try {
      await budgetRepo.createSyncLog({
        source_key: sourceKey,
        status: 'error',
        records: 0,
        message,
        started_at: startedAt,
        finished_at: finishedAt
      })
      await budgetRepo.updateIntegrationSource(sourceKey, { status: 'error', last_error: message })
    } catch (logError) {
      console.warn('[Dawn Planner] Could not record sync failure:', logError)
    }
    uiRef().bump()
  })()
}

async function fetchJson(url, { timeoutMs = NETWORK_TIMEOUT_MS, method = 'GET', body, contentType = '' } = {}) {
  if (typeof fetch !== 'function') throw new Error('Network requests are not available on this device.')
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    let response
    try {
      // Only CORS-safelisted headers (Accept and plain text bodies) are used so
      // the request avoids a preflight check.
      const headers = { Accept: 'application/json' }
      const init = {
        method,
        headers,
        signal: controller.signal,
        cache: 'no-store'
      }
      if (body !== undefined) {
        init.body = body
        headers['Content-Type'] = contentType || 'text/plain'
      }
      response = await fetch(url, init)
    } catch (error) {
      if (error?.name === 'AbortError') {
        throw new Error('The request timed out. Check your connection and try again.')
      }
      throw new Error('Could not reach the service. Check your internet connection and try again.')
    }
    if (response.status === 429) {
      throw new Error('The service is rate limiting requests right now. Please wait a moment and try again.')
    }
    if (!response.ok) {
      const error = new Error(`The service responded with HTTP ${response.status}.`)
      error.status = response.status
      throw error
    }
    try {
      return await response.json()
    } catch (error) {
      if (error?.name === 'AbortError') {
        throw new Error('The request timed out. Check your connection and try again.')
      }
      throw new Error('The service returned an unexpected response.')
    }
  } finally {
    clearTimeout(timer)
  }
}

// ---------- Benchmarks ----------

export async function listBenchmarks(category = '', today = todayISO()) {
  const rows = await budgetRepo.listBenchmarks({ category })
  return summarizeBenchmarks(rows, { today }).map(item => ({
    ...item,
    categoryMeta: categoryMeta(item.category)
  }))
}

async function upsertBenchmarkRows(rows = [], source = {}) {
  const sourceKey = String(source.source_key || '').trim()
  const sourceName = String(source.source_name || '').trim()
  if (!sourceKey || !sourceName) throw new Error('Benchmark source is required.')
  let imported = 0
  const failures = []
  for (const [index, row] of rows.entries()) {
    try {
      const category = EXPENSE_CATEGORIES.includes(row?.category) ? row.category : null
      if (!category) throw new Error('Unknown category')
      const value = Number(row?.value)
      if (!Number.isFinite(value) || value < 0) throw new Error('Invalid value')
      const period = String(row?.period || '').trim()
      if (!period) throw new Error('Missing period')
      const observedAt = String(row?.observed_at || '').trim().slice(0, 10)
      await budgetRepo.upsertBenchmark({
        category,
        item: String(row?.item || '').trim(),
        region: String(row?.region || '').trim(),
        period,
        value: round2(value),
        unit: String(row?.unit || '').trim(),
        source_key: sourceKey,
        source_name: sourceName,
        source_url: String(row?.source_url || source.source_url || '').trim(),
        observed_at: isValidISO(observedAt) ? observedAt : null
      })
      imported += 1
    } catch (error) {
      failures.push(`Row ${index + 1}: ${error.message}`)
    }
  }
  return { imported, failed: failures.length, failures }
}

export async function importBenchmarks(rows = [], source = {}) {
  if (!Array.isArray(rows) || !rows.length) throw new Error('No benchmark rows to import.')
  const sourceKey = String(source.source_key || '').trim()
  const sourceName = String(source.source_name || '').trim()
  if (!sourceKey || !sourceName) throw new Error('Benchmark source is required.')
  const startedAt = new Date().toISOString()
  const result = await upsertBenchmarkRows(rows, source)
  const status = result.failed === 0 ? 'success' : result.imported > 0 ? 'partial' : 'error'
  const message = result.failed
    ? `${result.imported} imported; ${result.failed} failed: ${result.failures.slice(0, 5).join('; ')}`
    : `Imported ${result.imported} benchmark row(s).`
  await budgetRepo.createSyncLog({
    source_key: sourceKey,
    status,
    records: result.imported,
    message,
    started_at: startedAt,
    finished_at: new Date().toISOString()
  })
  uiRef().bump()
  return result
}

export async function importCsvBenchmarks({
  csvText = '',
  sourceKey = '',
  sourceName = '',
  custom = false,
  sourceUrl = '',
  fileName = ''
} = {}) {
  const text = String(csvText ?? '')
  if (!text.trim()) throw new Error('Choose a CSV file with benchmark rows first.')
  const parsed = parseBenchmarkCsv(text, { maxRows: BENCHMARK_CSV_MAX_ROWS })
  if (parsed.errors.length) {
    const first = parsed.errors[0]
    const more = parsed.errors.length > 1 ? ` (+${parsed.errors.length - 1} more)` : ''
    throw new Error(`Row ${first.line}: ${first.message}${more}`)
  }
  if (!parsed.rows.length) throw new Error('No reference benchmark rows found in the CSV file.')

  let key = String(sourceKey || '').trim()
  let name = String(sourceName || '').trim()
  let existing = null
  if (custom) {
    if (!name) throw new Error('Enter a source name for the custom dataset.')
    if (name.length > 80) throw new Error('Source name must be 80 characters or fewer.')
    key = `${CUSTOM_SOURCE_PREFIX}:${slugifySourceName(name)}`
  } else {
    if (!key) throw new Error('Choose a data source for this CSV.')
    existing = await budgetRepo.getIntegrationSource(key)
    if (!existing) throw new Error('Choose a valid data source for this CSV.')
    name = existing.name
  }
  const fallbackUrl = validateSourceUrl(sourceUrl)
  const safeFileName = cleanFileName(fileName)
  const startedAt = new Date().toISOString()
  const result = await upsertBenchmarkRows(parsed.rows, {
    source_key: key,
    source_name: name,
    source_url: fallbackUrl
  })
  const finishedAt = new Date().toISOString()
  const logStatus = result.failed === 0 ? 'success' : result.imported > 0 ? 'partial' : 'error'
  const failureNote = result.failed
    ? `${result.failed} failed: ${result.failures.slice(0, 3).join('; ')}`
    : ''
  const logMessage = result.imported > 0
    ? `Imported ${result.imported} reference row(s) from CSV${safeFileName ? ` (${safeFileName})` : ''}.${failureNote ? ` ${failureNote}` : ''}`
    : `CSV import failed.${failureNote ? ` ${failureNote}` : ''}`
  await budgetRepo.createSyncLog({
    source_key: key,
    status: logStatus,
    records: result.imported,
    message: logMessage,
    started_at: startedAt,
    finished_at: finishedAt
  })

  if (existing) {
    const existingConfig = safeParse(existing.config, {})
    const ok = result.imported > 0
    const config = {
      ...existingConfig,
      configured: ok ? true : existingConfig.configured,
      mode: ok ? 'csv' : existingConfig.mode,
      ...(ok
        ? {
            configured_at: existingConfig.configured_at || finishedAt,
            last_import_at: finishedAt,
            last_import_file: safeFileName || null
          }
        : {})
    }
    await budgetRepo.updateIntegrationSource(key, {
      status: ok ? 'connected' : 'error',
      ...(ok ? { last_synced_at: finishedAt } : {}),
      last_error: ok ? null : (result.failures[0] || 'CSV import failed.'),
      config: JSON.stringify(config)
    })
  }

  uiRef().bump()
  if (result.imported === 0) {
    throw new Error(result.failures[0] || 'No benchmark rows could be imported.')
  }
  if (result.failed > 0) {
    uiRef().notify(`Imported ${result.imported} benchmark row(s); ${result.failed} failed`, 'info', 4200)
  } else {
    uiRef().notify(
      `Imported ${result.imported} reference benchmark${result.imported === 1 ? '' : 's'}${existing ? ` · ${name} connected via CSV` : ''}`
    )
  }
  return {
    ...result,
    sourceKey: key,
    sourceName: name,
    totalRows: parsed.rows.length,
    mode: 'csv',
    fileName: safeFileName
  }
}

export async function deleteBenchmark(id) {
  const numeric = Number(id)
  if (!Number.isFinite(numeric) || numeric <= 0) throw new Error('Benchmark not found.')
  await budgetRepo.deleteBenchmark(numeric)
  uiRef().notify('Reference benchmark removed', 'info')
  uiRef().bump()
}

// ---------- Open Prices sync ----------

export async function syncOpenPrices({ currency = '', page = 1, size = OPEN_PRICES_DEFAULT_SIZE, location = null } = {}) {
  const source = await budgetRepo.getIntegrationSource(OPEN_PRICES_SOURCE_KEY)
  if (!source) throw new Error('Open Prices is not available in this data source list.')
  const existingConfig = safeParse(source.config, {})
  const settings = piniaInstance ? useSettingsStore(piniaInstance) : null
  const code = String(currency || settings?.currency || 'PHP').toUpperCase()
  const targetLocation = location || referenceLocation()
  const where = targetLocation.label && targetLocation.label !== 'Philippines' ? ` for ${targetLocation.label}` : ''
  const startedAt = new Date().toISOString()

  let data
  try {
    data = await fetchJson(buildOpenPricesUrl({ currency: code, page, size }), { timeoutMs: NETWORK_TIMEOUT_MS })
    if (!data || !Array.isArray(data.items)) {
      throw new Error('Open Prices returned an unexpected response.')
    }
  } catch (error) {
    const message = error?.message || 'Could not reach Open Prices.'
    await recordSyncFailure(OPEN_PRICES_SOURCE_KEY, message, startedAt)
    throw new Error(message)
  }

  const { rows, skipped } = normalizeOpenPricesItems(data, { currency: code, location: targetLocation })
  const fetched = data.items.length
  let result = { imported: 0, failed: 0, failures: [] }
  if (rows.length) {
    result = await upsertBenchmarkRows(rows, {
      source_key: OPEN_PRICES_SOURCE_KEY,
      source_name: source.name
    })
  }
  const finishedAt = new Date().toISOString()
  const skippedReasons = summarizeSkipped(skipped)
  let message
  if (result.imported > 0) {
    message = `Imported ${result.imported} price observation${result.imported === 1 ? '' : 's'} in ${code}${where}.`
    if (skipped.length) message += ` Skipped ${skipped.length}${skippedReasons ? ` (${skippedReasons})` : ''}.`
  } else if (fetched === 0) {
    message = `Open Prices returned no price observations in ${code}${where}.`
  } else {
    message = `No usable price observations in ${code}${where} (${skipped.length} skipped${skippedReasons ? `: ${skippedReasons}` : ''}).`
  }
  if (result.failed) message += ` ${result.failed} row(s) failed: ${result.failures.slice(0, 3).join('; ')}`

  const logStatus = result.failed > 0 ? (result.imported > 0 ? 'partial' : 'error') : 'success'
  const ok = !(rows.length > 0 && result.imported === 0)
  await budgetRepo.createSyncLog({
    source_key: OPEN_PRICES_SOURCE_KEY,
    status: logStatus,
    records: result.imported,
    message,
    started_at: startedAt,
    finished_at: finishedAt
  })
  await budgetRepo.updateIntegrationSource(OPEN_PRICES_SOURCE_KEY, {
    status: ok ? 'connected' : 'error',
    ...(ok ? { last_synced_at: finishedAt } : {}),
    last_error: result.failed ? result.failures.slice(0, 3).join('; ') : null,
    config: JSON.stringify({
      ...existingConfig,
      configured: ok ? true : existingConfig.configured,
      mode: ok ? 'sync' : existingConfig.mode,
      currency: code,
      location: targetLocation.label,
      location_name: targetLocation.name || targetLocation.label,
      ...(ok && !existingConfig.configured_at ? { configured_at: finishedAt } : {}),
      last_sync_at: finishedAt,
      last_sync_imported: result.imported,
      last_sync_skipped: skipped.length
    })
  })
  uiRef().bump()

  if (!ok) {
    throw new Error(result.failures[0] || 'Could not import price observations from Open Prices.')
  }
  if (result.imported > 0) {
    uiRef().notify(`Imported ${result.imported} reference price${result.imported === 1 ? '' : 's'} from Open Prices${where}`)
  } else if (fetched === 0) {
    uiRef().notify(`Open Prices has no ${code} price observations yet${where}`, 'info', 3600)
  } else {
    uiRef().notify(`No usable ${code} price observations${where} to import`, 'info', 3600)
  }

  return {
    sourceKey: OPEN_PRICES_SOURCE_KEY,
    currency: code,
    location: targetLocation.label,
    imported: result.imported,
    failed: result.failed,
    failures: result.failures,
    skipped: skipped.length,
    skippedReasons,
    fetched,
    total: Number(data.total) || 0,
    message
  }
}

// ---------- PSA OpenSTAT CPI sync ----------

let psaLocationsCache = null

// Official areas listed in the CPI table, loaded on demand for the location picker.
export async function listPsaOpenstatLocations() {
  if (Array.isArray(psaLocationsCache) && psaLocationsCache.length) return psaLocationsCache
  const metadata = await fetchJson(PSA_OPENSTAT_TABLE_URL, { timeoutMs: NETWORK_TIMEOUT_MS })
  const locations = psaOpenstatLocations(metadata)
  if (!locations.length) throw new Error('PSA OpenSTAT returned no locations.')
  psaLocationsCache = locations
  return locations
}

export async function syncPsaOpenstat({ location = null } = {}) {
  const source = await budgetRepo.getIntegrationSource(PSA_OPENSTAT_SOURCE_KEY)
  if (!source) throw new Error('PSA OpenSTAT is not available in this data source list.')
  const existingConfig = safeParse(source.config, {})
  const wantedLocation = location || referenceLocation()
  const startedAt = new Date().toISOString()

  let metadata
  let payload
  let target
  try {
    metadata = await fetchJson(PSA_OPENSTAT_TABLE_URL, { timeoutMs: NETWORK_TIMEOUT_MS })
    const selection = psaOpenstatSelection(metadata)
    if (!selection) throw new Error('PSA OpenSTAT returned an unexpected table layout.')
    target = resolvePsaOpenstatLocation(metadata, wantedLocation)
    payload = await fetchJson(PSA_OPENSTAT_TABLE_URL, {
      method: 'POST',
      body: JSON.stringify(buildPsaOpenstatQuery({ ...selection, geoCode: target.code })),
      timeoutMs: NETWORK_TIMEOUT_MS
    })
  } catch (error) {
    const message = error?.message || 'Could not reach PSA OpenSTAT.'
    await recordSyncFailure(PSA_OPENSTAT_SOURCE_KEY, message, startedAt)
    throw new Error(message)
  }

  const { rows, skipped, period } = normalizePsaOpenstatCpi(payload, metadata, { location: target })
  let result = { imported: 0, failed: 0, failures: [] }
  if (rows.length) {
    result = await upsertBenchmarkRows(rows, {
      source_key: PSA_OPENSTAT_SOURCE_KEY,
      source_name: source.name
    })
  }
  const finishedAt = new Date().toISOString()
  let message
  if (result.imported > 0) {
    message = `Imported ${result.imported} CPI reference row${result.imported === 1 ? '' : 's'} for ${period} (${target.label}).`
  } else {
    const skippedReasons = summarizeSkipped(skipped)
    message = `PSA OpenSTAT returned no usable CPI values for ${target.label}${period ? ` (${period})` : ''}${skippedReasons ? ` (${skippedReasons})` : ''}.`
  }
  if (result.failed) message += ` ${result.failed} row(s) failed: ${result.failures.slice(0, 3).join('; ')}`

  const logStatus = result.failed > 0 ? (result.imported > 0 ? 'partial' : 'error') : 'success'
  const ok = result.imported > 0
  await budgetRepo.createSyncLog({
    source_key: PSA_OPENSTAT_SOURCE_KEY,
    status: logStatus,
    records: result.imported,
    message,
    started_at: startedAt,
    finished_at: finishedAt
  })
  await budgetRepo.updateIntegrationSource(PSA_OPENSTAT_SOURCE_KEY, {
    status: ok ? 'connected' : 'error',
    ...(ok ? { last_synced_at: finishedAt } : {}),
    last_error: ok ? null : (result.failures[0] || message),
    config: JSON.stringify({
      ...existingConfig,
      configured: ok ? true : existingConfig.configured,
      mode: ok ? 'sync' : existingConfig.mode,
      region: target.label,
      region_name: target.name || target.label,
      location_code: target.code,
      table: 'CPI by commodity group (2018=100)',
      ...(ok && !existingConfig.configured_at ? { configured_at: finishedAt } : {}),
      last_sync_at: finishedAt,
      last_sync_period: period || null,
      last_sync_imported: result.imported
    })
  })
  uiRef().bump()

  if (!ok) throw new Error(result.failures[0] || message)
  uiRef().notify(`Imported ${result.imported} CPI reference${result.imported === 1 ? '' : 's'} from PSA OpenSTAT (${target.label})`)

  return {
    sourceKey: PSA_OPENSTAT_SOURCE_KEY,
    imported: result.imported,
    failed: result.failed,
    failures: result.failures,
    skipped: skipped.length,
    period,
    location: target.label,
    locationCode: target.code,
    message
  }
}

export async function syncIntegration(key, options = {}) {
  const normalized = String(key || '').trim()
  if (normalized === OPEN_PRICES_SOURCE_KEY) return syncOpenPrices(options)
  if (normalized === PSA_OPENSTAT_SOURCE_KEY) return syncPsaOpenstat(options)
  const connector = connectorFor(normalized)
  if (connector?.mode === 'lookup') {
    throw new Error('This connector uses barcode lookup. Open Look up product to verify it.')
  }
  throw new Error('This data source has no automatic connector yet. Import a CSV export to use it as reference data.')
}

// ---------- Open Food Facts lookup ----------

export async function lookupOpenFoodFactsProduct(rawBarcode) {
  const code = normalizeBarcode(rawBarcode)
  if (!isValidBarcode(code)) throw new Error('Enter a valid barcode (8 to 14 digits).')
  const source = await budgetRepo.getIntegrationSource(OPEN_FOOD_FACTS_SOURCE_KEY)
  if (!source) throw new Error('Open Food Facts is not available in this data source list.')
  const existingConfig = safeParse(source.config, {})
  const startedAt = new Date().toISOString()

  let payload
  try {
    payload = await fetchJson(buildOpenFoodFactsUrl(code), { timeoutMs: OPEN_FOOD_FACTS_TIMEOUT_MS })
  } catch (error) {
    if (error?.status === 404) throw new Error(`No product found for barcode ${code}.`)
    const message = error?.message || 'Could not reach Open Food Facts.'
    await recordSyncFailure(OPEN_FOOD_FACTS_SOURCE_KEY, message, startedAt)
    throw new Error(message)
  }

  const product = normalizeOpenFoodFactsProduct(payload)
  if (!product) throw new Error(`No product found for barcode ${code}.`)

  const finishedAt = new Date().toISOString()
  await budgetRepo.createSyncLog({
    source_key: OPEN_FOOD_FACTS_SOURCE_KEY,
    status: 'success',
    records: 1,
    message: 'Product lookup succeeded.',
    started_at: startedAt,
    finished_at: finishedAt
  })
  await budgetRepo.updateIntegrationSource(OPEN_FOOD_FACTS_SOURCE_KEY, {
    status: 'connected',
    last_synced_at: finishedAt,
    last_error: null,
    config: JSON.stringify({
      ...existingConfig,
      configured: true,
      mode: 'lookup',
      configured_at: existingConfig.configured_at || finishedAt,
      last_lookup_at: finishedAt
    })
  })
  uiRef().bump()
  uiRef().notify('Product found via Open Food Facts')
  return { ...product, lookedUpAt: finishedAt }
}

export async function testOpenFoodFactsConnection() {
  return lookupOpenFoodFactsProduct(OPEN_FOOD_FACTS_TEST_BARCODE)
}
