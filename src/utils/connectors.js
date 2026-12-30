// Connector definitions and pure response normalizers for verified external
// reference-data sources. Nothing here touches the database or the network.
//
// Only sources listed in CONNECTOR_INFO have a working, verified connector.
// Everything else stays pending until a real connector (or CSV import) exists.

import { isValidISO } from './dates.js'

export const OPEN_PRICES_SOURCE_KEY = 'open_prices'
export const OPEN_FOOD_FACTS_SOURCE_KEY = 'open_food_facts'

export const OPEN_PRICES_API_BASE = 'https://prices.openfoodfacts.org/api/v1/prices'
export const OPEN_FOOD_FACTS_API_BASE = 'https://world.openfoodfacts.org/api/v2/product'

export const OPEN_PRICES_DEFAULT_SIZE = 50
export const OPEN_PRICES_MAX_SIZE = 100
export const OPEN_FOOD_FACTS_TEST_BARCODE = '3017620422003'
export const OPEN_FOOD_FACTS_FIELDS = 'code,product_name,brands,quantity,categories_tags,nutrition_grades,image_url'

export const PSA_OPENSTAT_SOURCE_KEY = 'psa_openstat'
export const PSA_OPENSTAT_API_BASE = 'https://openstat.psa.gov.ph/PXWeb/api/v1/en/DB/2M/PI/CPI/2018NEW'
export const PSA_OPENSTAT_TABLE_ID = '0012M4ACP22.px'
export const PSA_OPENSTAT_TABLE_URL = `${PSA_OPENSTAT_API_BASE}/${PSA_OPENSTAT_TABLE_ID}`
export const PSA_OPENSTAT_UNIT = 'index (2018=100)'
export const PSA_OPENSTAT_REGION = 'Philippines'
export const PSA_OPENSTAT_MAX_YEARS = 2

export const CONNECTOR_INFO = {
  [PSA_OPENSTAT_SOURCE_KEY]: {
    key: PSA_OPENSTAT_SOURCE_KEY,
    mode: 'sync',
    actionLabel: 'Sync CPI',
    actionHint: 'Fetch the latest published consumer price index by commodity group as reference benchmarks.',
    docsUrl: 'https://openstat.psa.gov.ph/',
    dataNote: 'Imports the latest monthly CPI (2018=100) for the Philippines by commodity group as reference benchmarks only. Never mixed with your actual spending.'
  },
  [OPEN_PRICES_SOURCE_KEY]: {
    key: OPEN_PRICES_SOURCE_KEY,
    mode: 'sync',
    actionLabel: 'Sync prices',
    actionHint: 'Fetch recent community price observations in your currency as reference benchmarks.',
    docsUrl: 'https://prices.openfoodfacts.org/api/docs',
    dataNote: 'Imports up to 50 recent price observations as reference benchmarks only. Never mixed with your actual spending.'
  },
  [OPEN_FOOD_FACTS_SOURCE_KEY]: {
    key: OPEN_FOOD_FACTS_SOURCE_KEY,
    mode: 'lookup',
    actionLabel: 'Look up product',
    actionHint: 'Look up a barcode for product information. No prices or spending are imported.',
    docsUrl: 'https://openfoodfacts.github.io/documentation/docs/Product-Opener/v2/products/get-product-by-code/',
    dataNote: 'Product details only. Nothing is added to your benchmarks, budgets or spending.'
  }
}

export function connectorFor(key) {
  return CONNECTOR_INFO[String(key || '')] || null
}

// ---------- Open Prices ----------

export function buildOpenPricesUrl({ currency = 'PHP', page = 1, size = OPEN_PRICES_DEFAULT_SIZE } = {}) {
  const code = String(currency || 'PHP').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3) || 'PHP'
  const rawSize = Math.trunc(Number(size))
  const safeSize = Number.isFinite(rawSize) && rawSize > 0 ? Math.min(OPEN_PRICES_MAX_SIZE, rawSize) : OPEN_PRICES_DEFAULT_SIZE
  const rawPage = Math.trunc(Number(page))
  const safePage = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1
  return `${OPEN_PRICES_API_BASE}?currency=${encodeURIComponent(code)}&size=${safeSize}&page=${safePage}&order_by=-date`
}

export function openPricesItemUrl(id) {
  const value = String(id ?? '').trim()
  return value ? `${OPEN_PRICES_API_BASE}/${encodeURIComponent(value)}` : ''
}

export function openPricesUnit(pricePer, currency = 'PHP') {
  const code = String(currency || 'PHP').toUpperCase()
  switch (String(pricePer || '').trim().toUpperCase()) {
    case 'KILOGRAM':
    case 'KG':
      return `${code}/kg`
    case 'LITER':
    case 'L':
      return `${code}/L`
    case 'UNIT':
    case 'ITEM':
    case 'PIECE':
    default:
      return `${code}/item`
  }
}

// Conservative keyword heuristics. Food is the default when nothing matches.
const CATEGORY_KEYWORDS = [
  ['Health', [
    'medicine', 'medicines', 'pharmaceutical', 'paracetamol', 'biogesic', 'neozep', 'alaxan', 'bioflu',
    'medicol', 'ibuprofen', 'mefenamic', 'aspirin', 'antihistamine', 'cetirizine', 'loratadine', 'vitamin',
    'vitamins', 'supplement', 'supplements', 'tablet', 'tablets', 'capsule', 'capsules', 'syrup', 'cough',
    'cold', 'fever', 'first aid', 'bandage', 'antiseptic', 'rubbing alcohol', 'antibiotic', 'drug', 'drugs',
    'pharmacy', 'health', 'healthcare', 'medical', 'face mask', 'facemask', 'thermometer', 'oximeter'
  ]],
  ['Transport', [
    'gasoline', 'diesel', 'fuel', 'petrol', 'unleaded', 'jeepney', 'bus fare', 'taxi', 'tricycle', 'toll',
    'parking', 'tire', 'motor oil', 'engine oil', 'transport', 'fare', 'lrt', 'mrt', 'train ticket', 'grab fare'
  ]],
  ['Bills', [
    'electricity', 'electric bill', 'meralco', 'water bill', 'internet', 'wifi', 'wi-fi', 'broadband', 'dsl',
    'postpaid', 'phone bill', 'rent', 'subscription', 'lpg', 'gasul', 'cooking gas', 'utility', 'utilities', 'bill'
  ]],
  ['Education', [
    'notebook', 'notebooks', 'pencil', 'pencils', 'ballpen', 'ballpens', 'pen', 'pens', 'bond paper', 'pad paper',
    'paper', 'textbook', 'textbooks', 'book', 'books', 'tuition', 'school', 'folder', 'crayons', 'eraser', 'ruler',
    'envelope'
  ]],
  ['Fun', [
    'toy', 'toys', 'playing cards', 'board game', 'video game', 'movie', 'cinema', 'concert', 'ticket', 'tickets',
    'beer', 'wine', 'liquor', 'party', 'balloon', 'kite', 'puzzle'
  ]],
  ['Shopping', [
    'tumbler', 'bottle', 'flask', 'shirt', 't-shirt', 'pants', 'jeans', 'shorts', 'dress', 'shoes', 'sneakers',
    'sandals', 'slippers', 'bag', 'backpack', 'wallet', 'watch', 'charger', 'cable', 'earphones', 'headphones',
    'earbuds', 'speaker', 'power bank', 'battery', 'appliance', 'electronics', 'television', 'fridge',
    'refrigerator', 'electric fan', 'kettle', 'rice cooker', 'cookware', 'pan', 'pot', 'towel', 'soap', 'shampoo',
    'conditioner', 'detergent', 'laundry', 'tissue', 'diaper', 'diapers', 'diapering', 'household', 'home', 'garden',
    'clothing', 'apparel', 'gadget', 'umbrella', 'hanger', 'storage', 'organizer', 'kitchen', 'dining'
  ]]
]

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

const CATEGORY_PATTERNS = CATEGORY_KEYWORDS.map(([category, keywords]) => [
  category,
  new RegExp(`(?:^|[^a-z0-9])(?:${keywords.map(escapeRegExp).join('|')})(?=$|[^a-z0-9])`, 'i')
])

export function openPricesCategory(item) {
  const product = item?.product || {}
  const tags = Array.isArray(product.categories_tags) ? product.categories_tags : []
  const text = [product.product_name, item?.product_name, ...tags].filter(Boolean).join(' ')
  for (const [category, pattern] of CATEGORY_PATTERNS) {
    if (pattern.test(text)) return category
  }
  return 'Food'
}

export function openPricesRegion(item) {
  const location = item?.location || {}
  const parts = [location.osm_name, location.osm_address_city]
    .map(value => String(value || '').trim())
    .filter(Boolean)
  if (parts.length) return parts.join(', ').slice(0, 120)
  return String(location.osm_address_country_code || '').trim().toUpperCase().slice(0, 12)
}

// Place-name keywords for official PSA areas. Open Prices has no location
// query parameter, so items are matched client-side against their OSM place
// text (city, display name and country).
const LOCATION_ALIASES = {
  'national capital region (ncr)': { include: ['metro manila', 'national capital region', 'ncr'] },
  'ncr': { include: ['metro manila', 'national capital region', 'ncr'] },
  'areas outside national capital region (aoncr)': { exclude: ['metro manila', 'national capital region', 'ncr'] },
  'outside ncr': { exclude: ['metro manila', 'national capital region', 'ncr'] },
  'cordillera administrative region (car)': { include: ['cordillera administrative region', 'cordillera'] },
  'car': { include: ['cordillera administrative region', 'cordillera'] },
  'region i (ilocos region)': { include: ['ilocos region', 'ilocos'] },
  'region i': { include: ['ilocos region', 'ilocos'] },
  'region ii (cagayan valley)': { include: ['cagayan valley'] },
  'region ii': { include: ['cagayan valley'] },
  'region iii (central luzon)': { include: ['central luzon'] },
  'region iii': { include: ['central luzon'] },
  'region iv-a (calabarzon)': { include: ['calabarzon'] },
  'region iv-a': { include: ['calabarzon'] },
  'mimaropa region': { include: ['mimaropa'] },
  'mimaropa': { include: ['mimaropa'] },
  'region v (bicol region)': { include: ['bicol region', 'bicol'] },
  'region v': { include: ['bicol region', 'bicol'] },
  'region vi (western visayas)': { include: ['western visayas'] },
  'region vi': { include: ['western visayas'] },
  'region vii (central visayas)': { include: ['central visayas'] },
  'region vii': { include: ['central visayas'] },
  'region viii (eastern visayas)': { include: ['eastern visayas'] },
  'region viii': { include: ['eastern visayas'] },
  'region ix (zamboanga peninsula)': { include: ['zamboanga peninsula'] },
  'region ix': { include: ['zamboanga peninsula'] },
  'region x (northern mindanao)': { include: ['northern mindanao'] },
  'region x': { include: ['northern mindanao'] },
  'region xi (davao region)': { include: ['davao region'] },
  'region xi': { include: ['davao region'] },
  'region xii (soccsksargen)': { include: ['soccsksargen'] },
  'region xii': { include: ['soccsksargen'] },
  'bangsamoro autonomous region in muslim mindanao (barmm)': { include: ['bangsamoro', 'barmm'] },
  'barmm': { include: ['bangsamoro', 'barmm'] },
  'region xiii (caraga)': { include: ['caraga'] },
  'region xiii': { include: ['caraga'] },
  'negros island region (nir)': { include: ['negros island region'] },
  'nir': { include: ['negros island region'] }
}

export function normalizePlaceName(value) {
  return String(value || '').replace(/^\.+/, '').replace(/\s+/g, ' ').trim().toLowerCase()
}

function locationLabelKey(location) {
  if (location && typeof location === 'object') {
    return normalizePlaceName(location.name || location.label || '')
  }
  return normalizePlaceName(location)
}

function locationTokens(labelKey) {
  const alias = LOCATION_ALIASES[labelKey]
  if (alias?.include?.length) return alias.include
  const cleaned = labelKey
    .replace(/^city of\s+/, '')
    .replace(/\s+city$/, '')
    .replace(/\s*\(capital\)\s*$/, '')
    .trim()
  return cleaned ? [cleaned] : []
}

export function openPricesMatchesLocation(item, location = null) {
  const key = locationLabelKey(location)
  if (!key || key === 'philippines') return true
  const place = item?.location || {}
  const haystack = normalizePlaceName([
    place.osm_address_city,
    place.osm_display_name,
    place.osm_address_country,
    place.osm_name
  ].filter(Boolean).join(' '))
  if (!haystack) return false
  const alias = LOCATION_ALIASES[key]
  if (alias?.exclude?.length) return !alias.exclude.some(token => haystack.includes(token))
  return locationTokens(key).some(token => token && haystack.includes(token))
}

export function normalizeOpenPricesItems(payload, { currency = 'PHP', location = null } = {}) {
  const items = Array.isArray(payload?.items) ? payload.items : []
  const targetCurrency = String(currency || 'PHP').toUpperCase()
  const rows = []
  const skipped = []

  items.forEach((item, index) => {
    const skip = reason => skipped.push({ index, reason })
    if (!item || typeof item !== 'object') {
      skip('Invalid entry')
      return
    }
    const name = String(item.product?.product_name || item.product_name || '').trim()
    if (!name) {
      skip('Missing product name')
      return
    }
    const price = Number(item.price)
    if (!Number.isFinite(price) || price <= 0) {
      skip('Missing or invalid price')
      return
    }
    const observedAt = String(item.date || '').trim().slice(0, 10)
    if (!isValidISO(observedAt)) {
      skip('Missing or invalid date')
      return
    }
    const itemCurrency = String(item.currency || targetCurrency).trim().toUpperCase()
    if (itemCurrency && itemCurrency !== targetCurrency) {
      skip('Different currency')
      return
    }
    if (!openPricesMatchesLocation(item, location)) {
      skip('Outside selected location')
      return
    }
    rows.push({
      category: openPricesCategory(item),
      item: name.slice(0, 160),
      region: openPricesRegion(item),
      period: observedAt.slice(0, 7),
      value: Math.round((price + Number.EPSILON) * 100) / 100,
      unit: openPricesUnit(item.price_per, targetCurrency),
      source_url: openPricesItemUrl(item.id),
      observed_at: observedAt
    })
  })

  return { rows, skipped }
}

// ---------- PSA OpenSTAT (PXWeb API) ----------

const PSA_MONTHS = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12
}

// COICOP division -> Dawn Planner budget category.
const PSA_GROUP_CATEGORIES = {
  '01': 'Food',
  '02': 'Fun',
  '03': 'Shopping',
  '04': 'Bills',
  '05': 'Shopping',
  '06': 'Health',
  '07': 'Transport',
  '08': 'Bills',
  '09': 'Fun',
  '10': 'Education',
  '11': 'Food',
  '12': 'Bills',
  '13': 'Shopping'
}

function psaVariable(variables, code) {
  return (Array.isArray(variables) ? variables : []).find(item => item?.code === code) || null
}

function psaText(variable, key) {
  if (!variable) return ''
  const index = (variable.values || []).indexOf(String(key))
  if (index < 0) return ''
  return String((variable.valueTexts || [])[index] || '')
}

function psaGroupName(label) {
  const cleaned = String(label || '')
    .replace(/^\d{2}(?:\.\d+)*\s*[-\u2013]\s*/, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!cleaned) return ''
  const lower = cleaned.toLowerCase()
  return lower.charAt(0).toUpperCase() + lower.slice(1)
}

function lastDayOfMonth(period) {
  const [year, month] = String(period || '').split('-').map(Number)
  if (!year || !month) return ''
  const day = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

export function psaOpenstatCategory(label) {
  const code = String(label || '').trim().slice(0, 2)
  return PSA_GROUP_CATEGORIES[code] || 'Other'
}

// Lists the official areas in the CPI table (country, regions, provinces and
// key cities). Leading dots in the API text show the level (2 per step).
// Short display names for official areas so the picker does not stretch.
const PSA_SHORT_LABELS = {
  philippines: 'Philippines',
  'national capital region (ncr)': 'NCR',
  'areas outside national capital region (aoncr)': 'Outside NCR',
  'cordillera administrative region (car)': 'CAR',
  'region i (ilocos region)': 'Region I',
  'region ii (cagayan valley)': 'Region II',
  'region iii (central luzon)': 'Region III',
  'region iv-a (calabarzon)': 'Region IV-A',
  'mimaropa region': 'MIMAROPA',
  'region v (bicol region)': 'Region V',
  'region vi (western visayas)': 'Region VI',
  'region vii (central visayas)': 'Region VII',
  'region viii (eastern visayas)': 'Region VIII',
  'region ix (zamboanga peninsula)': 'Region IX',
  'region x (northern mindanao)': 'Region X',
  'region xi (davao region)': 'Region XI',
  'region xii (soccsksargen)': 'Region XII',
  'bangsamoro autonomous region in muslim mindanao (barmm)': 'BARMM',
  'region xiii (caraga)': 'Region XIII',
  'negros island region (nir)': 'NIR'
}

export function shortPsaLocationLabel(value) {
  const cleaned = String(value || '').trim()
  if (!cleaned) return ''
  const key = normalizePlaceName(cleaned)
  if (PSA_SHORT_LABELS[key]) return PSA_SHORT_LABELS[key]
  return cleaned
    .replace(/^City of\s+(.+?)(?:\s*\(Capital\))?$/i, '$1 City')
    .replace(/\s*\(Capital\)$/i, '')
    .trim() || cleaned
}

export function psaOpenstatLocations(metadata) {
  const geo = psaVariable(metadata?.variables, 'Geolocation')
  if (!geo) return []
  return (geo.values || []).map((value, index) => {
    const raw = String(geo.valueTexts?.[index] || '').trim()
    const cleaned = raw.replace(/^\.+/, '').trim()
    const name = cleaned.toLowerCase() === 'philippines' ? 'Philippines' : cleaned
    const dots = raw.length - raw.replace(/^\.+/, '').length
    return { code: String(value), label: shortPsaLocationLabel(name), name, level: Math.max(0, Math.round(dots / 2)) }
  }).filter(item => item.label)
}

export function resolvePsaOpenstatLocation(metadata, location = null) {
  const locations = psaOpenstatLocations(metadata)
  if (!locations.length) {
    const code = String(location?.code ?? '0').trim() || '0'
    const label = String(location?.label || '').trim() || 'Philippines'
    const name = String(location?.name || location?.label || '').trim() || label
    return { code, label: shortPsaLocationLabel(label), name }
  }
  const wantedCode = String(location?.code ?? '').trim()
  const wantedNames = [location?.label, location?.name]
    .map(value => normalizePlaceName(value || ''))
    .filter(Boolean)
  const found =
    (wantedCode && locations.find(item => item.code === wantedCode)) ||
    (wantedNames.length && locations.find(item =>
      wantedNames.includes(normalizePlaceName(item.label)) ||
      wantedNames.includes(normalizePlaceName(item.name))
    )) ||
    locations.find(item => normalizePlaceName(item.name) === 'philippines') ||
    locations[0]
  return { code: found.code, label: found.label, name: found.name }
}

// Reads the latest year/period codes and the top-level COICOP divisions from
// the PXWeb table metadata. Returns null when the layout is unexpected.
export function psaOpenstatSelection(metadata) {
  const variables = metadata?.variables
  if (!Array.isArray(variables)) return null
  const geo = psaVariable(variables, 'Geolocation')
  const groups = psaVariable(variables, 'Commodity Description')
  const years = psaVariable(variables, 'Year')
  const periods = psaVariable(variables, 'Period')
  if (!groups || !years || !periods) return null
  const geoValues = geo?.values || []
  const geoTexts = geo?.valueTexts || []
  const geoIndex = geoTexts.findIndex(text => String(text || '').trim().toUpperCase() === 'PHILIPPINES')
  const geoCode = String(geoValues[geoIndex >= 0 ? geoIndex : 0] ?? '0')
  const groupCodes = (groups.values || [])
    .filter((value, index) => /^\d{2}\s*-\s*/.test(String(groups.valueTexts?.[index] || '')))
    .map(String)
  const periodCodes = (periods.values || [])
    .filter((value, index) => String(periods.valueTexts?.[index] || '').toLowerCase() in PSA_MONTHS)
    .map(String)
  const yearCodes = (years.values || []).map(String).slice(-PSA_OPENSTAT_MAX_YEARS)
  if (!groupCodes.length || !periodCodes.length || !yearCodes.length) return null
  return { geoCode, groupCodes, yearCodes, periodCodes }
}

export function buildPsaOpenstatQuery({ geoCode = '0', groupCodes = [], yearCodes = [], periodCodes = [] } = {}) {
  return {
    query: [
      { code: 'Geolocation', selection: { filter: 'item', values: [String(geoCode)] } },
      { code: 'Commodity Description', selection: { filter: 'item', values: groupCodes.map(String) } },
      { code: 'Year', selection: { filter: 'item', values: yearCodes.map(String) } },
      { code: 'Period', selection: { filter: 'item', values: periodCodes.map(String) } }
    ],
    response: { format: 'json' }
  }
}

// Converts a PXWeb JSON response into reference rows for the latest published
// month. Only top-level divisions with a numeric value are kept.
export function normalizePsaOpenstatCpi(payload, metadata, { location = null } = {}) {
  const columns = Array.isArray(payload?.columns) ? payload.columns.map(column => String(column?.code || '')) : []
  const data = Array.isArray(payload?.data) ? payload.data : []
  const variables = metadata?.variables
  if (!columns.length || !data.length || !Array.isArray(variables)) {
    return { rows: [], skipped: [], period: '' }
  }
  const geoAt = columns.indexOf('Geolocation')
  const groupAt = columns.indexOf('Commodity Description')
  const yearAt = columns.indexOf('Year')
  const periodAt = columns.indexOf('Period')
  if (geoAt < 0 || groupAt < 0 || yearAt < 0 || periodAt < 0) {
    return { rows: [], skipped: [], period: '' }
  }
  const geoVar = psaVariable(variables, 'Geolocation')
  const groupVar = psaVariable(variables, 'Commodity Description')
  const yearVar = psaVariable(variables, 'Year')
  const periodVar = psaVariable(variables, 'Period')
  const target = resolvePsaOpenstatLocation(metadata, location)

  const skipped = []
  const rowsByPeriod = new Map()
  data.forEach((entry, index) => {
    const key = Array.isArray(entry?.key) ? entry.key : []
    const rawValue = Array.isArray(entry?.values) ? entry.values[0] : entry?.values
    if (geoVar && String(key[geoAt]) !== target.code) {
      skipped.push({ index, reason: 'Outside selected location' })
      return
    }
    const groupText = psaText(groupVar, key[groupAt])
    if (!/^\d{2}\s*-\s*/.test(groupText)) return
    const yearText = psaText(yearVar, key[yearAt])
    if (!/^\d{4}$/.test(yearText)) {
      skipped.push({ index, reason: 'Invalid year' })
      return
    }
    const periodText = psaText(periodVar, key[periodAt]).toLowerCase()
    const month = PSA_MONTHS[periodText]
    if (!month) return
    const value = Number(rawValue)
    if (!Number.isFinite(value) || value <= 0) {
      skipped.push({ index, reason: 'Missing or invalid value' })
      return
    }
    const name = psaGroupName(groupText)
    if (!name) return
    const period = `${yearText}-${String(month).padStart(2, '0')}`
    const row = {
      category: psaOpenstatCategory(groupText),
      item: `CPI: ${name}`.slice(0, 160),
      region: target.label || PSA_OPENSTAT_REGION,
      period,
      value: Math.round((value + Number.EPSILON) * 100) / 100,
      unit: PSA_OPENSTAT_UNIT,
      observed_at: lastDayOfMonth(period),
      source_url: ''
    }
    if (!rowsByPeriod.has(period)) rowsByPeriod.set(period, new Map())
    rowsByPeriod.get(period).set(String(key[groupAt]), row)
  })

  // Use the newest month with the most published divisions, so a month that is
  // only partly published does not replace a complete month.
  let period = ''
  let bestCount = 0
  for (const candidate of [...rowsByPeriod.keys()].sort().reverse()) {
    const count = rowsByPeriod.get(candidate).size
    if (count > bestCount) {
      bestCount = count
      period = candidate
    }
  }
  if (!period) return { rows: [], skipped, period: '' }
  const rows = [...rowsByPeriod.get(period).values()].sort((a, b) =>
    a.category.localeCompare(b.category) || a.item.localeCompare(b.item)
  )
  return { rows, skipped, period }
}

// ---------- Open Food Facts ----------

export function normalizeBarcode(value) {
  return String(value ?? '').replace(/[\s-]/g, '')
}

export function isValidBarcode(value) {
  return /^\d{8,14}$/.test(normalizeBarcode(value))
}

export function buildOpenFoodFactsUrl(barcode) {
  const code = normalizeBarcode(barcode)
  return `${OPEN_FOOD_FACTS_API_BASE}/${encodeURIComponent(code)}?fields=${OPEN_FOOD_FACTS_FIELDS}`
}

function cleanCategoryTag(tag) {
  const cleaned = String(tag || '')
    .replace(/^[a-z]{2}:/i, '')
    .replace(/-/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!cleaned) return ''
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1)
}

export function normalizeOpenFoodFactsProduct(payload) {
  if (!payload || Number(payload.status) !== 1) return null
  const product = payload.product
  if (!product || typeof product !== 'object') return null
  const code = normalizeBarcode(product.code || payload.code)
  const name = String(product.product_name || '').trim()
  if (!name && !code) return null
  const categories = [...new Set(
    (Array.isArray(product.categories_tags) ? product.categories_tags : [])
      .map(cleanCategoryTag)
      .filter(Boolean)
  )].slice(0, 6)
  return {
    code,
    name: name || `Product ${code}`,
    brand: String(product.brands || '').trim(),
    quantity: String(product.quantity || '').trim(),
    categories,
    nutritionGrade: String(product.nutrition_grades || '').trim().toUpperCase(),
    imageUrl: String(product.image_url || '').trim(),
    productUrl: code ? `https://world.openfoodfacts.org/product/${encodeURIComponent(code)}` : ''
  }
}
