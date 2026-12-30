// Pure CSV import helpers for reference benchmarks.
// No sample/fake values are ever generated: the template is header-only.

import { isValidISO } from './dates.js'
import { EXPENSE_CATEGORIES } from './budgetCategories.js'

export const BENCHMARK_CSV_REQUIRED = ['category', 'item', 'value', 'period']
export const BENCHMARK_CSV_OPTIONAL = ['region', 'unit', 'observed_at', 'source_url']
export const BENCHMARK_CSV_HEADERS = [...BENCHMARK_CSV_REQUIRED, ...BENCHMARK_CSV_OPTIONAL]
export const BENCHMARK_CSV_MAX_ROWS = 500

const CATEGORY_ALIASES = {
  foods: 'Food',
  grocery: 'Food',
  groceries: 'Food',
  dining: 'Food',
  meal: 'Food',
  meals: 'Food',
  'food & dining': 'Food',
  transportation: 'Transport',
  commute: 'Transport',
  fare: 'Transport',
  fares: 'Transport',
  fuel: 'Transport',
  bill: 'Bills',
  utilities: 'Bills',
  utility: 'Bills',
  'bills & utilities': 'Bills',
  rent: 'Bills',
  shop: 'Shopping',
  household: 'Shopping',
  'household goods': 'Shopping',
  clothing: 'Shopping',
  medical: 'Health',
  healthcare: 'Health',
  'health care': 'Health',
  medicine: 'Health',
  medicines: 'Health',
  entertainment: 'Fun',
  leisure: 'Fun',
  recreation: 'Fun',
  school: 'Education',
  tuition: 'Education',
  'school supplies': 'Education',
  misc: 'Other',
  miscellaneous: 'Other',
  general: 'Other'
}

for (const category of EXPENSE_CATEGORIES) {
  CATEGORY_ALIASES[category.toLowerCase()] = category
}

export function normalizeCategory(value) {
  const key = String(value || '').trim().toLowerCase().replace(/\s+/g, ' ')
  return CATEGORY_ALIASES[key] || null
}

export function benchmarkCsvTemplate() {
  return `${BENCHMARK_CSV_HEADERS.join(',')}\n`
}

// Minimal RFC 4180-style parser: handles quoted fields, escaped quotes,
// commas/newlines inside quotes, CRLF and a leading BOM. Blank lines are skipped.
export function parseCsv(input) {
  const text = String(input ?? '').replace(/^\uFEFF/, '')
  const rows = []
  let row = []
  let field = ''
  let inQuotes = false
  let fieldStarted = false

  const endField = () => {
    row.push(field)
    field = ''
    fieldStarted = false
  }
  const endRow = () => {
    endField()
    if (row.some(cell => cell.trim() !== '')) rows.push(row)
    row = []
  }

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (inQuotes) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          field += '"'
          index += 1
        } else {
          inQuotes = false
        }
      } else {
        field += char
      }
      continue
    }
    if (char === '"' && !fieldStarted) {
      inQuotes = true
      fieldStarted = true
      continue
    }
    if (char === ',') {
      endField()
      continue
    }
    if (char === '\n' || char === '\r') {
      if (char === '\r' && text[index + 1] === '\n') index += 1
      endRow()
      continue
    }
    field += char
    fieldStarted = true
  }

  if (field !== '' || row.length > 0) endRow()
  return rows
}

function normalizeHeader(value) {
  return String(value || '').trim().toLowerCase().replace(/\s+/g, '_')
}

function parseValueCell(raw) {
  const trimmed = String(raw || '').trim()
  if (!trimmed) return { error: 'Value is required.' }
  const normalized = trimmed.replace(/,/g, '').replace(/\s+/g, '')
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalized)) {
    return { error: `Value "${trimmed}" is not a valid number.` }
  }
  const value = Number(normalized)
  if (!Number.isFinite(value)) return { error: `Value "${trimmed}" is not a valid number.` }
  if (value < 0) return { error: 'Value cannot be negative.' }
  return { value: Math.round((value + Number.EPSILON) * 100) / 100 }
}

// Returns { rows, errors }. Valid rows are still previewed, but callers must
// refuse to import when errors is non-empty.
export function parseBenchmarkCsv(input, { maxRows = BENCHMARK_CSV_MAX_ROWS } = {}) {
  const rows = []
  const errors = []
  const limit = Math.max(1, Math.trunc(Number(maxRows)) || BENCHMARK_CSV_MAX_ROWS)
  const table = parseCsv(input)

  if (!table.length) {
    return { rows, errors: [{ line: 1, message: 'CSV is empty. Add a header row: category,item,value,period.' }] }
  }

  const headerRow = table[0]
  const headerIndex = new Map()
  headerRow.forEach((cell, index) => {
    const key = normalizeHeader(cell)
    if (key && !headerIndex.has(key)) headerIndex.set(key, index)
  })

  const missing = BENCHMARK_CSV_REQUIRED.filter(key => !headerIndex.has(key))
  if (missing.length) {
    const plural = missing.length === 1 ? 'column' : 'columns'
    return {
      rows,
      errors: [{
        line: 1,
        message: `Missing required ${plural}: ${missing.join(', ')}. Required columns are category, item, value, period.`
      }]
    }
  }

  const dataRows = table.slice(1)
  for (let index = 0; index < dataRows.length; index += 1) {
    const line = index + 2
    if (index >= limit) {
      errors.push({
        line,
        message: `Too many rows. The limit is ${limit} rows per import — split the file and import in batches.`
      })
      break
    }
    const cells = dataRows[index]
    const get = key => (headerIndex.has(key) ? String(cells[headerIndex.get(key)] ?? '').trim() : '')
    const rowErrors = []

    const rawCategory = get('category')
    const category = normalizeCategory(rawCategory)
    if (!rawCategory) {
      rowErrors.push('Category is required.')
    } else if (!category) {
      rowErrors.push(`Unknown category "${rawCategory}". Use Food, Transport, Bills, Shopping, Health, Fun, Education or Other.`)
    }

    const item = get('item')
    if (!item) rowErrors.push('Item is required.')
    else if (item.length > 160) rowErrors.push('Item must be 160 characters or fewer.')

    const valueResult = parseValueCell(get('value'))
    if (valueResult.error) rowErrors.push(valueResult.error)

    const period = get('period')
    if (!period) rowErrors.push('Period is required (YYYY-MM).')
    else if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) rowErrors.push(`Period "${period}" must use YYYY-MM, e.g. 2026-12.`)

    const region = get('region')
    if (region.length > 120) rowErrors.push('Region must be 120 characters or fewer.')

    const unit = get('unit')
    if (unit.length > 40) rowErrors.push('Unit must be 40 characters or fewer.')

    const rawObserved = get('observed_at')
    let observedAt = null
    if (rawObserved) {
      if (!isValidISO(rawObserved)) rowErrors.push(`Observed date "${rawObserved}" must use YYYY-MM-DD.`)
      else observedAt = rawObserved
    }

    const sourceUrl = get('source_url')
    if (sourceUrl.length > 500) rowErrors.push('Source URL must be 500 characters or fewer.')
    else if (sourceUrl && !/^https?:\/\/\S+$/i.test(sourceUrl)) rowErrors.push('Source URL must start with http:// or https://.')

    if (rowErrors.length) {
      rowErrors.forEach(message => errors.push({ line, message }))
      continue
    }

    rows.push({
      category,
      item,
      region,
      period,
      value: valueResult.value,
      unit,
      observed_at: observedAt,
      source_url: sourceUrl
    })
  }

  return { rows, errors }
}
