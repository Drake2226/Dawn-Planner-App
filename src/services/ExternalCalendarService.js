// App-facing external calendar service. Wraps the pure sync engine with the
// app database adapter, OAuth/token vault, provider registry, notifications
// and UI feedback.
import { Browser } from '@capacitor/browser'
import { Capacitor } from '@capacitor/core'
import { Preferences } from '@capacitor/preferences'
import { calendarAdapter } from 'src/database/repositories/calendarAdapter'
import * as engine from 'src/services/calendarEngine'
import {
  runAccountSync,
  syncAllAccounts,
  resolveSyncConflictChoice
} from 'src/services/calendar/calendarSync'
import { createProviderForAccount } from 'src/services/calendar/providerRegistry'
import {
  buildAuthorizationRequest,
  exchangeAuthorizationCode,
  parseOAuthCallback,
  oauthConfig,
  revokeOAuthToken
} from 'src/services/calendar/oauth'
import { decryptAccountTokens, encryptAccountTokens, encryptSecret } from 'src/services/calendar/tokenVault'
import { buildIcs, parseIcs } from 'src/utils/calendar/ics'
import { saveTextFile } from 'src/utils/files'
import { piniaInstance } from 'src/stores'
import { useUiStore } from 'src/stores/ui'
import { useSettingsStore } from 'src/stores/settings'
import { sendImmediateNotification } from 'src/services/NotificationService'

const OAUTH_PENDING_KEY = 'dawn.calendar.oauthPending'

function uiRef() {
  return useUiStore(piniaInstance)
}

function settingsRef() {
  return useSettingsStore(piniaInstance)
}

export function isOnline() {
  try {
    return typeof navigator === 'undefined' || navigator.onLine !== false
  } catch {
    return true
  }
}

function sanitizeAccount(row) {
  if (!row) return null
  return {
    id: row.id,
    provider: row.provider,
    provider_account_id: row.provider_account_id,
    email: row.email,
    display_name: row.display_name,
    auth_status: row.auth_status,
    sync_enabled: Boolean(Number(row.sync_enabled)),
    feed_url: row.feed_url,
    last_sync_at: row.last_sync_at,
    last_success_at: row.last_success_at,
    last_sync_status: row.last_sync_status,
    last_sync_error: row.last_sync_error,
    created_at: row.created_at,
    updated_at: row.updated_at
  }
}

export async function listAccounts() {
  const rows = await engine.listAccounts(calendarAdapter)
  return rows.map(sanitizeAccount)
}

export async function listCalendars(accountId = null) {
  const rows = await engine.listExternalCalendars(calendarAdapter, accountId ? { accountId } : {})
  return rows
}

export async function listSyncHistory(accountId = null, limit = 30) {
  return engine.listSyncHistory(calendarAdapter, accountId, limit)
}

export async function listSyncConflicts(status = null) {
  return engine.listSyncConflicts(calendarAdapter, status ? { status } : {})
}

export async function listSyncQueue(accountId = null, calendarId = null) {
  return engine.listSyncQueue(calendarAdapter, accountId, calendarId)
}

export async function getOAuthSetup(provider) {
  try {
    const config = oauthConfig(provider)
    return {
      configured: Boolean(config.clientId),
      clientId: config.clientId,
      redirectUri: config.redirectUri,
      provider
    }
  } catch {
    return { configured: false, clientId: '', redirectUri: '', provider }
  }
}

// Starts OAuth 2.0 PKCE via the system browser. The callback is handled by
// completeOAuthCallback() from the app URL-open listener (or on web redirect).
export async function beginOAuthConnect(provider, overrides = {}) {
  const request = await buildAuthorizationRequest(provider, overrides)
  await Preferences.set({
    key: OAUTH_PENDING_KEY,
    value: JSON.stringify({
      provider,
      state: request.state,
      codeVerifier: request.codeVerifier,
      redirectUri: request.redirectUri,
      createdAt: Date.now()
    })
  })
  if (Capacitor.isNativePlatform()) {
    await Browser.open({ url: request.url })
  } else if (typeof window !== 'undefined') {
    window.location.assign(request.url)
  }
  return { started: true, provider, url: request.url }
}

export async function completeOAuthCallback(callbackUrl, overrides = {}) {
  const parsed = parseOAuthCallback(callbackUrl)
  if (parsed.error) throw new Error(parsed.errorDescription || 'Sign-in was cancelled.')
  if (!parsed.code) throw new Error('The sign-in callback did not include an authorization code.')
  const stored = await Preferences.get({ key: OAUTH_PENDING_KEY })
  if (!stored?.value) throw new Error('Start the connection from the calendar settings page again.')
  let pending = null
  try {
    pending = JSON.parse(stored.value)
  } catch {
    pending = null
  }
  if (!pending || !pending.codeVerifier) throw new Error('The pending sign-in could not be read. Try connecting again.')
  if (pending.state !== parsed.state) throw new Error('The sign-in response did not match this request. Try again.')
  if (Date.now() - Number(pending.createdAt || 0) > 15 * 60 * 1000) {
    throw new Error('This sign-in request expired. Try connecting again.')
  }
  const tokens = await exchangeAuthorizationCode(
    pending.provider,
    overrides[pending.provider] || overrides,
    { code: parsed.code, codeVerifier: pending.codeVerifier, redirectUri: pending.redirectUri }
  )
  let profile = { provider_account_id: '', email: '', display_name: `${pending.provider} calendar` }
  try {
    await Preferences.remove({ key: OAUTH_PENDING_KEY })
  } catch {
    // ignore
  }
  // Fetch profile with the new token before storing the account.
  let providerInstance = null
  try {
    providerInstance = createProviderForAccount({ provider: pending.provider }, overrides)
    if (providerInstance.fetchProfile) {
      profile = await providerInstance.fetchProfile({ access_token: tokens.access_token })
    }
  } catch {
    // Profile details are optional; the connection still works without them.
  }
  const existing = (await engine.listAccounts(calendarAdapter)).find(
    row => row.provider === pending.provider && (
      (profile.provider_account_id && row.provider_account_id === profile.provider_account_id) ||
      (profile.email && row.email === profile.email)
    )
  )
  const storedTokens = await encryptAccountTokens(tokens)
  let accountRow
  if (existing) {
    accountRow = await engine.updateAccount(calendarAdapter, existing.id, {
      ...storedTokens,
      provider_account_id: profile.provider_account_id || existing.provider_account_id,
      email: profile.email || existing.email,
      display_name: profile.display_name || existing.display_name,
      auth_status: 'connected',
      sync_enabled: 1,
      last_sync_error: ''
    })
  } else {
    accountRow = await engine.createAccount(calendarAdapter, {
      provider: pending.provider,
      provider_account_id: profile.provider_account_id,
      email: profile.email,
      display_name: profile.display_name,
      ...storedTokens,
      auth_status: 'connected',
      scopes: tokens.scopes || ''
    })
  }
  // Discover calendars right away (best effort if offline).
  let calendars = []
  try {
    const providerForSync = createProviderForAccount(accountRow, overrides)
    const accountForCall = { ...accountRow, access_token: tokens.access_token, refresh_token: tokens.refresh_token || '' }
    if (providerForSync.fetchCalendars) {
      const remote = await providerForSync.fetchCalendars(accountForCall)
      for (const item of remote || []) {
        const canWrite = item.can_write !== undefined ? Boolean(item.can_write) : Boolean(item.canWrite)
        calendars.push(await engine.upsertExternalCalendar(calendarAdapter, accountRow.id, {
          ...item,
          can_write: canWrite,
          sync_direction: item.sync_direction || (canWrite ? 'two_way' : 'read')
        }))
      }
    }
  } catch (error) {
    console.warn('[Dawn Planner] Calendar discovery deferred:', error)
  }
  try {
    await Browser.close()
  } catch {
    // Browser may not be open on web.
  }
  uiRef().notify(`${accountRow.display_name || 'Calendar'} connected`, 'success')
  uiRef().bump()
  return { account: sanitizeAccount(accountRow), calendars }
}

export async function connectIcsFeed({ name = '', url = '', provider = 'ics' } = {}) {
  const cleanUrl = String(url || '').trim()
  const cleanName = String(name || '').trim() || 'ICS calendar feed'
  const accountRow = await engine.createAccount(calendarAdapter, {
    provider: provider === 'apple' ? 'apple' : 'ics',
    display_name: cleanName,
    feed_url: cleanUrl,
    auth_status: 'connected',
    sync_enabled: 1
  })
  const calendar = await engine.upsertExternalCalendar(calendarAdapter, accountRow.id, {
    provider_calendar_id: 'ics-feed',
    name: cleanName,
    description: cleanUrl,
    color: provider === 'apple' ? '#DCD2FF' : '#C9E1FA',
    can_write: false,
    sync_direction: 'read',
    sync_enabled: 1,
    visible: 1
  })
  uiRef().notify(`${cleanName} added`, 'success')
  // Sync immediately when online; failures stay visible on the account card.
  let syncResult = null
  try {
    syncResult = await syncAccount(accountRow.id, { trigger: 'connect', silent: true })
  } catch {
    syncResult = null
  }
  uiRef().bump()
  return { account: sanitizeAccount(accountRow), calendar, syncResult }
}

export async function disconnectAccount(id, { removeImported = false } = {}) {
  const account = await engine.getAccount(calendarAdapter, id)
  if (!account) throw new Error('Calendar account not found.')
  if (account.provider === 'google' || account.provider === 'microsoft') {
    try {
      const tokens = await decryptAccountTokens(account)
      if (tokens.access_token || tokens.refresh_token) {
        await revokeOAuthToken(account.provider, {}, tokens.refresh_token || tokens.access_token)
      }
    } catch {
      // Revocation is best-effort; local disconnect still proceeds.
    }
  }
  await engine.deleteAccount(calendarAdapter, id, { keepEvents: !removeImported })
  uiRef().notify(removeImported ? 'Calendar disconnected and imported events removed' : 'Calendar disconnected. Imported events were kept as local events.', 'info', 3600)
  uiRef().bump()
}

export async function toggleAccountSync(id, enabled) {
  await engine.updateAccount(calendarAdapter, id, { sync_enabled: enabled ? 1 : 0 })
  uiRef().bump()
}

export async function updateAccountDetails(id, patch) {
  await engine.updateAccount(calendarAdapter, id, patch)
  uiRef().bump()
}

export async function updateCalendar(id, patch) {
  await engine.updateExternalCalendar(calendarAdapter, id, patch)
  uiRef().bump()
}

export async function toggleCalendarVisibility(id, visible) {
  return engine.setCalendarVisibility(calendarAdapter, id, visible)
}

export async function updateCalendarSelection(calendarId, { sync_enabled, visible, sync_direction } = {}) {
  const patch = {}
  if (sync_enabled !== undefined) patch.sync_enabled = sync_enabled
  if (visible !== undefined) patch.visible = visible
  if (sync_direction !== undefined) patch.sync_direction = sync_direction
  const updated = await engine.updateExternalCalendar(calendarAdapter, calendarId, patch)
  uiRef().bump()
  return updated
}

async function notifySyncConflicts(newConflicts) {
  if (!Array.isArray(newConflicts) || !newConflicts.length) return
  const high = newConflicts.filter(conflict => conflict.severity === 'high')
  const title = newConflicts.length === 1 ? 'Calendar conflict detected' : `${newConflicts.length} calendar conflicts detected`
  const first = newConflicts[0]
  const body = `${first.primary_title} overlaps ${first.secondary_title} (${first.explanation})`
  uiRef().notify(`${title}: ${first.primary_title} overlaps ${first.secondary_title}`, 'warning', 5000)
  try {
    await sendImmediateNotification({
      title,
      body: high.length ? `High priority: ${body}` : body,
      extra: { source: 'dawn-planner', type: 'calendar-conflict', conflictCount: newConflicts.length }
    })
  } catch {
    // In-app notification is already shown.
  }
}

function syncOptions(trigger, extra = {}) {
  const settings = settingsRef()
  return {
    trigger,
    isOnline: isOnline(),
    bufferMinutes: Number(settings.conflictBufferMinutes) || 0,
    defaultTaskMinutes: Number(settings.defaultTaskMinutes) || 30,
    decryptTokens: decryptAccountTokens,
    encryptTokens: encryptAccountTokens,
    onNewConflicts: notifySyncConflicts,
    ...extra
  }
}

export async function syncAccount(accountId, { trigger = 'manual', silent = false } = {}) {
  const account = await engine.getAccount(calendarAdapter, accountId)
  if (!account) throw new Error('Calendar account not found.')
  if (!settingsRef().calendarSyncEnabled) {
    if (!silent) uiRef().notify('Calendar sync is turned off in settings.', 'info')
    return null
  }
  const provider = createProviderForAccount(account)
  try {
    const result = await runAccountSync(calendarAdapter, accountId, provider, syncOptions(trigger))
    if (!silent) {
      if (result.status === 'success') {
        const changes = result.imported_count + result.updated_count + result.exported_count + result.deleted_count
        uiRef().notify(changes ? `Calendar synced (${changes} change${changes === 1 ? '' : 's'})` : 'Calendar is up to date')
      } else if (result.status === 'offline') {
        uiRef().notify('You are offline. Changes will sync when you reconnect.', 'info', 3200)
      } else {
        uiRef().notify(result.error_message || 'Calendar sync failed.', 'error', 4200)
      }
    }
    return result
  } catch (error) {
    if (!silent) uiRef().notify(error?.message || 'Calendar sync failed.', 'error', 4200)
    throw error
  } finally {
    uiRef().bump()
  }
}

export async function syncAll({ trigger = 'auto', silent = true } = {}) {
  if (!settingsRef().calendarSyncEnabled) return { offline: false, accounts: [], synced: 0, failed: 0, newConflicts: [] }
  const result = await syncAllAccounts(calendarAdapter, account => createProviderForAccount(account), syncOptions(trigger))
  if (!silent) {
    if (result.offline) uiRef().notify('You are offline. Changes will sync when you reconnect.', 'info', 3200)
    else if (result.synced) uiRef().notify(`${result.synced} calendar${result.synced === 1 ? '' : 's'} synced`)
  }
  uiRef().bump()
  return result
}

export async function resolveSyncConflict(conflictId, choice) {
  const updated = await resolveSyncConflictChoice(calendarAdapter, conflictId, choice)
  uiRef().notify(choice === 'local' ? 'Kept your local changes' : 'Kept the external calendar version', 'success')
  uiRef().bump()
  return updated
}

// Called by EventService after an event linked to a writable external calendar
// is created or edited.
export async function queueSavedEventSync(event, { isNew = false } = {}) {
  if (!event?.external_calendar_id) return null
  const calendar = await engine.getExternalCalendar(calendarAdapter, event.external_calendar_id)
  if (!calendar) return null
  const writable = Boolean(Number(calendar.can_write)) && ['two_way', 'write'].includes(String(calendar.sync_direction))
  if (!writable) return null
  const action = isNew || !event.external_event_id ? 'create' : 'update'
  return engine.enqueueSyncOperation(calendarAdapter, {
    account_id: calendar.account_id,
    calendar_id: calendar.id,
    event_id: event.id,
    action,
    external_event_id: event.external_event_id || ''
  })
}

export async function queueDeletedEventSync(event) {
  if (!event?.external_calendar_id || !event.external_event_id) return null
  const calendar = await engine.getExternalCalendar(calendarAdapter, event.external_calendar_id)
  if (!calendar) return null
  const writable = Boolean(Number(calendar.can_write)) && ['two_way', 'write'].includes(String(calendar.sync_direction))
  if (!writable) return null
  return engine.enqueueSyncOperation(calendarAdapter, {
    account_id: calendar.account_id,
    calendar_id: calendar.id,
    event_id: event.id,
    action: 'delete',
    external_event_id: event.external_event_id
  })
}

// ICS import/export.
export async function importIcsFileText(text, { calendarId = null } = {}) {
  const parsed = parseIcs(text)
  if (!parsed.events.length) throw new Error('No events were found in this ICS file.')
  let source = 'ics'
  if (calendarId) {
    const calendar = await engine.getExternalCalendar(calendarAdapter, calendarId)
    if (calendar) {
      const account = await engine.getAccount(calendarAdapter, calendar.account_id)
      source = account?.provider || 'ics'
    }
  }
  const result = await engine.importIcsEvents(calendarAdapter, {
    events: parsed.events,
    source,
    calendarId
  })
  uiRef().notify(`Imported ${result.created} new event${result.created === 1 ? '' : 's'}${result.updated ? ` and updated ${result.updated}` : ''}`)
  uiRef().bump()
  return { ...result, parsed }
}

export async function importIcsTextForExistingCalendar(calendarId, text) {
  const parsed = parseIcs(text)
  if (!parsed.events.length) throw new Error('No events were found in this ICS file.')
  const result = await engine.importIcsEvents(calendarAdapter, {
    events: parsed.events,
    source: 'ics',
    calendarId
  })
  uiRef().notify(`Imported ${result.created} event${result.created === 1 ? '' : 's'} into the calendar`)
  uiRef().bump()
  return { ...result, parsed }
}

export async function exportEventsToIcs({ rangeStart = null, rangeEnd = null, includeExternal = false } = {}) {
  const rows = await engine.listEvents(calendarAdapter)
  const events = rows.filter(row => {
    if (!includeExternal && row.source && row.source !== 'local') return false
    if (rangeStart && String(row.end_at || '').slice(0, 10) < rangeStart) return false
    if (rangeEnd && String(row.start_at || '').slice(0, 10) > rangeEnd) return false
    return true
  })
  if (!events.length) throw new Error('There are no events to export in this range.')
  const content = buildIcs(events, { calendarName: 'Dawn Planner' })
  const stamp = new Date().toISOString().slice(0, 10)
  await saveTextFile(`dawn-calendar-${stamp}.ics`, content, 'text/calendar')
  uiRef().notify(`Exported ${events.length} event${events.length === 1 ? '' : 's'} to ICS`)
  return { count: events.length, content }
}

export async function exportIcsPreview({ rangeStart = null, rangeEnd = null, includeExternal = false } = {}) {
  const rows = await engine.listEvents(calendarAdapter)
  const events = rows.filter(row => {
    if (!includeExternal && row.source && row.source !== 'local') return false
    if (rangeStart && String(row.end_at || '').slice(0, 10) < rangeStart) return false
    if (rangeEnd && String(row.start_at || '').slice(0, 10) > rangeEnd) return false
    return true
  })
  return { count: events.length, content: buildIcs(events, { calendarName: 'Dawn Planner' }) }
}

export async function exportCalendarEvents() {
  return engine.listEvents(calendarAdapter)
}
