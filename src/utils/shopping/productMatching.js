// Product matching and comparability rules. Pure module.
// Products are only treated as comparable when identity signals match and
// package dimensions are compatible. Similar names with different sizes are
// never considered identical; unit prices are used instead.
import { normalizeUnit, unitsCompatible, convertQuantity } from './units.js'

const STOP_WORDS = new Set(['the', 'and', 'with', 'for', 'of', 'a', 'an', 'pack', 'packs', 'pc', 'pcs', 'piece', 'pieces'])

export function normalizeProductText(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function tokenizeProduct(value) {
  return normalizeProductText(value).split(' ').filter(token => token && !STOP_WORDS.has(token))
}

export function normalizeIdentifier(value) {
  return String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
}

function tokenSimilarity(a, b) {
  const left = new Set(tokenizeProduct(a))
  const right = new Set(tokenizeProduct(b))
  if (!left.size || !right.size) return 0
  let shared = 0
  for (const token of left) if (right.has(token)) shared += 1
  return shared / Math.max(left.size, right.size)
}

// Compares a canonical product/variant against another. Returns comparability
// and a 0..1 match score for search/matching UI.
export function compareProducts(a = {}, b = {}) {
  const reasons = []
  const barcodeA = normalizeIdentifier(a.barcode)
  const barcodeB = normalizeIdentifier(b.barcode)
  if (barcodeA && barcodeB) {
    if (barcodeA === barcodeB) return { score: 1, comparable: true, reasons: ['Same barcode'] }
    return { score: 0, comparable: false, reasons: ['Different barcodes'] }
  }
  const skuA = normalizeIdentifier(a.sku)
  const skuB = normalizeIdentifier(b.sku)
  if (skuA && skuB && skuA === skuB) return { score: 0.98, comparable: true, reasons: ['Same SKU'] }

  const brandA = normalizeProductText(a.brand)
  const brandB = normalizeProductText(b.brand)
  if (brandA && brandB && brandA !== brandB) {
    return { score: 0.15, comparable: false, reasons: ['Different brands'] }
  }
  if (brandA && brandB) reasons.push('Same brand')

  const nameA = normalizeProductText(a.product_name || a.name)
  const nameB = normalizeProductText(b.product_name || b.name)
  const similarity = tokenSimilarity(nameA, nameB)
  const nameExact = nameA && nameB && nameA === nameB
  if (similarity < 0.5 && !nameExact) {
    return { score: similarity * 0.4, comparable: false, reasons: ['Different product names'] }
  }
  if (nameExact) reasons.push('Same product name')
  else reasons.push('Similar product name')

  const pkgA = Number(a.package_quantity)
  const pkgB = Number(b.package_quantity)
  const unitA = normalizeUnit(a.unit)
  const unitB = normalizeUnit(b.unit)
  const hasPackageA = Number.isFinite(pkgA) && pkgA > 0
  const hasPackageB = Number.isFinite(pkgB) && pkgB > 0
  if (hasPackageA && hasPackageB) {
    if (!unitsCompatible(unitA, unitB)) {
      return { score: similarity * 0.5, comparable: false, reasons: ['Different unit types'] }
    }
    const converted = convertQuantity(pkgA, unitA, unitB)
    if (converted === null || Math.abs(converted - pkgB) > Math.max(0.01, pkgB * 0.02)) {
      return { score: similarity * 0.7, comparable: false, reasons: ['Different package sizes'] }
    }
    reasons.push('Same package size')
  } else if (hasPackageA !== hasPackageB) {
    return { score: similarity * 0.6, comparable: false, reasons: ['Missing package size for comparison'] }
  }

  const attributes = ['variant_label', 'model', 'size', 'color', 'material', 'capacity']
  for (const key of attributes) {
    const left = normalizeProductText(a[key] ?? a.specifications?.[key])
    const right = normalizeProductText(b[key] ?? b.specifications?.[key])
    if (left && right && left !== right) {
      return { score: similarity * 0.6, comparable: false, reasons: [`Different ${key.replace('_', ' ')}`] }
    }
  }

  const score = Math.min(1, 0.55 + similarity * 0.35 + (brandA && brandB ? 0.1 : 0))
  return { score: Math.round(score * 100) / 100, comparable: true, reasons }
}

// Search ranking for a free-text query against a catalog product/variant row.
export function searchMatchScore(query, item = {}) {
  const normalizedQuery = normalizeProductText(query)
  if (!normalizedQuery) return { score: 0, match: false }
  const barcode = normalizeIdentifier(query)
  if (barcode && normalizeIdentifier(item.barcode) === barcode) return { score: 1, match: true, reason: 'Barcode match' }
  const haystack = normalizeProductText([
    item.product_name || item.name,
    item.brand,
    item.variant_label,
    item.category_slug,
    item.barcode,
    item.sku
  ].filter(Boolean).join(' '))
  if (!haystack) return { score: 0, match: false }
  if (haystack === normalizedQuery) return { score: 1, match: true, reason: 'Exact name match' }
  const queryTokens = tokenizeProduct(normalizedQuery)
  const hayTokens = new Set(tokenizeProduct(haystack))
  const matched = queryTokens.filter(token => hayTokens.has(token) || [...hayTokens].some(word => word.startsWith(token) || token.startsWith(word))).length
  const ratio = queryTokens.length ? matched / queryTokens.length : 0
  const includes = haystack.includes(normalizedQuery)
  const score = Math.min(1, (includes ? 0.55 : 0) + ratio * 0.45)
  return { score: Math.round(score * 100) / 100, match: score >= 0.45, reason: includes ? 'Name contains query' : 'Keyword match' }
}

// Checks whether two price candidates are comparable enough for side-by-side
// table highlighting. Different package sizes are comparable only through
// unit prices when the product identity itself matches.
export function comparableOffers(a = {}, b = {}) {
  if (a.variant_id && b.variant_id && Number(a.variant_id) === Number(b.variant_id)) {
    return { comparable: true, samePackage: true, reason: 'Same product variant' }
  }
  const comparison = compareProducts(a, b)
  return { comparable: comparison.comparable, samePackage: comparison.comparable, reason: comparison.reasons.join('; ') }
}
