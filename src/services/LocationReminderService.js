// Location-based reminders: CRUD, geofence evaluation, foreground monitoring,
// notification delivery/actions and saved location reuse. Persists everything
// in SQLite through the calendar engine so reminders survive restarts.
import { Capacitor } from '@capacitor/core'
import { Geolocation } from '@capacitor/geolocation'
import { calendarAdapter } from 'src/database/repositories/calendarAdapter'
import * as engine from 'src/services/calendarEngine'
import { buildLocationNotification } from 'src/utils/calendar/geofence'
import {
  checkNotificationPermission,
  ensureNotificationActionTypes,
  registerNotificationActionListener,
  scheduleNotification,
  sendImmediateNotification,
  LOCATION_ACTION_TYPE
} from 'src/services/NotificationService'
import {
  checkLocationPermission,
  requestLocationPermission,
  getCurrentPosition
} from 'src/services/LocationSearchService'
import { toggleTaskComplete } from 'src/services/TaskService'
import { piniaInstance } from 'src/stores'
import { useUiStore } from 'src/stores/ui'
import { useSettingsStore } from 'src/stores/settings'

let watchId = null
let monitoring = false
let listenerHandle = null
let lastPosition = null
let lastError = ''

function uiRef() {
  return useUiStore(piniaInstance)
}

function settingsRef() {
  return useSettingsStore(piniaInstance)
}

export function isMonitoring() {
  return monitoring
}

export function getLastPosition() {
  return lastPosition
}

export function getMonitoringError() {
  return lastError
}

export async function listReminders(filters = {}) {
  return engine.listLocationReminders(calendarAdapter, filters)
}

export async function getReminder(id) {
  return engine.getLocationReminder(calendarAdapter, id)
}

export async function saveReminder(data, { id = null } = {}) {
  const saved = id
    ? await engine.updateLocationReminder(calendarAdapter, id, data)
    : await engine.createLocationReminder(calendarAdapter, data)
  uiRef().notify(id ? 'Location reminder updated' : 'Location reminder added')
  uiRef().bump()
  // If monitoring is already running, new reminders are picked up on the next position update.
  return saved
}

export async function deleteReminder(id) {
  const reminder = await engine.getLocationReminder(calendarAdapter, id)
  if (reminder && monitoring && watchId !== null) {
    // Geofences are evaluated in memory from SQLite rows; no native removal needed.
  }
  await engine.deleteLocationReminder(calendarAdapter, id)
  uiRef().notify('Location reminder removed', 'info')
  uiRef().bump()
}

export async function toggleReminder(id, enabled) {
  const updated = await engine.setLocationReminderEnabled(calendarAdapter, id, enabled)
  uiRef().bump()
  return updated
}

export async function assignLocationReminderToEntity(entityType, entityId, existingReminderId = null) {
  if (!['event', 'task', 'reminder'].includes(entityType)) throw new Error('Unsupported linked item.')
  if (existingReminderId) {
    const reminder = await getReminder(existingReminderId)
    if (!reminder) throw new Error('Location reminder not found.')
    if (reminder.linked_type !== entityType || Number(reminder.linked_id) !== Number(entityId)) {
      return saveReminder({ linked_type: entityType, linked_id: entityId }, { id: existingReminderId })
    }
    return reminder
  }
  return null
}

async function resolveLinked(reminder) {
  if (!reminder?.linked_type || !reminder?.linked_id) return null
  try {
    if (reminder.linked_type === 'event') {
      const row = await engine.getEventById(calendarAdapter, reminder.linked_id)
      return row ? { type: 'event', id: row.id, title: row.title, start_at: row.start_at, location: row.location } : null
    }
    if (reminder.linked_type === 'task') {
      const rows = await calendarAdapter.query('SELECT id, title, status, due_date FROM tasks WHERE id = ?', [reminder.linked_id])
      return rows[0] ? { type: 'task', id: rows[0].id, title: rows[0].title, status: rows[0].status, due_date: rows[0].due_date } : null
    }
    if (reminder.linked_type === 'reminder') {
      const rows = await calendarAdapter.query('SELECT id, title, body, schedule_at FROM notification_records WHERE id = ?', [reminder.linked_id])
      return rows[0] ? { type: 'reminder', id: rows[0].id, title: rows[0].title, body: rows[0].body } : null
    }
  } catch {
    return null
  }
  return null
}

async function notifyTriggered(reminder, evaluation) {
  const settings = settingsRef()
  if (!settings.notifications?.enabled || settings.notifications?.location === false) {
    return { delivered: false, reason: 'disabled' }
  }
  const linked = await resolveLinked(reminder)
  const payload = buildLocationNotification(reminder, linked)
  const result = await sendImmediateNotification({
    title: payload.title,
    body: payload.body,
    extra: payload.extra,
    actionTypeId: LOCATION_ACTION_TYPE,
    requestPermission: true
  })
  if (result.id) {
    try {
      await engine.setLocationNotificationId(calendarAdapter, reminder.id, result.id)
    } catch {
      // Notification id tracking is best-effort.
    }
  }
  if (result.delivered) {
    uiRef().notify(`${payload.title} · ${payload.triggerLabel} ${payload.locationName}`, 'info', 4000)
  }
  return { ...result, payload }
}

// Evaluates every enabled reminder against a position, persists state/logs
// and delivers notifications for triggers that pass cooldown/snooze checks.
export async function processPosition(position, { now = new Date() } = {}) {
  const settings = settingsRef()
  if (!settings.locationRemindersEnabled) {
    return { processed: 0, triggered: [], results: [] }
  }
  if (!position || !Number.isFinite(Number(position.latitude)) || !Number.isFinite(Number(position.longitude))) {
    throw new Error('A valid position is required.')
  }
  lastPosition = { latitude: Number(position.latitude), longitude: Number(position.longitude), accuracy: Number(position.accuracy) || 0 }
  const reminders = await listReminders({ enabledOnly: true })
  const results = []
  const triggered = []
  for (const reminder of reminders) {
    try {
      const cycle = await engine.applyLocationEvent(calendarAdapter, reminder.id, position, { now })
      const entry = {
        reminderId: reminder.id,
        title: reminder.title,
        triggerType: reminder.trigger_type,
        evaluation: cycle.evaluation,
        delivered: false
      }
      if (cycle.evaluation.shouldNotify) {
        const delivery = await notifyTriggered(cycle.reminder, cycle.evaluation)
        entry.delivered = Boolean(delivery.delivered)
        entry.reason = delivery.reason || ''
        triggered.push(entry)
      }
      results.push(entry)
    } catch (error) {
      results.push({ reminderId: reminder.id, error: error?.message || 'Reminder evaluation failed.' })
    }
  }
  if (triggered.length) uiRef().bump()
  return { processed: reminders.length, triggered, results }
}

export async function checkNow() {
  const reminders = await listReminders({ enabledOnly: true })
  if (!reminders.length) {
    uiRef().notify('Add a location reminder first.', 'info')
    return { processed: 0, triggered: [], results: [] }
  }
  const position = await getCurrentPosition()
  return processPosition(position)
}

export async function startMonitoring({ requestPermission = false } = {}) {
  const settings = settingsRef()
  if (!settings.locationRemindersEnabled) {
    return { monitoring: false, reason: 'disabled' }
  }
  const reminders = await listReminders({ enabledOnly: true })
  if (!reminders.length) {
    stopMonitoring()
    return { monitoring: false, reason: 'no_reminders' }
  }
  let permission = await checkLocationPermission()
  if (!permission.granted && requestPermission) {
    permission = await requestLocationPermission()
  }
  if (!permission.granted) {
    lastError = permission.status === 'denied'
      ? 'Location permission is denied. Enable it in system settings or use "Check now" manually.'
      : 'Location permission is needed to monitor location reminders.'
    return { monitoring: false, reason: permission.status || 'permission', background: permission.background, error: lastError }
  }
  if (monitoring && watchId !== null) {
    return { monitoring: true, background: permission.background, watchId }
  }
  lastError = ''
  try {
    const watchOptions = { enableHighAccuracy: false, timeout: 20000, maximumAge: 30000 }
    const id = await Geolocation.watchPosition(watchOptions, (position, error) => {
      if (error) {
        if (Number(error.code) === 1 || /denied|permission/i.test(String(error.message || ''))) {
          lastError = 'Location permission was revoked. Monitoring stopped.'
          stopMonitoring()
        }
        return
      }
      if (!position?.coords) return
      processPosition({
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracy: position.coords.accuracy
      }).catch(error => {
        lastError = error?.message || ''
      })
    })
    watchId = id
    monitoring = true
    for (const reminder of reminders) {
      try {
        await engine.logGeofenceRegistration(calendarAdapter, reminder.id, 'registered', 'Foreground location monitoring started')
      } catch {
        // Registration logs are best-effort.
      }
    }
    return { monitoring: true, background: permission.background, watchId, platform: Capacitor.getPlatform() }
  } catch (error) {
    lastError = error?.message || 'Location monitoring could not start.'
    monitoring = false
    watchId = null
    return { monitoring: false, reason: 'unavailable', error: lastError }
  }
}

export function stopMonitoring() {
  if (watchId !== null) {
    try {
      Promise.resolve(Geolocation.clearWatch({ id: watchId })).catch(() => {})
    } catch {
      // Watch may already be cleared.
    }
  }
  watchId = null
  monitoring = false
}

// Restores monitoring after app restart without prompting for permission.
export async function restoreLocationMonitoring() {
  const settings = settingsRef()
  if (!settings.locationRemindersEnabled) return { monitoring: false, reason: 'disabled' }
  const reminders = await listReminders({ enabledOnly: true })
  if (!reminders.length) return { monitoring: false, reason: 'no_reminders' }
  const permission = await checkLocationPermission()
  if (!permission.granted) {
    lastError = permission.status === 'denied'
      ? 'Location permission is denied.'
      : 'Location permission has not been granted yet.'
    return { monitoring: false, reason: permission.status || 'permission', background: permission.background, error: lastError }
  }
  return startMonitoring({ requestPermission: false })
}

async function navigateToLinked(reminder) {
  if (typeof window === 'undefined') return
  if (reminder?.linked_type === 'event') window.location.hash = '#/calendar'
  else if (reminder?.linked_type === 'task') window.location.hash = '#/planner'
  else if (reminder?.linked_type === 'reminder') window.location.hash = '#/reminders'
  else window.location.hash = '#/calendar'
}

// Handles notification action button taps (Open, Complete, Snooze, Dismiss).
export async function handleNotificationAction(event) {
  const extra = event?.notification?.extra || {}
  const reminderId = Number(extra.locationReminderId)
  if (!Number.isFinite(reminderId) || !extra.locationReminderId) return null
  const actionId = String(event?.actionId || 'open').toLowerCase()
  const reminder = await getReminder(reminderId)
  if (!reminder) return null
  if (actionId === 'open') {
    await navigateToLinked(reminder)
    return { action: 'open', reminderId }
  }
  if (actionId === 'complete') {
    if (reminder.linked_type === 'task' && reminder.linked_id) {
      try {
        await toggleTaskComplete(reminder.linked_id, true)
      } catch (error) {
        uiRef().notify(error?.message || 'The linked task could not be completed.', 'error')
        return { action: 'complete', reminderId, completed: false }
      }
    }
    await engine.completeLocationReminder(calendarAdapter, reminderId)
    uiRef().notify(`Marked "${reminder.title}" complete`)
    uiRef().bump()
    return { action: 'complete', reminderId, completed: true }
  }
  if (actionId === 'snooze') {
    const until = new Date(Date.now() + 15 * 60000)
    await engine.snoozeLocationReminder(calendarAdapter, reminderId, until.toISOString())
    try {
      await scheduleNotification({
        module: 'location',
        recordId: reminderId,
        title: reminder.title,
        body: `Snoozed reminder · ${reminder.location_name || reminder.address || 'saved place'}`,
        at: until,
        actionTypeId: LOCATION_ACTION_TYPE,
        requestPermission: true
      })
    } catch {
      // Snooze still persists even if the follow-up notification cannot be scheduled.
    }
    uiRef().notify('Snoozed for 15 minutes')
    uiRef().bump()
    return { action: 'snooze', reminderId, until: until.toISOString() }
  }
  if (actionId === 'dismiss') {
    await engine.dismissLocationReminder(calendarAdapter, reminderId)
    uiRef().notify('Dismissed', 'info')
    return { action: 'dismiss', reminderId }
  }
  return { action: actionId, reminderId }
}

export async function initLocationActionHandling() {
  await ensureNotificationActionTypes()
  if (listenerHandle) return listenerHandle
  listenerHandle = await registerNotificationActionListener(handleNotificationAction)
  return listenerHandle
}

export async function disposeLocationActionHandling() {
  if (listenerHandle?.remove) {
    try {
      await listenerHandle.remove()
    } catch {
      // ignore
    }
  }
  listenerHandle = null
}

export async function describePermission() {
  const state = await checkLocationPermission()
  return {
    ...state,
    notificationsGranted: await checkNotificationPermission(false)
  }
}
