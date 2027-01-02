// Grocery store discovery service. Uses existing geolocation/Nominatim
// helpers, Overpass API for nearby establishments, OSRM for route estimates
// and SQLite caching. Missing business information is never fabricated.
import * as shoppingRepo from 'src/database/repositories/shoppingRepository'
import {
  getCurrentPosition,
  reverseGeocode,
  searchPlaces
} from 'src/services/LocationSearchService'
import {
  buildOsrmRouteUrl,
  buildOverpassEndpoint,
  buildOverpassQuery,
  haversineKm,
  normalizeOsrmDistanceMeters,
  normalizeOverpassResponse
} from 'src/utils/shopping/storeClassification'
import { ESTABLISHMENT_KEYS } from 'src/utils/shopping/constants'

const overpassCache = new Map()
const OVERPASS_MIN_INTERVAL_MS = 20000
const routeCache = new Map()

export async function getDeviceLocation() {
  const position = await getCurrentPosition({ timeout: 12000 })
  let label = 'Current location'
  try {
    const reverse = await reverseGeocode(position.latitude, position.longitude)
    if (reverse?.address || reverse?.name) label = reverse.address || reverse.name
  } catch {
    label = 'Current location'
  }
  return {
    latitude: position.latitude,
    longitude: position.longitude,
    accuracy: position.accuracy || 0,
    label,
    source: 'device'
  }
}

export async function searchLocations(query, { limit = 6 } = {}) {
  const places = await searchPlaces(query, { limit })
  return places.map(place => ({
    latitude: place.latitude,
    longitude: place.longitude,
    label: place.address || place.name,
    name: place.name,
    address: place.address,
    source: 'nominatim'
  }))
}

export function normalizeManualLocation({ latitude, longitude, label = 'Selected location' } = {}) {
  const lat = Number(latitude)
  const lng = Number(longitude)
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    throw new Error('Enter a valid latitude and longitude (or search for a place).')
  }
  return { latitude: lat, longitude: lng, label: String(label || 'Selected location').slice(0, 240), source: 'manual' }
}

function withDistance(branch, center) {
  const distance = center ? haversineKm(center, branch) : null
  return { ...branch, distance_km: distance, distance_km_source: distance === null ? '' : 'straight-line' }
}

function sortBranches(branches) {
  return branches.slice().sort((a, b) => {
    const left = a.distance_km === null || a.distance_km === undefined ? Infinity : a.distance_km
    const right = b.distance_km === null || b.distance_km === undefined ? Infinity : b.distance_km
    return left - right || String(a.name).localeCompare(String(b.name))
  })
}

function boundingBox(center, radiusMeters) {
  const latDelta = radiusMeters / 111320
  const cos = Math.max(0.15, Math.cos((center.latitude * Math.PI) / 180))
  const lngDelta = radiusMeters / (111320 * cos)
  return {
    minLat: center.latitude - latDelta,
    maxLat: center.latitude + latDelta,
    minLng: center.longitude - lngDelta,
    maxLng: center.longitude + lngDelta
  }
}

export async function listCachedStores({ latitude = null, longitude = null, radiusMeters = null } = {}) {
  if (Number.isFinite(Number(latitude)) && Number.isFinite(Number(longitude)) && Number.isFinite(Number(radiusMeters))) {
    const center = { latitude: Number(latitude), longitude: Number(longitude) }
    const box = boundingBox(center, Number(radiusMeters))
    const rows = await shoppingRepo.listBranchesInBoundingBox({ ...box, limit: 2000 })
    const radiusKm = Number(radiusMeters) / 1000
    return sortBranches(rows.map(branch => withDistance(branch, center)).filter(branch => branch.distance_km !== null && branch.distance_km <= radiusKm))
  }
  const rows = await shoppingRepo.listGroceryBranches({ limit: 500 })
  return rows
}

async function fetchOverpass(url, query, fetchImpl) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('You are offline. Showing cached nearby stores with their last discovery timestamps.')
  }
  const doFetch = fetchImpl || globalThis.fetch
  if (typeof doFetch !== 'function') throw new Error('Network discovery is not available on this platform.')
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
  const timer = controller ? setTimeout(() => controller.abort(), 28000) : null
  try {
    const response = await doFetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', Accept: 'application/json' },
      body: `data=${encodeURIComponent(query)}`,
      signal: controller?.signal
    })
    if (!response.ok) throw new Error(`OpenStreetMap store discovery failed (${response.status}).`)
    return await response.json()
  } catch (error) {
    if (error?.name === 'AbortError') throw new Error('Nearby store discovery timed out. Cached stores are still available.')
    throw error instanceof Error ? error : new Error('Nearby store discovery failed.')
  } finally {
    if (timer) clearTimeout(timer)
  }
}

// Discovers nearby eligible grocery establishments and caches them in SQLite.
// Falls back to cached branches if Overpass is unavailable or offline.
export async function discoverNearbyStores({
  latitude,
  longitude,
  radiusMeters = 5000,
  refresh = true,
  locationLabel = '',
  fetchImpl = null
} = {}) {
  const center = normalizeManualLocation({ latitude, longitude, label: locationLabel })
  const radius = Math.max(500, Math.min(50000, Math.round(Number(radiusMeters) || 5000)))
  const cached = await listCachedStores({ latitude: center.latitude, longitude: center.longitude, radiusMeters: radius })
  const status = { key: 'openstreetmap_overpass', label: 'OpenStreetMap / Overpass', available: null, message: '', refreshed: false }
  if (!refresh) {
    return {
      center,
      radiusMeters: radius,
      stores: cached,
      cached: true,
      providerStatus: { ...status, available: cached.length ? true : null, message: cached.length ? 'Showing cached OpenStreetMap results.' : 'No cached stores for this area yet.' },
      timestamp: new Date().toISOString()
    }
  }
  const cacheKey = `${center.latitude.toFixed(3)},${center.longitude.toFixed(3)},${radius}`
  const previous = overpassCache.get(cacheKey)
  if (previous && Date.now() - previous.at < OVERPASS_MIN_INTERVAL_MS) {
    return {
      center,
      radiusMeters: radius,
      stores: cached,
      cached: true,
      providerStatus: { ...status, available: true, message: 'Using recent OpenStreetMap results to respect public service rate limits. Refresh again shortly.' },
      timestamp: new Date(previous.at).toISOString()
    }
  }
  try {
    const query = buildOverpassQuery({ latitude: center.latitude, longitude: center.longitude, radiusMeters: radius })
    const payload = await fetchOverpass(buildOverpassEndpoint(), query, fetchImpl)
    const normalized = normalizeOverpassResponse(payload)
    const saved = []
    for (const branch of normalized) {
      const stored = await shoppingRepo.upsertGroceryBranch(branch)
      saved.push(withDistance(stored, center))
    }
    overpassCache.set(cacheKey, { at: Date.now() })
    // Include previously cached branches in the radius that were not in this response.
    const merged = new Map()
    for (const branch of [...cached, ...saved]) {
      if (branch.distance_km !== null && branch.distance_km > radius / 1000) continue
      merged.set(String(branch.id), branch)
    }
    return {
      center,
      radiusMeters: radius,
      stores: sortBranches([...merged.values()]),
      cached: false,
      discovered: saved.length,
      providerStatus: {
        ...status,
        available: true,
        refreshed: true,
        message: normalized.length
          ? `Discovered ${normalized.length} eligible grocery establishment(s) from OpenStreetMap. Price availability is separate from discovery.`
          : 'OpenStreetMap returned no eligible grocery establishments in this radius. Try a larger radius or add a manual/community store later.'
      },
      timestamp: new Date().toISOString()
    }
  } catch (error) {
    return {
      center,
      radiusMeters: radius,
      stores: cached,
      cached: true,
      providerStatus: {
        ...status,
        available: false,
        message: `${String(error?.message || 'Nearby store discovery failed.')} Showing ${cached.length} cached store(s) instead.`
      },
      timestamp: new Date().toISOString()
    }
  }
}

export async function searchStores({ query = '', categoryKey = '' } = {}) {
  const categories = categoryKey && ESTABLISHMENT_KEYS.includes(categoryKey) ? [categoryKey] : ESTABLISHMENT_KEYS
  const rows = []
  for (const key of categories) {
    const found = await shoppingRepo.listGroceryBranches({ categoryKey: key, search: query, limit: 150 })
    rows.push(...found)
  }
  return rows
}

export async function getStoreBranch(id) {
  return shoppingRepo.getBranch(id)
}

export async function listStoresGroupedByCategory() {
  const rows = await shoppingRepo.listGroceryBranches({ limit: 500 })
  const groups = Object.fromEntries(ESTABLISHMENT_KEYS.map(key => [key, []]))
  for (const row of rows) {
    if (!groups[row.category_key]) groups[row.category_key] = []
    groups[row.category_key].push(row)
  }
  return groups
}

export async function getRouteEstimate(from, to) {
  if (!from || !to) return null
  const straight = haversineKm(from, to)
  const fallback = {
    distanceKm: straight,
    durationMinutes: null,
    source: 'straight-line distance estimate',
    available: false,
    note: 'Routing service unavailable; distance is a straight-line estimate.'
  }
  const url = buildOsrmRouteUrl(from, to)
  if (!url) return fallback
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return fallback
  const key = `${Number(from.latitude).toFixed(3)},${Number(from.longitude).toFixed(3)}->${Number(to.latitude).toFixed(3)},${Number(to.longitude).toFixed(3)}`
  const cached = routeCache.get(key)
  if (cached && Date.now() - cached.at < 10 * 60 * 1000) return cached.value
  const doFetch = globalThis.fetch
  if (typeof doFetch !== 'function') return fallback
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
  const timer = controller ? setTimeout(() => controller.abort(), 8000) : null
  try {
    const response = await doFetch(url, { headers: { Accept: 'application/json' }, signal: controller?.signal })
    if (!response.ok) throw new Error('route failed')
    const payload = await response.json()
    const normalized = normalizeOsrmDistanceMeters(payload)
    if (!normalized) throw new Error('route missing')
    const value = { ...normalized, source: 'OSRM driving estimate', available: true, note: 'Routing is an estimate and does not include live traffic.' }
    routeCache.set(key, { at: Date.now(), value })
    return value
  } catch {
    return fallback
  } finally {
    if (timer) clearTimeout(timer)
  }
}

// ---------- Selected stores for a shopping session ----------

export async function getSelectedBranches(sessionId) {
  return shoppingRepo.listSelectedStores(sessionId)
}

export async function setSelectedBranches(sessionId, branchIds = []) {
  const ids = [...new Set((branchIds || []).map(Number).filter(id => Number.isFinite(id) && id > 0))]
  await shoppingRepo.clearSelectedStores(sessionId)
  for (const id of ids) {
    const branch = await shoppingRepo.getBranch(id)
    if (branch) await shoppingRepo.addSelectedStore(sessionId, id)
  }
  const selected = await shoppingRepo.listSelectedStores(sessionId)
  await shoppingRepo.updateShoppingSession(sessionId, { selected_store_ids: selected.map(branch => branch.id) })
  return selected
}

export async function toggleSelectedBranch(sessionId, branchId, selected = null) {
  const branch = await shoppingRepo.getBranch(branchId)
  if (!branch) throw new Error('Store branch not found.')
  const current = await shoppingRepo.listSelectedStores(sessionId)
  const isSelected = current.some(item => Number(item.id) === Number(branchId))
  const target = selected === null ? !isSelected : Boolean(selected)
  if (target) await shoppingRepo.addSelectedStore(sessionId, branchId)
  else await shoppingRepo.removeSelectedStore(sessionId, branchId)
  const next = await shoppingRepo.listSelectedStores(sessionId)
  await shoppingRepo.updateShoppingSession(sessionId, { selected_store_ids: next.map(item => item.id) })
  return next
}
