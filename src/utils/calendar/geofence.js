// Location-based reminder rules. Pure module: distance math, geofence state
// transitions, hysteresis and notification cooldown tracking. The OS/native
// plugin supplies positions; this module decides whether to notify.

export const TRIGGER_TYPES = ['arrive', 'depart', 'nearby']
export const LOCATION_KINDS = ['home', 'work', 'school', 'supermarket', 'gym', 'custom']
export const MIN_RADIUS_M = 20
export const MAX_RADIUS_M = 10000
export const DEFAULT_RADIUS_M = 150
export const DEFAULT_COOLDOWN_SECONDS = 1800

const EARTH_RADIUS_M = 6371008.8

export function haversineMeters(lat1, lon1, lat2, lon2) {
  const toRad = value => (Number(value) * Math.PI) / 180
  const φ1 = toRad(lat1)
  const φ2 = toRad(lat2)
  const dφ = toRad(Number(lat2) - Number(lat1))
  const dλ = toRad(Number(lon2) - Number(lon1))
  const a = Math.sin(dφ / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin(dλ / 2) ** 2
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

export function clampRadius(radiusM) {
  const value = Math.round(Number(radiusM))
  if (!Number.isFinite(value)) return DEFAULT_RADIUS_M
  return Math.min(MAX_RADIUS_M, Math.max(MIN_RADIUS_M, value))
}

export function validateCoordinates(latitude, longitude) {
  const lat = Number(latitude)
  const lng = Number(longitude)
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) throw new Error('Latitude must be between -90 and 90.')
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) throw new Error('Longitude must be between -180 and 180.')
  return { latitude: lat, longitude: lng }
}

export function hysteresisMeters(radiusM, accuracyM = 0) {
  const accuracy = Math.max(0, Number(accuracyM) || 0)
  return Math.max(15, Math.round(radiusM * 0.15)) + Math.min(accuracy, radiusM)
}

export function geofenceStateFor(position, reminder) {
  const distance = haversineMeters(position.latitude, position.longitude, reminder.latitude, reminder.longitude)
  const radius = clampRadius(reminder.radius_m ?? reminder.radiusM)
  return { distance, inside: distance <= radius, radius }
}

// Evaluates a position for one reminder. `reminder.inside_state` is -1
// (unknown), 0 (outside) or 1 (inside). Returns the evaluated transition and
// the fields that should be persisted.
export function evaluateGeofence(reminder = {}, position = {}, now = new Date()) {
  const nowDate = now instanceof Date ? now : new Date(now)
  const nowISO = nowDate.toISOString()
  const distance = haversineMeters(position.latitude, position.longitude, reminder.latitude, reminder.longitude)
  const radius = clampRadius(reminder.radius_m ?? reminder.radiusM)
  const previous = Number.isFinite(Number(reminder.inside_state)) ? Number(reminder.inside_state) : -1
  const exitThreshold = radius + hysteresisMeters(radius, position.accuracy)
  let inside
  if (previous === 1) inside = distance <= exitThreshold
  else inside = distance <= radius

  const triggerType = TRIGGER_TYPES.includes(reminder.trigger_type) ? reminder.trigger_type : 'arrive'
  const enabled = reminder.enabled === undefined ? true : Boolean(Number(reminder.enabled))
  const transition = previous !== 1 && inside ? 'enter' : previous === 1 && !inside ? 'exit' : null
  const updated = {
    inside_state: inside ? 1 : 0,
    last_entered_at: transition === 'enter' ? nowISO : (reminder.last_entered_at || null),
    last_exited_at: transition === 'exit' ? nowISO : (reminder.last_exited_at || null),
    last_triggered_at: reminder.last_triggered_at || null
  }

  let shouldNotify = false
  let reason = ''
  if (!enabled) {
    reason = 'disabled'
  } else if (triggerType === 'arrive') {
    shouldNotify = transition === 'enter'
    if (!shouldNotify) reason = inside ? 'already_inside' : 'no_transition'
  } else if (triggerType === 'depart') {
    shouldNotify = transition === 'exit'
    if (!shouldNotify) reason = previous === -1 ? 'unknown_state' : (inside ? 'already_inside' : 'already_outside')
  } else {
    // Nearby reminders notify once when proximity is reached; cooldown and
    // state suppress repeated notifications while the user stays nearby.
    if (!inside) {
      shouldNotify = false
      reason = 'outside'
    } else if (transition === 'enter' || previous === -1) {
      shouldNotify = true
    } else {
      shouldNotify = false
      reason = 'already_inside'
    }
  }

  if (shouldNotify) {
    const cooldownMs = Math.max(0, Number(reminder.cooldown_seconds ?? DEFAULT_COOLDOWN_SECONDS) * 1000)
    const lastTriggered = reminder.last_triggered_at ? new Date(reminder.last_triggered_at) : null
    const snoozedUntil = reminder.snoozed_until ? new Date(reminder.snoozed_until) : null
    if (snoozedUntil && !Number.isNaN(snoozedUntil.getTime()) && snoozedUntil.getTime() > nowDate.getTime()) {
      shouldNotify = false
      reason = 'snoozed'
    } else if (lastTriggered && !Number.isNaN(lastTriggered.getTime()) && cooldownMs > 0 && nowDate.getTime() - lastTriggered.getTime() < cooldownMs) {
      shouldNotify = false
      reason = 'cooldown'
    }
  }

  if (shouldNotify) updated.last_triggered_at = nowISO

  return {
    reminderId: reminder.id ?? null,
    distance,
    radius,
    previousState: previous,
    inside,
    transition,
    triggerType,
    shouldNotify,
    reason,
    updated
  }
}

export function buildLocationNotification(reminder = {}, linked = null) {
  const triggerLabel = reminder.trigger_type === 'depart' ? 'when you leave' : reminder.trigger_type === 'nearby' ? 'when you are near' : 'when you arrive at'
  const place = reminder.location_name || reminder.address || 'your saved place'
  const title = String(reminder.title || 'Location reminder')
  const linkedTitle = linked?.title || ''
  const bodyParts = [
    reminder.trigger_type === 'depart' ? `Leaving ${place}` : reminder.trigger_type === 'nearby' ? `Near ${place}` : `Arriving at ${place}`,
    reminder.body || (linkedTitle ? linkedTitle : `Remember: ${title}`)
  ].filter(Boolean)
  return {
    title,
    body: bodyParts.join(' · '),
    triggerLabel,
    locationName: place,
    triggerType: reminder.trigger_type,
    linkedType: reminder.linked_type || '',
    linkedId: reminder.linked_id ?? null,
    linkedTitle,
    actions: reminder.linked_type === 'task' && reminder.linked_id
      ? ['open', 'complete', 'snooze', 'dismiss']
      : ['open', 'snooze', 'dismiss'],
    extra: {
      source: 'dawn-planner',
      locationReminderId: reminder.id ?? null,
      linkedType: reminder.linked_type || '',
      linkedId: reminder.linked_id ?? null
    }
  }
}

export function validateLocationReminderInput(input = {}) {
  const title = String(input.title || '').trim()
  if (!title) throw new Error('Give this location reminder a title.')
  const coords = validateCoordinates(input.latitude, input.longitude)
  const triggerType = TRIGGER_TYPES.includes(input.trigger_type) ? input.trigger_type : 'arrive'
  const radius = clampRadius(input.radius_m)
  const linkedType = ['event', 'task', 'reminder'].includes(input.linked_type) ? input.linked_type : ''
  const linkedId = linkedType && input.linked_id != null && input.linked_id !== '' ? Number(input.linked_id) : null
  const cooldown = Math.round(Number(input.cooldown_seconds))
  return {
    title: title.slice(0, 140),
    body: String(input.body || '').trim().slice(0, 500),
    location_id: input.location_id ? Number(input.location_id) : null,
    location_name: String(input.location_name || '').trim().slice(0, 120),
    address: String(input.address || '').trim().slice(0, 300),
    latitude: coords.latitude,
    longitude: coords.longitude,
    radius_m: radius,
    trigger_type: triggerType,
    linked_type: linkedType,
    linked_id: Number.isFinite(linkedId) ? linkedId : null,
    enabled: input.enabled === undefined ? 1 : (input.enabled ? 1 : 0),
    cooldown_seconds: Number.isFinite(cooldown) ? Math.max(0, Math.min(86400, cooldown)) : DEFAULT_COOLDOWN_SECONDS
  }
}
