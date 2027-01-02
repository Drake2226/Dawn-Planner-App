// Unit normalization and unit-price helpers for shopping. Pure module.
// Only well-known conversions are performed; unknown units stay separate so
// incompatible products are never compared as if they were the same.

const ALIASES = {
  g: 'g', gram: 'g', grams: 'g', gramme: 'g', grammes: 'g',
  kg: 'kg', kilo: 'kg', kilos: 'kg', kilogram: 'kg', kilograms: 'kg',
  mg: 'mg', milligram: 'mg', milligrams: 'mg',
  ml: 'ml', milliliter: 'ml', milliliters: 'ml', millilitre: 'ml', millilitres: 'ml',
  l: 'l', liter: 'l', liters: 'l', litre: 'l', litres: 'l',
  pc: 'pc', pcs: 'pc', piece: 'pc', pieces: 'pc', unit: 'pc', units: 'pc',
  dozen: 'dozen', dozens: 'dozen',
  pack: 'pack', packs: 'pack', packet: 'pack', packets: 'pack',
  can: 'can', cans: 'can', tin: 'can', tins: 'can',
  bottle: 'bottle', bottles: 'bottle',
  sachet: 'sachet', sachets: 'sachet',
  pouch: 'pouch', pouches: 'pouch',
  box: 'box', boxes: 'box',
  bag: 'bag', bags: 'bag',
  bundle: 'bundle', bundles: 'bundle',
  roll: 'roll', rolls: 'roll',
  bar: 'bar', bars: 'bar',
  tube: 'tube', tubes: 'tube',
  jar: 'jar', jars: 'jar',
  tray: 'tray', trays: 'tray',
  kgs: 'kg', lb: 'lb', lbs: 'lb', pound: 'lb', pounds: 'lb', oz: 'oz', ounce: 'oz', ounces: 'oz'
}

const DIMENSIONS = {
  g: { dimension: 'mass', base: 'g', factor: 1 },
  kg: { dimension: 'mass', base: 'g', factor: 1000 },
  mg: { dimension: 'mass', base: 'g', factor: 0.001 },
  lb: { dimension: 'mass', base: 'g', factor: 453.59237 },
  oz: { dimension: 'mass', base: 'g', factor: 28.349523125 },
  ml: { dimension: 'volume', base: 'ml', factor: 1 },
  l: { dimension: 'volume', base: 'ml', factor: 1000 },
  pc: { dimension: 'count', base: 'pc', factor: 1 },
  dozen: { dimension: 'count', base: 'pc', factor: 12 }
}

export function normalizeUnit(value) {
  const raw = String(value ?? '').trim().toLowerCase().replace(/\./g, '')
  if (!raw) return 'pc'
  return ALIASES[raw] || raw
}

export function unitInfo(unit) {
  const normalized = normalizeUnit(unit)
  const known = DIMENSIONS[normalized]
  if (known) return { unit: normalized, dimension: known.dimension, base: known.base, factor: known.factor, known: true }
  return { unit: normalized, dimension: normalized, base: normalized, factor: 1, known: false }
}

export function unitsCompatible(a, b) {
  return unitInfo(a).dimension === unitInfo(b).dimension
}

// Converts a quantity from one unit to another inside the same dimension.
// Returns null when the units are not safely convertible.
export function convertQuantity(value, fromUnit, toUnit) {
  const amount = Number(value)
  if (!Number.isFinite(amount)) return null
  const from = unitInfo(fromUnit)
  const to = unitInfo(toUnit)
  if (from.dimension !== to.dimension) return null
  if (!from.known || !to.known) {
    return from.unit === to.unit ? amount : null
  }
  return (amount * from.factor) / to.factor
}

export function displayUnit(unit) {
  const info = unitInfo(unit)
  if (info.dimension === 'mass') return 'kg'
  if (info.dimension === 'volume') return 'L'
  if (info.dimension === 'count') return 'pc'
  return info.unit
}

// Computes how many packages of `packageQuantity packageUnit` are needed to
// satisfy `requiredQuantity requiredUnit`. Returns null if not convertible.
export function packagesNeeded(requiredQuantity, requiredUnit, packageQuantity, packageUnit) {
  const required = Number(requiredQuantity)
  const pkgQty = Number(packageQuantity)
  if (!Number.isFinite(required) || required <= 0 || !Number.isFinite(pkgQty) || pkgQty <= 0) return null
  const convertedRequired = convertQuantity(required, requiredUnit, packageUnit)
  if (convertedRequired === null) return null
  const packages = Math.ceil((convertedRequired / pkgQty) - 1e-9)
  return packages > 0 ? packages : 1
}

// Normalized unit price in integer minor units for a package price. For mass
// and volume we normalize to per kg / per L so 1 kg and 5 kg packages compare.
// Returns { unitPriceMinor, normalizedUnit } or null when quantity is invalid.
export function unitPriceMinor(priceMinor, packageQuantity, packageUnit) {
  const price = Number(priceMinor)
  const qty = Number(packageQuantity)
  if (!Number.isFinite(price) || price < 0 || !Number.isFinite(qty) || qty <= 0) return null
  const info = unitInfo(packageUnit)
  let perUnitInPackageUnit = price / qty
  if (info.dimension === 'mass') {
    // per kg
    const kg = convertQuantity(qty, packageUnit, 'kg')
    if (!kg) return null
    return { unitPriceMinor: Math.round(price / kg), normalizedUnit: 'kg' }
  }
  if (info.dimension === 'volume') {
    const liters = convertQuantity(qty, packageUnit, 'l')
    if (!liters) return null
    return { unitPriceMinor: Math.round(price / liters), normalizedUnit: 'L' }
  }
  if (info.dimension === 'count') {
    const pcs = convertQuantity(qty, packageUnit, 'pc')
    if (!pcs) return null
    return { unitPriceMinor: Math.round(price / pcs), normalizedUnit: 'pc' }
  }
  return { unitPriceMinor: Math.round(perUnitInPackageUnit), normalizedUnit: info.unit }
}

export function formatQuantity(quantity, unit) {
  const qty = Number(quantity)
  if (!Number.isFinite(qty)) return ''
  const rounded = Number.isInteger(qty) ? String(qty) : String(Math.round(qty * 100) / 100)
  return `${rounded} ${normalizeUnit(unit)}`
}

export function parseQuantityText(text) {
  const match = String(text || '').trim().match(/^([\d,.]+)\s*([a-zA-Z]+)?/)
  if (!match) return { quantity: 1, unit: 'pc' }
  const quantity = Number(match[1].replace(/,/g, ''))
  return {
    quantity: Number.isFinite(quantity) && quantity > 0 ? quantity : 1,
    unit: normalizeUnit(match[2] || 'pc')
  }
}

// Parses pack sizes such as "1L", "500 ml", "6x500ml", or "2-pack".
// Multipliers are applied only for count-style or explicit pack syntax, and
// unknown text stays a single piece instead of being guessed.
export function parsePackSize(text) {
  const raw = String(text || '').trim().toLowerCase().replace(/,/g, '')
  if (!raw) return { quantity: 1, unit: 'pc' }
  const packOnly = raw.match(/^(\d+(?:\.\d+)?)\s*-?\s*(?:pack|packs|pc|pcs|pieces?)$/)
  if (packOnly) return { quantity: Math.max(1, Number(packOnly[1]) || 1), unit: 'pc' }
  const multi = raw.match(/(\d+)\s*[x×*]\s*(\d+(?:\.\d+)?)\s*(kg|kilos?|kilograms?|g|grams?|mg|ml|milliliters?|l|liters?|litres?|pcs?|pieces?|pack|packs)?/)
  if (multi) {
    const count = Math.max(1, Number(multi[1]) || 1)
    const amount = Number(multi[2]) || 1
    const unit = normalizeUnit(multi[3] || 'pc')
    return { quantity: count * amount, unit: unit === 'pack' ? 'pc' : unit }
  }
  const match = raw.match(/(\d+(?:\.\d+)?)\s*(kg|kilos?|kilograms?|g|grams?|mg|ml|milliliters?|l|liters?|litres?|pcs?|pieces?|pack|packs)?/)
  if (!match) return { quantity: 1, unit: 'pc' }
  const quantity = Number(match[1]) || 1
  const unit = normalizeUnit(match[2] || 'pc')
  return { quantity: quantity > 0 ? quantity : 1, unit: unit === 'pack' ? 'pc' : unit }
}
