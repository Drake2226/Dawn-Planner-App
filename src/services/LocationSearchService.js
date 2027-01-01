// Location search, geocoding and device position helpers. Uses OpenStreetMap
// Nominatim (no API key) with a manual coordinate fallback when offline or
// unavailable, and Capacitor Geolocation for device positioning.
import { Capacitor } from '@capacitor/core'
import { Geolocation } from '@capacitor/geolocation'

export const MAP_TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
export const MAP_ATTRIBUTION = '&copy; OpenStreetMap contributors'

function isNative() {
  return Capacitor.isNativePlatform()
}

function permissionGranted(state) {
  if (!state) return false
  if (state.location === 'granted' || state.coarseLocation === 'granted' || state.fineLocation === 'granted') return true
  return false
}

function permissionDenied(state) {
  if (!state) return false
  const values = [state.location, state.coarseLocation, state.fineLocation].filter(Boolean)
  return values.length > 0 && values.every(value => value === 'denied')
}

export async function checkLocationPermission() {
  // Background geofencing requires a native plugin; report it honestly.
  const background = {
    supported: false,
    message: 'Operating-system background geofencing is not available in this build. Reminders are checked while Dawn Planner is open and whenever you tap "Check now".'
  }
  try {
    if (isNative()) {
      const state = await Geolocation.checkPermissions()
      return {
        granted: permissionGranted(state),
        status: permissionDenied(state) ? 'denied' : (permissionGranted(state) ? 'granted' : 'prompt'),
        raw: state,
        background
      }
    }
    if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
      try {
        const result = await navigator.permissions.query({ name: 'geolocation' })
        return {
          granted: result.state === 'granted',
          status: result.state === 'denied' ? 'denied' : (result.state === 'granted' ? 'granted' : 'prompt'),
          raw: { state: result.state },
          background
        }
      } catch {
        // Some browsers do not allow querying geolocation permission.
      }
    }
    return { granted: false, status: 'prompt', raw: null, background }
  } catch (error) {
    return { granted: false, status: 'prompt', raw: null, background, error: error?.message || '' }
  }
}

export async function requestLocationPermission() {
  const background = {
    supported: false,
    message: 'Background geofencing is limited by this build. Location is only checked while the app is open; your reminders are saved for later.'
  }
  try {
    if (isNative()) {
      const state = await Geolocation.requestPermissions({ permissions: ['location'] })
      return {
        granted: permissionGranted(state),
        status: permissionDenied(state) ? 'denied' : (permissionGranted(state) ? 'granted' : 'prompt'),
        raw: state,
        background
      }
    }
    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      // Requesting happens through getCurrentPosition on web; trigger it here.
      await new Promise((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 10000, maximumAge: 60000 })
      })
      return { granted: true, status: 'granted', raw: null, background }
    }
    return { granted: false, status: 'unavailable', raw: null, background }
  } catch (error) {
    const code = Number(error?.code)
    const denied = code === 1 || /denied|permission/i.test(String(error?.message || ''))
    return {
      granted: false,
      status: denied ? 'denied' : 'unavailable',
      raw: null,
      background,
      error: denied
        ? 'Location permission was denied. You can still search for a place or enter coordinates manually.'
        : 'Your current location could not be read right now.'
    }
  }
}

function normalizePosition(coords = {}) {
  return {
    latitude: Number(coords.latitude),
    longitude: Number(coords.longitude),
    accuracy: Number.isFinite(Number(coords.accuracy)) ? Number(coords.accuracy) : 0
  }
}

export async function getCurrentPosition({ timeout = 12000 } = {}) {
  try {
    if (isNative()) {
      const permission = await Geolocation.checkPermissions()
      if (!permissionGranted(permission)) {
        const requested = await Geolocation.requestPermissions({ permissions: ['location'] })
        if (!permissionGranted(requested)) {
          throw new Error('Location permission was denied. You can still enter an address or coordinates manually.')
        }
      }
      const position = await Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout, maximumAge: 60000 })
      const normalized = normalizePosition(position.coords)
      if (!Number.isFinite(normalized.latitude) || !Number.isFinite(normalized.longitude)) {
        throw new Error('Your current location could not be read right now.')
      }
      return normalized
    }
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      throw new Error('Location is not available on this device. Enter an address or coordinates instead.')
    }
    const position = await new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        enableHighAccuracy: true,
        timeout,
        maximumAge: 60000
      })
    })
    return normalizePosition(position.coords)
  } catch (error) {
    if (error?.code === 1) {
      throw new Error('Location permission was denied. You can still enter an address or coordinates manually.')
    }
    if (error?.code === 2) throw new Error('Your location is unavailable right now. Try again or enter it manually.')
    if (error?.code === 3) throw new Error('Getting your location timed out. Try again or enter it manually.')
    throw error instanceof Error ? error : new Error('Your current location could not be read right now.')
  }
}

async function fetchJson(url, { timeoutMs = 9000 } = {}) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('You are offline. Connect to the internet to search for places, or enter the address and coordinates manually.')
  }
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller?.signal
    })
    if (!response.ok) throw new Error(`Place search failed (${response.status}).`)
    return await response.json()
  } catch (error) {
    if (error?.name === 'AbortError') throw new Error('Place search timed out. Check your connection and try again.')
    if (/offline|failed to fetch|networkerror|load failed/i.test(String(error?.message || ''))) {
      throw new Error('Place search is unavailable right now. You can still enter the address and coordinates manually.')
    }
    throw error instanceof Error ? error : new Error('Place search failed.')
  } finally {
    if (timer) clearTimeout(timer)
  }
}

// Searches OpenStreetMap Nominatim. Returns normalized place options with
// display name, address, latitude and longitude.
export async function searchPlaces(query, { limit = 6 } = {}) {
  const text = String(query || '').trim()
  if (text.length < 2) throw new Error('Type at least two characters to search for a place.')
  const params = new URLSearchParams({
    format: 'jsonv2',
    addressdetails: '1',
    limit: String(Math.max(1, Math.min(10, Number(limit) || 6))),
    q: text
  })
  const data = await fetchJson(`https://nominatim.openstreetmap.org/search?${params.toString()}`)
  if (!Array.isArray(data)) return []
  return data
    .map(item => {
      const address = String(item.display_name || '')
      const primary = String(item.name || address.split(',')[0] || 'Place').trim()
      return {
        name: primary,
        address,
        latitude: Number(item.lat),
        longitude: Number(item.lon),
        category: item.category || '',
        type: item.type || ''
      }
    })
    .filter(place => Number.isFinite(place.latitude) && Number.isFinite(place.longitude))
}

export async function reverseGeocode(latitude, longitude) {
  const params = new URLSearchParams({
    format: 'jsonv2',
    lat: String(latitude),
    lon: String(longitude),
    zoom: '18'
  })
  try {
    const data = await fetchJson(`https://nominatim.openstreetmap.org/reverse?${params.toString()}`)
    const address = String(data?.display_name || '')
    const primary = String(data?.name || address.split(',')[0] || 'Selected place').trim()
    return { name: primary, address }
  } catch {
    return { name: 'Selected place', address: '' }
  }
}

export function getPickLocationPreferences() {
  return {
    mapProvider: 'OpenStreetMap',
    tileUrl: MAP_TILE_URL,
    attribution: MAP_ATTRIBUTION,
    offlineNote: 'Searching and map tiles need internet access. Saved places and manual coordinates work offline.'
  }
}
