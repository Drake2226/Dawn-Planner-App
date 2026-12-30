import test from 'node:test'
import assert from 'node:assert/strict'
import {
  CONNECTOR_INFO,
  OPEN_FOOD_FACTS_TEST_BARCODE,
  PSA_OPENSTAT_TABLE_URL,
  buildOpenFoodFactsUrl,
  buildOpenPricesUrl,
  buildPsaOpenstatQuery,
  connectorFor,
  isValidBarcode,
  normalizeBarcode,
  normalizeOpenFoodFactsProduct,
  normalizeOpenPricesItems,
  normalizePsaOpenstatCpi,
  openPricesCategory,
  openPricesItemUrl,
  openPricesMatchesLocation,
  openPricesUnit,
  psaOpenstatCategory,
  psaOpenstatLocations,
  psaOpenstatSelection,
  resolvePsaOpenstatLocation
} from '../../src/utils/connectors.js'

test('only verified connectors are registered', () => {
  assert.deepEqual(Object.keys(CONNECTOR_INFO).sort(), ['open_food_facts', 'open_prices', 'psa_openstat'])
  assert.equal(connectorFor('open_prices').mode, 'sync')
  assert.equal(connectorFor('open_food_facts').mode, 'lookup')
  assert.equal(connectorFor('psa_openstat').mode, 'sync')
  assert.equal(connectorFor('dti_epresyo'), null)
})

test('buildOpenPricesUrl targets the verified PHP endpoint and clamps inputs', () => {
  assert.equal(
    buildOpenPricesUrl(),
    'https://prices.openfoodfacts.org/api/v1/prices?currency=PHP&size=50&page=1&order_by=-date'
  )
  assert.equal(
    buildOpenPricesUrl({ currency: 'usd', page: 2, size: 500 }),
    'https://prices.openfoodfacts.org/api/v1/prices?currency=USD&size=100&page=2&order_by=-date'
  )
  assert.match(buildOpenPricesUrl({ page: 0, size: -5 }), /size=50&page=1/)
  assert.equal(openPricesItemUrl(381512), 'https://prices.openfoodfacts.org/api/v1/prices/381512')
  assert.equal(openPricesItemUrl(null), '')
})

test('openPricesUnit maps observed units and defaults to per item', () => {
  assert.equal(openPricesUnit('KILOGRAM', 'PHP'), 'PHP/kg')
  assert.equal(openPricesUnit('LITER', 'PHP'), 'PHP/L')
  assert.equal(openPricesUnit('UNIT', 'PHP'), 'PHP/item')
  assert.equal(openPricesUnit(null, 'PHP'), 'PHP/item')
  assert.equal(openPricesUnit(undefined, 'USD'), 'USD/item')
})

test('openPricesCategory uses keyword heuristics with Food as the default', () => {
  assert.equal(openPricesCategory({ product: { product_name: 'Paracetamol 500mg' } }), 'Health')
  assert.equal(openPricesCategory({ product: { product_name: 'Diesel' } }), 'Transport')
  assert.equal(openPricesCategory({ product: { product_name: 'Meralco electricity bill' } }), 'Bills')
  assert.equal(openPricesCategory({ product: { product_name: 'Notebook 80 leaves' } }), 'Education')
  assert.equal(openPricesCategory({ product: { product_name: 'Board game' } }), 'Fun')
  assert.equal(openPricesCategory({ product: { product_name: 'Tyeso Tumbler (Green)' } }), 'Shopping')
  assert.equal(openPricesCategory({ product: { product_name: 'Home garden hose', categories_tags: ['en:home-garden'] } }), 'Shopping')
  assert.equal(openPricesCategory({ product: { product_name: 'Gardenia Wheat Bread', categories_tags: ['en:breads'] } }), 'Food')
})

test('normalizeOpenPricesItems skips unusable rows honestly', () => {
  const payload = {
    items: [
      {
        id: 1,
        product: { product_name: 'Gardenia Wheat Bread', categories_tags: ['en:breads'] },
        price: 65.5,
        currency: 'PHP',
        date: '2026-12-23T08:30:00Z',
        price_per: 'UNIT',
        location: { osm_name: '7-Eleven', osm_address_city: 'Manila', osm_address_country_code: 'PH' }
      },
      {
        id: 2,
        product: { product_name: 'Cooking Oil' },
        price: 80,
        currency: 'PHP',
        date: '2026-11-02',
        price_per: 'LITER',
        location: { osm_name: 'Puregold', osm_address_city: 'Quezon City' }
      },
      { id: 3, product: { product_name: '' }, price: 10, currency: 'PHP', date: '2026-12-01' },
      { id: 4, product: { product_name: 'No price' }, price: null, currency: 'PHP', date: '2026-12-01' },
      { id: 5, product: { product_name: 'Bad date' }, price: 10, currency: 'PHP', date: 'not-a-date' },
      { id: 6, product: { product_name: 'Foreign' }, price: 10, currency: 'USD', date: '2026-12-01' },
      null
    ]
  }
  const { rows, skipped } = normalizeOpenPricesItems(payload, { currency: 'PHP' })
  assert.equal(rows.length, 2)
  assert.deepEqual(rows[0], {
    category: 'Food',
    item: 'Gardenia Wheat Bread',
    region: '7-Eleven, Manila',
    period: '2026-12',
    value: 65.5,
    unit: 'PHP/item',
    source_url: 'https://prices.openfoodfacts.org/api/v1/prices/1',
    observed_at: '2026-12-23'
  })
  assert.equal(rows[1].unit, 'PHP/L')
  assert.equal(rows[1].period, '2026-11')
  assert.equal(rows[1].category, 'Food')
  assert.equal(skipped.length, 5)
  assert.deepEqual(
    skipped.map(item => item.reason),
    ['Missing product name', 'Missing or invalid price', 'Missing or invalid date', 'Different currency', 'Invalid entry']
  )
})

test('normalizeOpenPricesItems handles a missing or malformed payload', () => {
  assert.deepEqual(normalizeOpenPricesItems(null), { rows: [], skipped: [] })
  assert.deepEqual(normalizeOpenPricesItems({ items: 'nope' }), { rows: [], skipped: [] })
})

test('barcode validation and Open Food Facts URL', () => {
  assert.equal(normalizeBarcode(' 3017-6204 22003 '), OPEN_FOOD_FACTS_TEST_BARCODE)
  assert.equal(isValidBarcode(OPEN_FOOD_FACTS_TEST_BARCODE), true)
  assert.equal(isValidBarcode('12345678'), true)
  assert.equal(isValidBarcode('1234567'), false)
  assert.equal(isValidBarcode('123456789012345'), false)
  assert.equal(isValidBarcode('30176204220ab'), false)
  assert.equal(
    buildOpenFoodFactsUrl(OPEN_FOOD_FACTS_TEST_BARCODE),
    'https://world.openfoodfacts.org/api/v2/product/3017620422003?fields=code,product_name,brands,quantity,categories_tags,nutrition_grades,image_url'
  )
})

test('normalizeOpenFoodFactsProduct normalizes a found product', () => {
  const product = normalizeOpenFoodFactsProduct({
    status: 1,
    code: '3017620422003',
    product: {
      code: '3017620422003',
      product_name: 'Nutella',
      brands: 'Ferrero, Nutella',
      quantity: '400 g e',
      categories_tags: ['en:breakfasts', 'en:chocolate-spreads', 'fr:pates-a-tartiner', 'en:breakfasts'],
      nutrition_grades: 'e',
      image_url: 'https://images.openfoodfacts.org/example.jpg'
    }
  })
  assert.ok(product)
  assert.equal(product.code, '3017620422003')
  assert.equal(product.name, 'Nutella')
  assert.equal(product.brand, 'Ferrero, Nutella')
  assert.equal(product.quantity, '400 g e')
  assert.equal(product.nutritionGrade, 'E')
  assert.deepEqual(product.categories, ['Breakfasts', 'Chocolate spreads', 'Pates a tartiner'])
  assert.equal(product.imageUrl, 'https://images.openfoodfacts.org/example.jpg')
  assert.equal(product.productUrl, 'https://world.openfoodfacts.org/product/3017620422003')
})

test('normalizeOpenFoodFactsProduct returns null when no product was found', () => {
  assert.equal(normalizeOpenFoodFactsProduct({ status: 0, status_verbose: 'product not found' }), null)
  assert.equal(normalizeOpenFoodFactsProduct({ status: 1 }), null)
  assert.equal(normalizeOpenFoodFactsProduct(null), null)
})

const PSA_METADATA = {
  title: 'Consumer Price Index for All Income Households by Commodity Group (2018=100)',
  variables: [
    {
      code: 'Geolocation',
      values: ['0', '1', '2'],
      valueTexts: ['PHILIPPINES', '..National Capital Region (NCR)', '....City of Baguio']
    },
    {
      code: 'Commodity Description',
      values: ['0', '1', '2'],
      valueTexts: ['0 - ALL ITEMS', '01 - FOOD AND NON-ALCOHOLIC BEVERAGES', '07 - TRANSPORT']
    },
    { code: 'Year', values: ['0', '1'], valueTexts: ['2025', '2026'] },
    { code: 'Period', values: ['0', '1', '2'], valueTexts: ['Jan', 'Feb', 'Ave'] }
  ]
}

test('psaOpenstatSelection picks the Philippines, top-level groups and recent years', () => {
  const selection = psaOpenstatSelection(PSA_METADATA)
  assert.deepEqual(selection, {
    geoCode: '0',
    groupCodes: ['1', '2'],
    yearCodes: ['0', '1'],
    periodCodes: ['0', '1']
  })
  const query = buildPsaOpenstatQuery(selection)
  assert.equal(query.response.format, 'json')
  assert.deepEqual(query.query[0], { code: 'Geolocation', selection: { filter: 'item', values: ['0'] } })
  assert.deepEqual(query.query[2], { code: 'Year', selection: { filter: 'item', values: ['0', '1'] } })
  assert.equal(PSA_OPENSTAT_TABLE_URL, 'https://openstat.psa.gov.ph/PXWeb/api/v1/en/DB/2M/PI/CPI/2018NEW/0012M4ACP22.px')
  assert.equal(psaOpenstatSelection(null), null)
})

test('psaOpenstatCategory maps top-level COICOP divisions to budget categories', () => {
  assert.equal(psaOpenstatCategory('01 - FOOD AND NON-ALCOHOLIC BEVERAGES'), 'Food')
  assert.equal(psaOpenstatCategory('04 - HOUSING, WATER, ELECTRICITY, GAS, AND OTHER FUELS'), 'Bills')
  assert.equal(psaOpenstatCategory('06 - HEALTH'), 'Health')
  assert.equal(psaOpenstatCategory('07 - TRANSPORT'), 'Transport')
  assert.equal(psaOpenstatCategory('10 - EDUCATION SERVICES'), 'Education')
  assert.equal(psaOpenstatCategory('99 - UNKNOWN'), 'Other')
})

test('normalizePsaOpenstatCpi returns the latest complete month as reference rows', () => {
  const payload = {
    columns: [
      { code: 'Geolocation' }, { code: 'Commodity Description' }, { code: 'Year' }, { code: 'Period' }, { code: 'CPI' }
    ],
    data: [
      { key: ['0', '1', '0', '0'], values: ['135.3'] },
      { key: ['0', '2', '0', '0'], values: ['130'] },
      { key: ['0', '1', '1', '0'], values: ['138.7'] },
      { key: ['0', '2', '1', '0'], values: ['151.7'] },
      { key: ['0', '1', '1', '1'], values: ['..'] },
      { key: ['0', '2', '1', '1'], values: ['..'] },
      { key: ['0', '1', '1', '2'], values: ['140'] },
      { key: ['1', '1', '1', '0'], values: ['120'] }
    ]
  }
  const { rows, skipped, period } = normalizePsaOpenstatCpi(payload, PSA_METADATA)
  assert.equal(period, '2026-01')
  assert.equal(rows.length, 2)
  assert.deepEqual(rows[0], {
    category: 'Food',
    item: 'CPI: Food and non-alcoholic beverages',
    region: 'Philippines',
    period: '2026-01',
    value: 138.7,
    unit: 'index (2018=100)',
    observed_at: '2026-01-31',
    source_url: ''
  })
  assert.equal(rows[1].category, 'Transport')
  assert.equal(rows[1].item, 'CPI: Transport')
  assert.equal(rows[1].value, 151.7)
  assert.deepEqual(
    skipped.map(item => item.reason),
    ['Missing or invalid value', 'Missing or invalid value', 'Outside selected location']
  )
})

test('psaOpenstatLocations lists official areas with their level', () => {
  const locations = psaOpenstatLocations(PSA_METADATA)
  assert.deepEqual(locations, [
    { code: '0', label: 'Philippines', name: 'Philippines', level: 0 },
    { code: '1', label: 'NCR', name: 'National Capital Region (NCR)', level: 1 },
    { code: '2', label: 'Baguio City', name: 'City of Baguio', level: 2 }
  ])
  assert.deepEqual(resolvePsaOpenstatLocation(PSA_METADATA, { code: '1', label: 'x' }), {
    code: '1',
    label: 'NCR',
    name: 'National Capital Region (NCR)'
  })
  assert.deepEqual(resolvePsaOpenstatLocation(PSA_METADATA, { label: 'city of baguio' }), {
    code: '2',
    label: 'Baguio City',
    name: 'City of Baguio'
  })
  assert.deepEqual(resolvePsaOpenstatLocation(PSA_METADATA, { code: '99', label: 'Unknown' }), {
    code: '0',
    label: 'Philippines',
    name: 'Philippines'
  })
  assert.deepEqual(psaOpenstatLocations(null), [])
})

test('normalizePsaOpenstatCpi keeps rows for the selected official area', () => {
  const payload = {
    columns: [
      { code: 'Geolocation' }, { code: 'Commodity Description' }, { code: 'Year' }, { code: 'Period' }, { code: 'CPI' }
    ],
    data: [
      { key: ['1', '1', '1', '0'], values: ['140.1'] },
      { key: ['0', '1', '1', '0'], values: ['138.7'] }
    ]
  }
  const { rows, skipped, period } = normalizePsaOpenstatCpi(payload, PSA_METADATA, {
    location: { code: '1', label: 'National Capital Region (NCR)' }
  })
  assert.equal(period, '2026-01')
  assert.equal(rows.length, 1)
  assert.equal(rows[0].region, 'NCR')
  assert.equal(rows[0].value, 140.1)
  assert.deepEqual(skipped.map(item => item.reason), ['Outside selected location'])
})

test('openPricesMatchesLocation filters items by place name', () => {
  const ncrItem = { location: { osm_address_city: 'Quezon City', osm_display_name: 'The Marketplace, Quezon City, Metro Manila, Philippines' } }
  const regionItem = { location: { osm_address_city: 'Calamba', osm_display_name: 'Puremart, Calamba, Laguna, Calabarzon, Philippines' } }
  const visayasItem = { location: { osm_address_city: 'Tacloban', osm_display_name: 'Pab\'s Barberya, Tacloban, Eastern Visayas, Philippines' } }
  assert.equal(openPricesMatchesLocation(ncrItem, { label: 'Philippines' }), true)
  assert.equal(openPricesMatchesLocation(ncrItem, { label: 'National Capital Region (NCR)' }), true)
  assert.equal(openPricesMatchesLocation(ncrItem, { label: 'NCR', name: 'National Capital Region (NCR)' }), true)
  assert.equal(openPricesMatchesLocation(ncrItem, { label: 'NCR' }), true)
  assert.equal(openPricesMatchesLocation(ncrItem, { label: 'Outside NCR', name: 'Areas Outside National Capital Region (AONCR)' }), false)
  assert.equal(openPricesMatchesLocation(regionItem, { label: 'National Capital Region (NCR)' }), false)
  assert.equal(openPricesMatchesLocation(regionItem, { label: 'Region IV-A (CALABARZON)' }), true)
  assert.equal(openPricesMatchesLocation(visayasItem, { label: 'Region VIII (Eastern Visayas)' }), true)
  assert.equal(openPricesMatchesLocation(ncrItem, { label: 'Areas Outside National Capital Region (AONCR)' }), false)
  assert.equal(openPricesMatchesLocation(regionItem, { label: 'Areas Outside National Capital Region (AONCR)' }), true)
  assert.equal(openPricesMatchesLocation(regionItem, { label: 'Laguna' }), true)
  assert.equal(openPricesMatchesLocation(regionItem, { label: 'City of Baguio' }), false)
  assert.equal(openPricesMatchesLocation({}, { label: 'Laguna' }), false)
})

test('normalizeOpenPricesItems skips items outside the selected location', () => {
  const payload = {
    items: [
      {
        id: 1,
        product: { product_name: 'Bread' },
        price: 65,
        currency: 'PHP',
        date: '2026-12-23',
        price_per: 'UNIT',
        location: { osm_name: '7-Eleven', osm_address_city: 'Manila', osm_display_name: '7-Eleven, Manila, Metro Manila, Philippines' }
      },
      {
        id: 2,
        product: { product_name: 'Bread' },
        price: 70,
        currency: 'PHP',
        date: '2026-12-23',
        price_per: 'UNIT',
        location: { osm_name: 'Puremart', osm_address_city: 'Calamba', osm_display_name: 'Puremart, Calamba, Laguna, Calabarzon, Philippines' }
      }
    ]
  }
  const { rows, skipped } = normalizeOpenPricesItems(payload, {
    currency: 'PHP',
    location: { label: 'National Capital Region (NCR)' }
  })
  assert.equal(rows.length, 1)
  assert.equal(rows[0].region, '7-Eleven, Manila')
  assert.deepEqual(skipped.map(item => item.reason), ['Outside selected location'])
})

test('psaOpenstatSelection accepts a selected official area code', () => {
  const selection = psaOpenstatSelection(PSA_METADATA)
  const query = buildPsaOpenstatQuery({ ...selection, geoCode: '1' })
  assert.deepEqual(query.query[0], { code: 'Geolocation', selection: { filter: 'item', values: ['1'] } })
})

test('normalizePsaOpenstatCpi handles malformed payloads', () => {
  assert.deepEqual(normalizePsaOpenstatCpi(null, PSA_METADATA), { rows: [], skipped: [], period: '' })
  assert.deepEqual(normalizePsaOpenstatCpi({ columns: [], data: [] }, PSA_METADATA), { rows: [], skipped: [], period: '' })
})
