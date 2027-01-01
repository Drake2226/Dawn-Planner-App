// Google Calendar API v3 provider adapter. Normalizes Google events into local
// wall-clock Dawn Planner event records and supports incremental syncTokens.
import { addDays, toISO } from '../../utils/dates.js'
import { formatLocalDateTime, localDateOf, parseDateTime } from '../../utils/calendar/time.js'
import { parseRRule, recurrenceToRRule, rruleToRecurrence } from '../../utils/calendar/recurrence.js'
import { oauthConfig, refreshOAuthTokens } from './oauth.js'

const API = 'https://www.googleapis.com/calendar/v3'

function apiError(response, data) {
  const error = new Error(
    data?.error?.message || data?.error_description || data?.error || `Google Calendar request failed (${response.status}).`
  )
  error.status = Number(response.status) || 400
  error.code = data?.error?.status || data?.error?.errors?.[0]?.reason || data?.error || (response.status === 401 ? 'auth_expired' : 'google_error')
  if (response.status === 401) error.code = 'auth_expired'
  error.retryAfter = response.headers?.get?.('Retry-After') || null
  return error
}

async function request(fetchImpl, url, { method = 'GET', token = '', headers = {}, body } = {}) {
  let response
  try {
    response = await fetchImpl(url, {
      method,
      headers: {
        Accept: 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...headers
      },
      body: body ? JSON.stringify(body) : undefined
    })
  } catch (error) {
    const wrapped = new Error(error?.message || 'Network error while contacting Google Calendar.')
    wrapped.code = 'network'
    throw wrapped
  }
  let data = null
  if (response.status !== 204) {
    try {
      data = await response.json()
    } catch {
      data = null
    }
  }
  if (!response.ok) throw apiError(response, data)
  return data
}

function deviceTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

function mapDates(item) {
  const allDay = Boolean(item.start?.date)
  if (allDay) {
    const startDate = String(item.start.date).slice(0, 10)
    let endDate = String(item.end?.date || startDate).slice(0, 10)
    if (endDate > startDate) endDate = addDays(endDate, -1)
    if (endDate < startDate) endDate = startDate
    return { start_at: `${startDate}T00:00`, end_at: `${endDate}T23:59`, all_day: 1 }
  }
  const start = parseDateTime(item.start?.dateTime)
  const end = parseDateTime(item.end?.dateTime)
  if (!start) return null
  const endDate = end && end.getTime() > start.getTime() ? end : new Date(start.getTime() + 60 * 60000)
  return { start_at: formatLocalDateTime(start), end_at: formatLocalDateTime(endDate), all_day: 0 }
}

function extractRecurrence(item) {
  const lines = Array.isArray(item.recurrence) ? item.recurrence : []
  let rrule = ''
  const exdates = []
  for (const line of lines) {
    const text = String(line || '')
    if (/^RRULE:/i.test(text)) {
      rrule = text.replace(/^RRULE:/i, '').trim()
    } else if (/^EXDATE/i.test(text)) {
      const colon = text.indexOf(':')
      const value = colon >= 0 ? text.slice(colon + 1) : text
      for (const chunk of value.split(',')) {
        const digits = chunk.replace(/[^0-9]/g, '')
        if (digits.length >= 8) exdates.push(`${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`)
      }
    }
  }
  return { rrule, exdates }
}

function normalizeGoogleItems(items = []) {
  const masters = new Map()
  const exceptionItems = []
  for (const item of items || []) {
    if (!item?.id) continue
    if (item.recurringEventId && (item.originalStartTime || item.originalStart)) {
      exceptionItems.push(item)
      continue
    }
    const dates = mapDates(item)
    if (!dates) continue
    const { rrule, exdates } = extractRecurrence(item)
    const overrides = exdates.map(date => ({ occurrence_date: date, is_cancelled: 1 }))
    const event = {
      external_event_id: String(item.id),
      external_uid: String(item.iCalUID || item.id),
      title: item.summary || 'Untitled event',
      description: item.description || '',
      location: item.location || '',
      ...dates,
      recurrence: rrule ? rruleToRecurrence(rrule) : 'none',
      external_rrule: rrule,
      timezone: item.start?.timeZone || item.end?.timeZone || '',
      external_etag: item.etag || '',
      external_updated_at: item.updated || null,
      status: item.status === 'cancelled' ? 'cancelled' : 'active',
      overrides
    }
    if (item.recurringEventId) {
      // Defensive: exception without originalStartTime is treated as a standalone event.
      event.recurrence = 'none'
      event.external_rrule = ''
      event.status = item.status === 'cancelled' ? 'cancelled' : 'active'
    }
    masters.set(String(item.id), event)
  }
  for (const item of exceptionItems) {
    const master = masters.get(String(item.recurringEventId))
    if (!master) continue
    const original = item.originalStartTime || {}
    const occurrenceDate = original.date
      ? String(original.date).slice(0, 10)
      : localDateOf(parseDateTime(original.dateTime))
    if (!occurrenceDate) continue
    const dates = mapDates(item)
    const cancelled = item.status === 'cancelled'
    const override = {
      occurrence_date: occurrenceDate,
      is_cancelled: cancelled ? 1 : 0,
      override_start_at: cancelled ? null : dates?.start_at || null,
      override_end_at: cancelled ? null : dates?.end_at || null,
      override_title: cancelled ? null : item.summary || null,
      override_description: cancelled ? null : item.description || null,
      override_location: cancelled ? null : item.location || null,
      external_recurrence_id: String(item.id)
    }
    const existing = master.overrides.find(entry => entry.occurrence_date === occurrenceDate)
    if (existing) Object.assign(existing, override)
    else master.overrides.push(override)
  }
  return [...masters.values()]
}

function buildGoogleBody(local, { includeId = false } = {}) {
  const allDay = Boolean(Number(local.all_day))
  const body = {
    summary: local.title || 'Untitled event',
    description: local.description || '',
    location: local.location || ''
  }
  if (allDay) {
    const startDate = String(local.start_at || '').slice(0, 10)
    const endDate = String(local.end_at || local.start_at || '').slice(0, 10)
    body.start = { date: startDate }
    body.end = { date: addDays(endDate >= startDate ? endDate : startDate, 1) }
  } else {
    const timeZone = local.timezone || deviceTimeZone()
    body.start = { dateTime: `${String(local.start_at).slice(0, 16)}:00`, timeZone }
    body.end = { dateTime: `${String(local.end_at).slice(0, 16)}:00`, timeZone }
  }
  const rrule = local.external_rrule || recurrenceToRRule(local.recurrence)
  if (rrule) body.recurrence = [rrule.startsWith('RRULE:') ? rrule : `RRULE:${rrule}`]
  if (includeId && local.external_event_id) body.id = local.external_event_id
  return body
}

export function createGoogleProvider({ config = {}, fetchImpl = fetch } = {}) {
  const providerConfig = () => oauthConfig('google', config)

  async function fetchEvents(account, calendar, { syncToken = '' } = {}, retried = false) {
    const base = `${API}/calendars/${encodeURIComponent(calendar.provider_calendar_id)}/events`
    let pageToken = ''
    let nextSyncToken = ''
    const items = []
    for (let guard = 0; guard < 80; guard += 1) {
      const params = new URLSearchParams({ singleEvents: 'false', showDeleted: 'true', maxResults: '250' })
      if (syncToken) params.set('syncToken', syncToken)
      if (pageToken) params.set('pageToken', pageToken)
      let data
      try {
        data = await request(fetchImpl, `${base}?${params.toString()}`, { token: account.access_token })
      } catch (error) {
        // Google returns 410 when a syncToken is too old; retry as a full sync.
        if (Number(error?.status) === 410 && syncToken && !retried) {
          return fetchEvents(account, calendar, { syncToken: '' }, true)
        }
        throw error
      }
      items.push(...(data?.items || []))
      if (data?.nextSyncToken) nextSyncToken = data.nextSyncToken
      if (!data?.nextPageToken) break
      pageToken = data.nextPageToken
    }
    return { events: normalizeGoogleItems(items), nextSyncToken, fullSnapshot: false }
  }

  return {
    provider: 'google',
    fetchCalendars: async account => {
      const calendars = []
      let pageToken = ''
      for (let guard = 0; guard < 20; guard += 1) {
        const params = new URLSearchParams({ maxResults: '250' })
        if (pageToken) params.set('pageToken', pageToken)
        const data = await request(fetchImpl, `${API}/users/me/calendarList?${params.toString()}`, {
          token: account.access_token
        })
        for (const item of data?.items || []) {
          const canWrite = ['owner', 'writer'].includes(String(item.accessRole || ''))
          calendars.push({
            provider_calendar_id: String(item.id),
            name: item.summaryOverride || item.summary || String(item.id),
            description: item.description || '',
            color: item.backgroundColor || '#C9E1FA',
            timezone: item.timeZone || '',
            is_primary: item.primary ? 1 : 0,
            can_write: canWrite,
            sync_direction: canWrite ? 'two_way' : 'read'
          })
        }
        if (!data?.nextPageToken) break
        pageToken = data.nextPageToken
      }
      return calendars
    },
    fetchEvents,
    createEvent: async (account, calendar, local) => {
      const data = await request(
        fetchImpl,
        `${API}/calendars/${encodeURIComponent(calendar.provider_calendar_id)}/events`,
        { method: 'POST', token: account.access_token, body: buildGoogleBody(local) }
      )
      return {
        external_event_id: String(data.id),
        external_etag: data.etag || '',
        external_updated_at: data.updated || new Date().toISOString()
      }
    },
    updateEvent: async (account, calendar, externalEventId, local) => {
      const headers = local.external_etag ? { 'If-Match': local.external_etag } : {}
      const data = await request(
        fetchImpl,
        `${API}/calendars/${encodeURIComponent(calendar.provider_calendar_id)}/events/${encodeURIComponent(externalEventId)}`,
        { method: 'PATCH', token: account.access_token, headers, body: buildGoogleBody(local) }
      )
      return {
        external_event_id: String(data.id || externalEventId),
        external_etag: data.etag || '',
        external_updated_at: data.updated || new Date().toISOString()
      }
    },
    deleteEvent: async (account, calendar, externalEventId) => {
      await request(
        fetchImpl,
        `${API}/calendars/${encodeURIComponent(calendar.provider_calendar_id)}/events/${encodeURIComponent(externalEventId)}`,
        { method: 'DELETE', token: account.access_token }
      )
      return true
    },
    refreshToken: async account => {
      const tokens = await refreshOAuthTokens('google', config, account.refresh_token, fetchImpl)
      return tokens
    },
    fetchProfile: async account => {
      const data = await request(fetchImpl, 'https://www.googleapis.com/oauth2/v3/userinfo', {
        token: account.access_token
      })
      return {
        provider_account_id: data?.sub || '',
        email: data?.email || '',
        display_name: data?.name || data?.email || 'Google Calendar'
      }
    }
  }
}

export { normalizeGoogleItems, buildGoogleBody, parseRRule }
