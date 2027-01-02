import { Capacitor } from '@capacitor/core'
import { LocalNotifications } from '@capacitor/local-notifications'
import { Preferences } from '@capacitor/preferences'
import { piniaInstance } from 'src/stores'
import { useSettingsStore } from 'src/stores/settings'
import { parseLocalDateTime, toLocalDateTimeInput } from 'src/utils/dates'
import * as repo from 'src/database/repositories/notificationRepository'
import * as taskRepo from 'src/database/repositories/taskRepository'

const NEXT_ID_KEY = 'dawn.nextNotificationId'
let idCache = null
const webTimers = new Map()

function isNative() {
  return Capacitor.isNativePlatform()
}

function settingsRef() {
  return useSettingsStore(piniaInstance)
}

function moduleEnabled(settings, module) {
  if (!settings.notifications?.enabled) return false
  if (module === 'water') return settings.notifications.water !== false
  return settings.notifications[module] !== false
}

async function allocateId() {
  if (idCache === null) {
    const { value } = await Preferences.get({ key: NEXT_ID_KEY })
    idCache = Number(value) || 1000
  }
  idCache += 1
  if (idCache > 2100000000) idCache = 1001
  await Preferences.set({ key: NEXT_ID_KEY, value: String(idCache) })
  return idCache
}

export async function checkNotificationPermission(request = false) {
  if (isNative()) {
    try {
      let status = await LocalNotifications.checkPermissions()
      if (status.display !== 'granted' && request) {
        status = await LocalNotifications.requestPermissions()
      }
      return status.display === 'granted'
    } catch {
      return false
    }
  }
  if (typeof window === 'undefined' || !('Notification' in window)) return false
  if (Notification.permission === 'granted') return true
  if (Notification.permission === 'denied') return false
  if (!request) return false
  try {
    const result = await Notification.requestPermission()
    return result === 'granted'
  } catch {
    return false
  }
}

function showWebNotification(title, body) {
  try {
    if ('Notification' in window && Notification.permission === 'granted') {
      const notification = new Notification(title, { body, tag: `dawn-${Date.now()}` })
      notification.onclick = () => window.focus()
    }
  } catch {
    // Some browsers only allow notifications from a service worker. The reminder
    // stays in the local list even when the browser blocks the popup.
  }
}

function clearWebTimer(id) {
  if (webTimers.has(id)) {
    clearTimeout(webTimers.get(id))
    webTimers.delete(id)
  }
}

function weeklyDayOf(repeatRule) {
  const match = String(repeatRule || '').match(/^weekly:([0-6])$/)
  return match ? Number(match[1]) : null
}

export function nextNotificationOccurrence(when, repeatRule = 'none', now = new Date()) {
  if (!(when instanceof Date) || Number.isNaN(when.getTime())) return when
  if (repeatRule === 'daily') {
    const next = new Date(now.getTime())
    next.setHours(when.getHours(), when.getMinutes(), 0, 0)
    if (next.getTime() <= now.getTime()) next.setDate(next.getDate() + 1)
    return next
  }
  const weekday = weeklyDayOf(repeatRule)
  if (weekday !== null) {
    const next = new Date(now.getTime())
    next.setHours(when.getHours(), when.getMinutes(), 0, 0)
    const delta = (weekday - next.getDay() + 7) % 7
    next.setDate(next.getDate() + delta)
    if (next.getTime() <= now.getTime()) next.setDate(next.getDate() + 7)
    return next
  }
  return when
}

function scheduleWebTimer(id, title, body, when, repeatRule = 'none') {
  clearWebTimer(id)
  const effective = nextNotificationOccurrence(when, repeatRule)
  const delay = effective.getTime() - Date.now()
  if (delay <= 0) return false
  // setTimeout supports ~24.8 days. Longer reminders are restored on the next launch.
  if (delay > 2147483647) return true
  const timer = setTimeout(() => {
    webTimers.delete(id)
    showWebNotification(title, body)
    if (repeatRule === 'daily' || weeklyDayOf(repeatRule) !== null) {
      scheduleWebTimer(id, title, body, effective, repeatRule)
    }
  }, delay)
  webTimers.set(id, timer)
  return true
}

function nativeNotification(id, title, body, when, repeatRule, actionTypeId = null) {
  const base = {
    id,
    title,
    body,
    extra: { source: 'dawn-planner' },
    ...(actionTypeId ? { actionTypeId } : {})
  }
  if (repeatRule === 'daily') {
    return {
      ...base,
      schedule: {
        on: { hour: when.getHours(), minute: when.getMinutes(), second: 0 },
        repeats: true
      }
    }
  }
  const weekday = weeklyDayOf(repeatRule)
  if (weekday !== null) {
    return {
      ...base,
      schedule: {
        // Capacitor uses Sunday = 1 through Saturday = 7.
        on: { weekday: weekday + 1, hour: when.getHours(), minute: when.getMinutes(), second: 0 },
        repeats: true
      }
    }
  }
  return { ...base, schedule: { at: when, allowWhileIdle: true } }
}

async function scheduleOnDevice(id, title, body, when, repeatRule, actionTypeId = null) {
  if (isNative()) {
    try {
      await LocalNotifications.schedule({
        notifications: [nativeNotification(id, title, body, when, repeatRule, actionTypeId)]
      })
      return true
    } catch (firstError) {
      // Android 12+ can deny exact alarms. Try an inexact schedule instead.
      if (repeatRule === 'none') {
        try {
          await LocalNotifications.schedule({
            notifications: [{ id, title, body, schedule: { at: when }, extra: { source: 'dawn-planner' } }]
          })
          return true
        } catch {
          console.warn('Local notification could not be scheduled:', firstError)
          return false
        }
      }
      console.warn('Recurring local notification could not be scheduled:', firstError)
      return false
    }
  }
  return scheduleWebTimer(id, title, body, when, repeatRule)
}

async function cancelOnDevice(notificationId) {
  if (!notificationId) return
  if (isNative()) {
    try {
      await LocalNotifications.cancel({ notifications: [{ id: notificationId }] })
    } catch {
      // The OS may have already delivered or removed this notification.
    }
  } else {
    clearWebTimer(notificationId)
  }
}

async function cancelRows(rows) {
  for (const row of rows) {
    await cancelOnDevice(row.notification_id)
    await repo.deleteNotificationRecord(row.id)
  }
}

// Removes any existing reminder for the same record, then schedules a new one.
export async function scheduleNotification({ module, recordId = null, title, body = '', at, repeatRule = 'none', requestPermission = true, actionTypeId = null }) {
  await cancelRecord(module, recordId)

  const when = at instanceof Date ? at : parseLocalDateTime(at)
  if (!when || Number.isNaN(when.getTime())) return null

  const scheduleAt = at instanceof Date ? toLocalDateTimeInput(at) : at
  if (repeatRule === 'none' && when.getTime() <= Date.now()) return null

  const settings = settingsRef()
  const allowed = moduleEnabled(settings, module)
  const permitted = allowed ? await checkNotificationPermission(requestPermission) : false

  if (!allowed || !permitted) {
    // Keep a disabled record so the user can see and enable it later.
    const rowId = await repo.createNotificationRecord({
      module, record_id: recordId, title, body, schedule_at: scheduleAt,
      notification_id: null, enabled: 0, repeat_rule: repeatRule
    })
    return repo.getNotification(rowId)
  }

  const notificationId = await allocateId()
  const rowId = await repo.createNotificationRecord({
    module, record_id: recordId, title, body, schedule_at: scheduleAt,
    notification_id: notificationId, enabled: 1, repeat_rule: repeatRule
  })
  const scheduled = await scheduleOnDevice(notificationId, title, body, when, repeatRule, actionTypeId)
  if (!scheduled) {
    await repo.updateNotificationRecord(rowId, { enabled: 0, notification_id: notificationId })
  }
  return repo.getNotification(rowId)
}

export async function cancelRecord(module, recordId = null) {
  const rows = await repo.findNotificationsByRecord(module, recordId)
  await cancelRows(rows)
}

export async function cancelRecordById(id) {
  const row = await repo.getNotification(id)
  if (!row) return
  await cancelOnDevice(row.notification_id)
  await repo.deleteNotificationRecord(id)
}

export async function cancelModule(module) {
  const rows = await repo.listNotifications()
  await cancelRows(rows.filter(row => row.module === module))
}

// Cancels every reminder for a module whose record id sits in [minId, maxId].
// Wellness uses this to replace one record's reminder set without touching others.
export async function cancelRecordsInRange(module, minId, maxId) {
  const rows = await repo.listNotifications()
  await cancelRows(
    rows.filter(row => {
      if (row.module !== module) return false
      const id = Number(row.record_id)
      return Number.isFinite(id) && id >= minId && id <= maxId
    })
  )
}

export async function disableRecord(id) {
  const row = await repo.getNotification(id)
  if (!row) return
  await cancelOnDevice(row.notification_id)
  await repo.updateNotificationRecord(id, { enabled: 0 })
}

export async function enableRecord(id) {
  const row = await repo.getNotification(id)
  if (!row) return null
  const when = parseLocalDateTime(row.schedule_at)
  return scheduleNotification({
    module: row.module,
    recordId: row.record_id,
    title: row.title,
    body: row.body,
    at: row.repeat_rule === 'daily' ? row.schedule_at : when,
    repeatRule: row.repeat_rule || 'none'
  })
}

export async function scheduleWaterReminder(time = '10:00') {
  return scheduleNotification({
    module: 'water',
    recordId: null,
    title: 'Time to hydrate 💧',
    body: 'Take a sip of water and a slow breath.',
    at: `1970-01-01T${String(time || '10:00').slice(0, 5)}`,
    repeatRule: 'daily'
  })
}

async function taskReminderStillValid(taskId) {
  if (taskId === null || taskId === undefined || taskId === '') return false
  try {
    const task = await taskRepo.getTask(taskId)
    if (!task || !task.reminder_at) return false
    return !['completed', 'cancelled'].includes(task.status)
  } catch {
    return true
  }
}

// On the web build, timers live only for the current page session. Restore them
// from SQLite records whenever the app starts.
export async function restoreWebReminders() {
  if (isNative()) return
  const settings = settingsRef()
  const rows = await repo.listNotifications()
  const now = Date.now()
  for (const row of rows) {
    if (!Number(row.enabled) || !row.notification_id) continue
    if (!moduleEnabled(settings, row.module)) continue
    if (row.module === 'task' && !(await taskReminderStillValid(row.record_id))) {
      await cancelRows([row])
      continue
    }
    const when = parseLocalDateTime(row.schedule_at)
    if (!when) continue
    if (row.repeat_rule === 'daily' || weeklyDayOf(row.repeat_rule) !== null) {
      const next = nextNotificationOccurrence(when, row.repeat_rule, new Date(now))
      scheduleWebTimer(row.notification_id, row.title, row.body, next, row.repeat_rule)
    } else if (when.getTime() > now) {
      scheduleWebTimer(row.notification_id, row.title, row.body, when, 'none')
    }
  }
}

export async function rescheduleAllFromSettings() {
  const settings = settingsRef()
  const rows = await repo.listNotifications()
  for (const row of rows) {
    if (row.module === 'water' && row.repeat_rule === 'daily') {
      await scheduleWaterReminder(settings.waterReminderTime || '10:00')
      break
    }
  }
}

export async function testNotification() {
  const permitted = await checkNotificationPermission(true)
  if (!permitted) return false
  const id = await allocateId()
  const at = new Date(Date.now() + 4000)
  return scheduleOnDevice(id, 'Dawn Planner reminders are on ✨', 'This is a test reminder from your device.', at, 'none')
}

let actionTypesRegistered = false

export const LOCATION_ACTION_TYPE = 'DAWN_LOCATION_REMINDER'

// Registers notification action buttons (Open, Complete, Snooze, Dismiss) on
// native platforms. Web notifications simply open the reminder when clicked.
export async function ensureNotificationActionTypes() {
  if (!isNative()) return false
  if (actionTypesRegistered) return true
  try {
    await LocalNotifications.registerActionTypes({
      types: [
        {
          id: LOCATION_ACTION_TYPE,
          actions: [
            { id: 'open', title: 'Open' },
            { id: 'complete', title: 'Complete' },
            { id: 'snooze', title: 'Snooze' },
            { id: 'dismiss', title: 'Dismiss', destructive: true }
          ]
        }
      ]
    })
    actionTypesRegistered = true
    return true
  } catch (error) {
    console.warn('[Dawn Planner] Notification actions unavailable:', error)
    return false
  }
}

// Sends an immediate local/system notification (used for geofence triggers and
// calendar conflict alerts). Returns { delivered, id, reason? }.
export async function sendImmediateNotification({
  title,
  body = '',
  extra = {},
  actionTypeId = null,
  requestPermission = true
}) {
  const permitted = await checkNotificationPermission(requestPermission)
  if (!permitted) return { delivered: false, id: null, reason: 'permission' }
  const id = await allocateId()
  const normalizedExtra = { source: 'dawn-planner', ...extra }
  if (isNative()) {
    try {
      if (actionTypeId) await ensureNotificationActionTypes()
      await LocalNotifications.schedule({
        notifications: [
          {
            id,
            title,
            body,
            extra: normalizedExtra,
            ...(actionTypeId ? { actionTypeId } : {}),
            schedule: { at: new Date(Date.now() + 500), allowWhileIdle: true }
          }
        ]
      })
      return { delivered: true, id }
    } catch (error) {
      console.warn('[Dawn Planner] Immediate notification failed:', error)
      return { delivered: false, id, reason: 'schedule_failed' }
    }
  }
  showWebNotification(title, body)
  return { delivered: true, id, web: true }
}

// Subscribes to native notification action taps. Returns a listener handle
// with remove(), or null on web/unsupported platforms.
export async function registerNotificationActionListener(handler) {
  if (!isNative() || typeof handler !== 'function') return null
  try {
    return await LocalNotifications.addListener('localNotificationActionPerformed', event => {
      Promise.resolve(handler(event)).catch(error => {
        console.warn('[Dawn Planner] Notification action failed:', error)
      })
    })
  } catch (error) {
    console.warn('[Dawn Planner] Notification action listener unavailable:', error)
    return null
  }
}
