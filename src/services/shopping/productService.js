// Product catalog service: products, variants, identifiers, search, barcode
// lookup and ingestion of external catalog data. Matching never treats
// different package sizes as identical products.
import * as shoppingRepo from 'src/database/repositories/shoppingRepository'
import { normalizeIdentifier, searchMatchScore, compareProducts, normalizeProductText } from 'src/utils/shopping/productMatching'
import { normalizeUnit } from 'src/utils/shopping/units'
import { isValidBarcode, normalizeBarcode } from 'src/utils/connectors'
import { lookupOpenFoodFactsProduct } from 'src/services/IntegrationService'

export async function listCategories() {
  const rows = await shoppingRepo.listShoppingCategories()
  return {
    top: rows.filter(row => !row.parent_slug),
    children: rows.filter(row => row.parent_slug),
    all: rows
  }
}

export async function listEstablishmentCategories() {
  return shoppingRepo.listEstablishmentCategories()
}

export function parsePackageQuantity(text, fallbackUnit = 'pc') {
  const raw = String(text || '').trim().toLowerCase()
  const match = raw.match(/(\d+(?:[.,]\d+)?)\s*(kg|kilos?|kilograms?|g|grams?|l|liters?|litres?|ml|pcs?|pieces?|packs?|packs?|cans?|bottles?|sachets?|rolls?|bars?|tubs?)/i)
  if (!match) return { package_quantity: 1, unit: normalizeUnit(fallbackUnit) }
  const quantity = Number(match[1].replace(',', '.'))
  return {
    package_quantity: Number.isFinite(quantity) && quantity > 0 ? quantity : 1,
    unit: normalizeUnit(match[2])
  }
}

function mapOpenFoodFactsCategory(categories = []) {
  const text = (categories || []).join(' ').toLowerCase()
  if (/beverage|drink|water|juice|soda|coffee|tea/.test(text)) return 'beverages'
  if (/snack|biscuit|cookie|chip|candy|chocolate/.test(text)) return 'snacks'
  if (/dairy|milk|cheese|yogurt/.test(text)) return 'dairy'
  if (/meat|chicken|pork|beef|poultry/.test(text)) return 'meat_poultry'
  if (/seafood|fish|frozen/.test(text)) return /frozen/.test(text) ? 'frozen' : 'seafood'
  if (/bread|bakery|cake|pastry/.test(text)) return 'bakery'
  if (/rice|grain|cereal|flour|pasta|noodle/.test(text)) return 'rice_grains'
  if (/oil|vinegar|condiment|sauce|spice/.test(text)) return 'condiments'
  if (/canned|preserved/.test(text)) return 'canned_goods'
  if (/fruit/.test(text)) return 'fruits'
  if (/vegetable/.test(text)) return 'vegetables'
  return 'grocery_essentials'
}

export async function searchCatalog({ query = '', categorySlug = '', limit = 60 } = {}) {
  const text = String(query || '').trim()
  const wantedCategory = String(categorySlug || '').trim()
  let allowedSlugs = null
  if (wantedCategory) {
    const categories = await shoppingRepo.listShoppingCategories().catch(() => [])
    allowedSlugs = new Set([wantedCategory, ...categories.filter(cat => cat.parent_slug === wantedCategory).map(cat => cat.slug)])
  }
  const variants = await shoppingRepo.listVariants({
    categorySlug: '',
    queryText: text,
    limit: Math.max(wantedCategory ? 400 : 120, Number(limit) * 3 || 180)
  })
  const filtered = wantedCategory
    ? variants.filter(variant => allowedSlugs.has(variant.category_slug) || variant.category_slug.startsWith(`${wantedCategory}_`))
    : variants
  const ranked = filtered
    .map(variant => ({ variant, match: text ? searchMatchScore(text, variant) : { score: wantedCategory ? 0.6 : 0.4, match: true, reason: 'Category listing' } }))
    .filter(item => !text || item.match.match)
    .sort((a, b) => b.match.score - a.match.score || String(a.variant.product_name).localeCompare(String(b.variant.product_name)))
    .slice(0, Math.max(1, Number(limit) || 60))
  return ranked.map(item => ({ ...item.variant, _match: item.match }))
}

export async function getProductDetail(id) {
  const product = await shoppingRepo.getProduct(id)
  if (!product) return null
  const variants = await shoppingRepo.listVariants({ productId: id, limit: 100 })
  const withIdentifiers = []
  for (const variant of variants) {
    withIdentifiers.push({ ...variant, identifiers: await shoppingRepo.getVariantIdentifiers(variant.id) })
  }
  return { ...product, variants: withIdentifiers }
}

export async function createProductWithVariant(form = {}) {
  const name = String(form.product_name || form.name || '').trim()
  if (!name) throw new Error('Product name is required.')
  const categorySlug = String(form.category_slug || 'other').trim() || 'other'
  const brand = String(form.brand || '').trim()
  const packageQuantity = Number(form.package_quantity) > 0 ? Number(form.package_quantity) : 1
  const unit = normalizeUnit(form.unit || 'pc')
  const barcode = String(form.barcode || '').trim()
  const sku = String(form.sku || '').trim()
  if (barcode) {
    const existing = await shoppingRepo.findVariantByIdentifier('barcode', normalizeIdentifier(barcode))
    if (existing) return { variant: existing, created: false, duplicate: true }
  }
  const product = await shoppingRepo.createProduct({
    name, brand, category_slug: categorySlug, description: form.description || '', image_url: form.image_url || '', unit
  })
  const variant = await shoppingRepo.createVariant(product.id, {
    name, variant_label: form.variant_label || '', package_quantity: packageQuantity, unit,
    barcode, sku, retailer_product_id: form.retailer_product_id || '', specifications: form.specifications || {},
    image_url: form.image_url || ''
  })
  if (barcode) await shoppingRepo.createProductIdentifier({ variant_id: variant.id, type: 'barcode', value: barcode, normalized_value: normalizeIdentifier(barcode), source: form.source || 'manual' })
  if (sku) await shoppingRepo.createProductIdentifier({ variant_id: variant.id, type: 'sku', value: sku, normalized_value: normalizeIdentifier(sku), source: form.source || 'manual' })
  return { product, variant, created: true, duplicate: false }
}

async function findComparableExisting(candidate) {
  if (candidate.barcode) {
    const byBarcode = await shoppingRepo.findVariantByIdentifier('barcode', normalizeIdentifier(candidate.barcode))
    if (byBarcode) return byBarcode
  }
  const queryText = candidate.product_name || candidate.name || ''
  if (!queryText) return null
  const rows = await shoppingRepo.listVariants({ queryText: queryText.split(/\s+/).slice(0, 2).join(' '), limit: 40 })
  for (const row of rows) {
    const result = compareProducts({
      barcode: candidate.barcode || '',
      sku: candidate.sku || '',
      brand: candidate.brand || '',
      product_name: candidate.product_name || candidate.name,
      package_quantity: candidate.package_quantity,
      unit: candidate.unit,
      variant_label: candidate.variant_label || ''
    }, {
      barcode: row.barcode,
      sku: row.sku,
      brand: row.brand,
      product_name: row.product_name,
      package_quantity: row.package_quantity,
      unit: row.unit,
      variant_label: row.variant_label
    })
    if (result.comparable) return row
  }
  return null
}

// Finds an existing comparable catalog variant or creates a new product +
// variant. Returns { variant, created }.
export async function ingestCatalogProduct(candidate = {}) {
  const name = String(candidate.product_name || candidate.name || '').trim().slice(0, 200)
  if (!name) throw new Error('A product name is required.')
  const normalized = {
    product_name: name,
    brand: String(candidate.brand || '').trim().slice(0, 120),
    category_slug: String(candidate.category_slug || candidate.categorySlug || 'other').trim().slice(0, 80),
    variant_label: String(candidate.variant_label || '').trim().slice(0, 120),
    package_quantity: Number(candidate.package_quantity) > 0 ? Number(candidate.package_quantity) : 1,
    unit: normalizeUnit(candidate.unit || 'pc'),
    barcode: String(candidate.barcode || '').trim().slice(0, 80),
    sku: String(candidate.sku || '').trim().slice(0, 100),
    image_url: String(candidate.image_url || candidate.imageUrl || '').slice(0, 500),
    specifications: candidate.specifications && typeof candidate.specifications === 'object' ? candidate.specifications : {}
  }
  const existing = await findComparableExisting(normalized)
  if (existing) {
    if (normalized.image_url && !existing.product_image_url) {
      await shoppingRepo.updateProduct(existing.product_id, { image_url: normalized.image_url }).catch(() => {})
    }
    if (normalized.barcode && !existing.barcode) {
      await shoppingRepo.updateVariant(existing.id, { barcode: normalized.barcode }).catch(() => {})
      await shoppingRepo.createProductIdentifier({ variant_id: existing.id, type: 'barcode', value: normalized.barcode, normalized_value: normalizeIdentifier(normalized.barcode), source: candidate.source || 'catalog' }).catch(() => {})
    }
    return { variant: await shoppingRepo.getVariant(existing.id), created: false }
  }
  const product = await shoppingRepo.createProduct({
    name: normalized.product_name,
    brand: normalized.brand,
    category_slug: normalized.category_slug,
    description: String(candidate.description || '').slice(0, 2000),
    image_url: normalized.image_url,
    unit: normalized.unit
  })
  const variant = await shoppingRepo.createVariant(product.id, {
    name: normalized.product_name,
    variant_label: normalized.variant_label,
    package_quantity: normalized.package_quantity,
    unit: normalized.unit,
    barcode: normalized.barcode,
    sku: normalized.sku,
    image_url: normalized.image_url,
    specifications: normalized.specifications
  })
  if (normalized.barcode) {
    await shoppingRepo.createProductIdentifier({ variant_id: variant.id, type: 'barcode', value: normalized.barcode, normalized_value: normalizeIdentifier(normalized.barcode), source: candidate.source || 'catalog' })
  }
  if (normalized.sku) {
    await shoppingRepo.createProductIdentifier({ variant_id: variant.id, type: 'sku', value: normalized.sku, normalized_value: normalizeIdentifier(normalized.sku), source: candidate.source || 'catalog' })
  }
  return { variant, created: true }
}

export async function lookupBarcode(rawBarcode) {
  const code = normalizeBarcode(rawBarcode)
  if (!isValidBarcode(code)) throw new Error('Enter a valid barcode (8 to 14 digits).')
  const local = await shoppingRepo.findVariantByIdentifier('barcode', normalizeIdentifier(code))
  if (local) return { variant: local, source: 'local_catalog', cached: true }
  const remote = await lookupOpenFoodFactsProduct(code)
  if (!remote) throw new Error(`No product found for barcode ${code}.`)
  const parsed = parsePackageQuantity(remote.quantity)
  const { variant } = await ingestCatalogProduct({
    product_name: remote.name,
    brand: remote.brand,
    category_slug: mapOpenFoodFactsCategory(remote.categories),
    variant_label: remote.quantity || '',
    package_quantity: parsed.package_quantity,
    unit: parsed.unit,
    barcode: remote.code || code,
    image_url: remote.imageUrl,
    description: (remote.categories || []).join(', '),
    specifications: { open_food_facts_categories: remote.categories || [], nutrition_grade: remote.nutritionGrade || '', product_url: remote.productUrl || '' },
    source: 'open_food_facts'
  })
  await shoppingRepo.createProductIdentifier({ variant_id: variant.id, type: 'open_food_facts', value: remote.code || code, normalized_value: normalizeIdentifier(remote.code || code), source: 'open_food_facts' }).catch(() => {})
  return { variant, source: 'open_food_facts', cached: false, remote }
}

// Lightweight catalog search helpers for tests/UI filters.
export function normalizeProductQuery(value) {
  return normalizeProductText(value)
}
