// OpenStreetMap store classification, Overpass query builder and normalization.
// Pure module: no network access here. Only verified brand/name patterns map to
// Puregold, Robinsons Supermarket and SM Supermarket. Other SM-affiliated
// formats (Savemore, Hypermarket, etc.) intentionally remain Other Grocery.

export const ELIGIBLE_SHOPS = ['supermarket', 'grocery', 'convenience', 'greengrocer', 'butcher', 'seafood', 'deli', 'bakery']

export function classifyStoreName(name = '', brand = '') {
  const haystack = `${brand || ''} ${name || ''}`.toLowerCase().replace(/\s+/g, ' ').trim()
  if (!haystack) return { categoryKey: 'other_grocery', verified: false, hint: '' }
  if (/\bpuregold\b/.test(haystack)) return { categoryKey: 'puregold', verified: true, hint: 'Puregold brand match' }
  if (/\brobinsons\s+supermarket\b/.test(haystack)) return { categoryKey: 'robinsons_supermarket', verified: true, hint: 'Robinsons Supermarket brand match' }
  if (/\bsm\s+supermarket\b/.test(haystack) || /\bsupermarket\s+sm\b/.test(haystack)) return { categoryKey: 'sm_supermarket', verified: true, hint: 'SM Supermarket brand match' }
  if (/\b(sm|savemore|sm hypermarket|hypermarket|waltermart|robinsons easymart|puregold jr)\b/.test(haystack)) {
    return { categoryKey: 'other_grocery', verified: false, hint: 'Affiliated or unverified format kept under Other Grocery Stores' }
  }
  return { categoryKey: 'other_grocery', verified: false, hint: 'Independent or other eligible grocery' }
}

export function buildOverpassQuery({ latitude, longitude, radiusMeters = 5000, timeoutSeconds = 25 } = {}) {
  const lat = Number(latitude)
  const lng = Number(longitude)
  const radius = Math.max(500, Math.min(50000, Math.round(Number(radiusMeters) || 5000)))
  const timeout = Math.max(5, Math.min(60, Math.round(Number(timeoutSeconds) || 25)))
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    throw new Error('Valid latitude and longitude are required for nearby store search.')
  }
  const shopRegex = ELIGIBLE_SHOPS.join('|')
  return [
    `[out:json][timeout:${timeout}];`,
    '(',
    `  nwr["shop"~"^(${shopRegex})$"](around:${radius},${lat},${lng});`,
    `  nwr["brand"~"Puregold|Robinsons Supermarket|SM Supermarket",i](around:${radius},${lat},${lng});`,
    ');',
    'out center tags;'
  ].join('\n')
}

export function buildOverpassEndpoint() {
  return 'https://overpass-api.de/api/interpreter'
}

export function buildOsrmRouteUrl(from, to) {
  const a = `${Number(from.longitude)},${Number(from.latitude)}`
  const b = `${Number(to.longitude)},${Number(to.latitude)}`
  if (![from.latitude, from.longitude, to.latitude, to.longitude].every(Number.isFinite)) return ''
  return `https://router.project-osrm.org/route/v1/driving/${a};${b}?overview=false&alternatives=false&steps=false`
}

export function haversineKm(a, b) {
  const lat1 = Number(a?.latitude)
  const lng1 = Number(a?.longitude)
  const lat2 = Number(b?.latitude)
  const lng2 = Number(b?.longitude)
  if (![lat1, lng1, lat2, lng2].every(Number.isFinite)) return null
  const toRad = value => (value * Math.PI) / 180
  const dLat = toRad(lat2 - lat1)
  const dLng = toRad(lng2 - lng1)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2
  return Math.round(6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h)) * 100) / 100
}

function composeAddress(tags = {}) {
  const parts = [
    tags['addr:housenumber'],
    tags['addr:street'],
    tags['addr:barangay'],
    tags['addr:suburb'],
    tags['addr:city'] || tags['addr:town'] || tags['addr:municipality'],
    tags['addr:province'],
    tags['addr:postcode']
  ].map(part => String(part || '').trim()).filter(Boolean)
  return parts.length ? [...new Set(parts)].join(', ') : String(tags['addr:full'] || '').trim()
}

function estimateStoreStatus(tags = {}) {
  if (tags['disused:shop'] || tags['abandoned:shop'] || tags['shop'] === 'vacant') return 'closed'
  if (tags['opening_date'] && tags['opening_date'] > new Date().toISOString().slice(0, 10)) return 'opening_soon'
  return 'open_or_unknown'
}

// Converts an Overpass element to a branch candidate. Returns null when the
// element lacks a name, coordinates or an eligible shop tag.
export function normalizeOsmElement(element = {}) {
  if (!element || !element.tags) return null
  const tags = element.tags
  const shop = String(tags.shop || '').toLowerCase()
  const branded = /puregold|robinsons supermarket|sm supermarket/i.test(`${tags.brand || ''} ${tags.name || ''}`)
  if (shop && !ELIGIBLE_SHOPS.includes(shop) && !branded) return null
  const name = String(tags.name || tags.brand || '').trim()
  const latitude = Number(element.lat ?? element.center?.lat)
  const longitude = Number(element.lon ?? element.center?.lon)
  if (!name || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return null
  const classification = classifyStoreName(name, tags.brand || tags.operator || '')
  const type = element.type || 'node'
  const externalId = `osm:${type}/${element.id}`
  const branchMatch = name.match(/\s[-–—]\s*(.+)$/)
  const branchName = String(tags.branch || branchMatch?.[1] || tags['addr:street'] || '').trim()
  return {
    category_key: classification.categoryKey,
    name,
    branch_name: branchName,
    address: composeAddress(tags),
    latitude,
    longitude,
    phone: String(tags.phone || tags['contact:phone'] || '').trim(),
    website: String(tags.website || tags['contact:website'] || '').trim(),
    opening_hours: String(tags.opening_hours || '').trim(),
    opening_hours_source: tags.opening_hours ? 'OpenStreetMap opening_hours tag' : '',
    business_status: estimateStoreStatus(tags),
    source: 'openstreetmap',
    source_url: `https://www.openstreetmap.org/${type}/${element.id}`,
    external_id: externalId,
    metadata: {
      osm_type: type,
      osm_id: element.id,
      shop: tags.shop || '',
      brand: tags.brand || '',
      operator: tags.operator || '',
      classification_hint: classification.hint,
      classification_verified: classification.verified,
      cuisine: tags.cuisine || '',
      wheelchair: tags.wheelchair || '',
      rawOpeningHours: tags.opening_hours || ''
    }
  }
}

export function normalizeOverpassResponse(payload = {}) {
  const elements = Array.isArray(payload?.elements) ? payload.elements : []
  const seen = new Set()
  const branches = []
  for (const element of elements) {
    const branch = normalizeOsmElement(element)
    if (!branch || seen.has(branch.external_id)) continue
    seen.add(branch.external_id)
    branches.push(branch)
  }
  return branches
}

export function normalizeOsrmDistanceMeters(payload = {}) {
  const route = Array.isArray(payload?.routes) ? payload.routes[0] : null
  const distance = Number(route?.distance)
  if (!Number.isFinite(distance) || distance < 0) return null
  const duration = Number(route?.duration)
  return {
    distanceKm: Math.round((distance / 1000) * 100) / 100,
    durationMinutes: Number.isFinite(duration) ? Math.round(duration / 60) : null
  }
}
