import test from 'node:test'
import assert from 'node:assert/strict'
import {
  BENCHMARK_CSV_HEADERS,
  BENCHMARK_CSV_MAX_ROWS,
  benchmarkCsvTemplate,
  normalizeCategory,
  parseBenchmarkCsv,
  parseCsv
} from '../../src/utils/benchmarkCsv.js'

test('benchmark CSV template is header-only with no sample values', () => {
  assert.equal(benchmarkCsvTemplate(), `${BENCHMARK_CSV_HEADERS.join(',')}\n`)
  assert.equal(benchmarkCsvTemplate().trim().split('\n').length, 1)
  assert.equal(benchmarkCsvTemplate().trim(), 'category,item,value,period,region,unit,observed_at,source_url')
})

test('parseCsv handles quotes, escaped quotes, embedded commas/newlines and BOM', () => {
  const csv = '\uFEFFcategory,item,value\r\nFood,"Rice, ""well-milled""",52.5\r\nHealth,"Vitamin C\nwith zinc",9.75\r\n\r\n'
  const rows = parseCsv(csv)
  assert.equal(rows.length, 3)
  assert.deepEqual(rows[0], ['category', 'item', 'value'])
  assert.deepEqual(rows[1], ['Food', 'Rice, "well-milled"', '52.5'])
  assert.deepEqual(rows[2], ['Health', 'Vitamin C\nwith zinc', '9.75'])
})

test('normalizeCategory accepts canonical names and common aliases case-insensitively', () => {
  for (const name of ['Food', 'Transport', 'Bills', 'Shopping', 'Health', 'Fun', 'Education', 'Other']) {
    assert.equal(normalizeCategory(name.toLowerCase()), name)
  }
  assert.equal(normalizeCategory('  GROCERIES '), 'Food')
  assert.equal(normalizeCategory('Utilities'), 'Bills')
  assert.equal(normalizeCategory('Medical'), 'Health')
  assert.equal(normalizeCategory('Transportation'), 'Transport')
  assert.equal(normalizeCategory('entertainment'), 'Fun')
  assert.equal(normalizeCategory('unknown'), null)
})

test('parseBenchmarkCsv normalizes valid rows and optional columns', () => {
  const csv = [
    'Category,Item,Value,Period,Region,Unit,Observed At,Source URL',
    'food,"Rice, well-milled",52.5,2026-12,Metro Manila,PHP/kg,2026-12-15,https://example.gov.ph/rice',
    'Utilities,Electricity,13.25,2026-11,,,,',
    'Transport,Fuel,"1,200.00",2026-12,,"PHP/L",,'
  ].join('\n')
  const { rows, errors } = parseBenchmarkCsv(csv)
  assert.equal(errors.length, 0)
  assert.equal(rows.length, 3)
  assert.deepEqual(rows[0], {
    category: 'Food',
    item: 'Rice, well-milled',
    region: 'Metro Manila',
    period: '2026-12',
    value: 52.5,
    unit: 'PHP/kg',
    observed_at: '2026-12-15',
    source_url: 'https://example.gov.ph/rice'
  })
  assert.deepEqual(rows[1], {
    category: 'Bills',
    item: 'Electricity',
    region: '',
    period: '2026-11',
    value: 13.25,
    unit: '',
    observed_at: null,
    source_url: ''
  })
  assert.equal(rows[2].value, 1200)
  assert.equal(rows[2].unit, 'PHP/L')
})

test('parseBenchmarkCsv reports header and per-row validation errors with line numbers', () => {
  assert.match(parseBenchmarkCsv('').errors[0].message, /CSV is empty/)
  assert.match(parseBenchmarkCsv('category,item,value\nFood,Rice,10').errors[0].message, /Missing required column: period/)
  assert.match(parseBenchmarkCsv('a,b,c\n1,2,3').errors[0].message, /Missing required columns: category, item, value, period/)

  const bad = [
    'category,item,value,period,region,unit,observed_at,source_url',
    'Unknown,Rice,10,2026-12,,,,',
    'Food,,10,2026-12,,,,',
    'Food,Rice,-5,2026-12,,,,',
    'Food,Rice,abc,2026-12,,,,',
    'Food,Rice,10,2026-13,,,,',
    'Food,Rice,10,2026-12,,,15-12-2026,',
    'Food,Rice,10,2026-12,,,,ftp://example.com'
  ].join('\n')
  const { rows, errors } = parseBenchmarkCsv(bad)
  assert.equal(rows.length, 0)
  assert.deepEqual(errors.map(error => error.line), [2, 3, 4, 5, 6, 7, 8])
  assert.match(errors[0].message, /Unknown category "Unknown"/)
  assert.match(errors[1].message, /Item is required/)
  assert.match(errors[2].message, /Value cannot be negative/)
  assert.match(errors[3].message, /not a valid number/)
  assert.match(errors[4].message, /must use YYYY-MM/)
  assert.match(errors[5].message, /must use YYYY-MM-DD/)
  assert.match(errors[6].message, /Source URL must start with http/)
})

test('parseBenchmarkCsv keeps valid rows for preview but enforces the row limit', () => {
  const lines = ['category,item,value,period']
  lines.push('Food,Rice,50,2026-12')
  lines.push('Bills,Electricity,-1,2026-12')
  const mixed = parseBenchmarkCsv(lines.join('\n'))
  assert.equal(mixed.rows.length, 1)
  assert.equal(mixed.errors.length, 1)
  assert.equal(mixed.errors[0].line, 3)

  const tooMany = ['category,item,value,period']
  for (let index = 0; index <= BENCHMARK_CSV_MAX_ROWS; index += 1) {
    tooMany.push(`Food,Item ${index},10,2026-12`)
  }
  const limited = parseBenchmarkCsv(tooMany.join('\n'))
  assert.equal(limited.rows.length, BENCHMARK_CSV_MAX_ROWS)
  assert.equal(limited.errors.length, 1)
  assert.match(limited.errors[0].message, /Too many rows/)
})
