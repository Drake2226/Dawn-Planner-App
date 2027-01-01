// Microsoft Outlook Calendar provider adapter using Microsoft Graph
// (/me/calendars and events delta queries) with normalized local event fields.
import { addDays } from '../../utils/dates.js'
import { formatLocalDateTime, localDateOf, parseDateTime } from '../../utils/calendar/time.js'
import { parseRRule, rruleToRecurrence } from '../../utils/calendar/recurrence.js'
import { oauthConfig, refreshOAuthTokens } from './oauth.js'

const GRAPH = 'https://graph.microsoft.com/v1.0'

function apiError(response, data) {
  const error = new Error(
    data?.error?.message || `Microsoft Calendar request failed (${response.status}).`
  )
  error.status = Number(response.status) || 400
  error.code = data?.error?.code || (response.status === 401 ? 'auth_expired' : 'microsoft_error')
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
    const wrapped = new Error(error?.message || 'Network error while contacting Microsoft Graph.')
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

function parseGraphDateTime(value, timeZone = '') {
  if (!value) return null
  const text = String(value)
  const tz = String(timeZone || '').toUpperCase()
  // Graph returns UTC dateTime without a trailing Z when timeZone is UTC.
  if (/(Z|[+-]\d{2}:?\d{2})$/i.test(text)) return parseDateTime(text)
  if (!tz || tz === 'UTC' || tz.startsWith('GMT') || tz === 'ETC/UTC') {
    return parseDateTime(`${text.replace(/\.\d+$/, '')}Z`)
  }
  return parseDateTime(text.replace(/\.\d+$/, ''))
}

function mapGraphDates(item) {
  const startText = item.start?.dateTime
  if (!startText) return null
  if (item.isAllDay) {
    const startDate = String(startText).slice(0, 10)
    let endDate = String(item.end?.dateTime || startDate).slice(0, 10)
    if (endDate > startDate) endDate = addDays(endDate, -1)
    if (endDate < startDate) endDate = startDate
    return { start_at: `${startDate}T00:00`, end_at: `${endDate}T23:59`, all_day: 1 }
  }
  const start = parseGraphDateTime(startText, item.start?.timeZone)
  const end = parseGraphDateTime(item.end?.dateTime, item.end?.timeZone)
  if (!start) return null
  const endDate = end && end.getTime() > start.getTime() ? end : new Date(start.getTime() + 60 * 60000)
  return { start_at: formatLocalDateTime(start), end_at: formatLocalDateTime(endDate), all_day: 0 }
}

const WEEKDAY_RRULE = {
  sunday: 'SU',
  monday: 'MO',
  tuesday: 'TU',
  wednesday: 'WE',
  thursday: 'TH',
  friday: 'FR',
  saturday: 'SA'
}

function graphRecurrenceToRRule(recurrence) {
  const pattern = recurrence?.pattern
  const range = recurrence?.range || {}
  if (!pattern?.type) return ''
  const type = String(pattern.type)
  let freq = ''
  if (type === 'daily') freq = 'DAILY'
  else if (type === 'weekly') freq = 'WEEKLY'
  else if (['absoluteMonthly', 'relativeMonthly'].includes(type)) freq = 'MONTHLY'
  else if (['absoluteYearly', 'relativeYearly'].includes(type)) freq = 'YEARLY'
  if (!freq) return ''
  const parts = [`FREQ=${freq}`]
  if (Number(pattern.interval) > 1) parts.push(`INTERVAL=${Number(pattern.interval)}`)
  if (pattern.daysOfWeek?.length) {
    const days = pattern.daysOfWeek.map(day => WEEKDAY_RRULE[String(day).toLowerCase()]).filter(Boolean)
    if (days.length) parts.push(`BYDAY=${days.join(',')}`)
  }
  if (pattern.dayOfMonth) parts.push(`BYMONTHDAY=${Number(pattern.dayOfMonth)}`)
  if (range.type === 'endDate' && range.endDate) {
    const digits = String(range.endDate).slice(0, 10).replace(/-/g, '')
    if (digits.length === 8) parts.push(`UNTIL=${digits}`)
  } else if (range.type === 'numbered' && Number(range.numberOfOccurrences) > 0) {
    parts.push(`COUNT=${Number(range.numberOfOccurrences)}`)
  }
  return parts.join(';')
}

function normalizeGraphItems(items = []) {
  const masters = new Map()
  const exceptions = []
  for (const item of items || []) {
    if (!item?.id) continue
    if (item['@removed']) {
      masters.set(String(item.id), {
        external_event_id: String(item.id),
        external_uid: String(item.iCalUId || item.id),
        title: item.subject || 'Removed event',
        description: '',
        location: '',
        start_at: '',
        end_at: '',
        all_day: 0,
        recurrence: 'none',
        external_rrule: '',
        timezone: '',
        external_etag: item.changeKey || item['@odata.etag'] || '',
        external_updated_at: item.lastModifiedDateTime || null,
        status: 'cancelled',
        overrides: []
      })
      continue
    }
    if (item.seriesMasterId && ['occurrence', 'exception'].includes(String(item.type || ''))) {
      exceptions.push(item)
      continue
    }
    const dates = mapGraphDates(item)
    if (!dates) continue
    const rrule = graphRecurrenceToRRule(item.recurrence)
    const event = {
      external_event_id: String(item.id),
      external_uid: String(item.iCalUId || item.id),
      title: item.subject || 'Untitled event',
      description: item.body?.content ? String(item.body.content).replace(/<[^>]+>/g, '').trim() : item.bodyPreview || '',
      location: item.location?.displayName || '',
      ...dates,
      recurrence: rrule ? rruleToRecurrence(rrule) : 'none',
      external_rrule: rrule,
      timezone: item.start?.timeZone || item.end?.timeZone || '',
      external_etag: item['@odata.etag'] || item.changeKey || '',
      external_updated_at: item.lastModifiedDateTime || null,
      status: item.isCancelled ? 'cancelled' : 'active',
      overrides: []
    }
    masters.set(String(item.id), event)
  }
  for (const item of exceptions) {
    const master = masters.get(String(item.seriesMasterId))
    if (!master) continue
    const original = item.originalStart || item.originalStartTime?.dateTime || item.start?.dateTime
    const occurrenceDate = String(original || '').slice(0, 10)
    if (!occurrenceDate) continue
    const dates = mapGraphDates(item)
    const cancelled = Boolean(item.isCancelled)
    const override = {
      occurrence_date: occurrenceDate,
      is_cancelled: cancelled ? 1 : 0,
      override_start_at: cancelled ? null : dates?.start_at || null,
      override_end_at: cancelled ? null : dates?.end_at || null,
      override_title: cancelled ? null : item.subject || null,
      override_description: cancelled ? null : item.bodyPreview || null,
      override_location: cancelled ? null : item.location?.displayName || null,
      external_recurrence_id: String(item.id)
    }
    const existing = master.overrides.find(entry => entry.occurrence_date === occurrenceDate)
    if (existing) Object.assign(existing, override)
    else master.overrides.push(override)
  }
  return [...masters.values()]
}

function rruleToGraphRecurrence(rruleText) {
  const rule = parseRRule(rruleText)
  if (!rule) return null
  const pattern = { interval: rule.interval || 1 }
  if (rule.freq === 'DAILY') pattern.type = 'daily'
  else if (rule.freq === 'WEEKLY') {
    pattern.type = 'weekly'
    const names = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
    if (rule.byDay.length) pattern.daysOfWeek = rule.byDay.map(day => names[day])
  } else if (rule.freq === 'MONTHLY') {
    pattern.type = 'absoluteMonthly'
    pattern.dayOfMonth = rule.byMonthDay || 1
  } else if (rule.freq === 'YEARLY') {
    pattern.type = 'absoluteYearly'
    pattern.dayOfMonth = rule.byMonthDay || 1
    pattern.month = 1
  } else return null
  const range = { startDate: new Date().toISOString().slice(0, 10) }
  if (rule.count) {
    range.type = 'numbered'
    range.numberOfOccurrences = rule.count
  } else if (rule.until) {
    range.type = 'endDate'
    const digits = rule.until.replace(/[^0-9]/g, '')
    range.endDate = digits.length >= 8 ? `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}` : undefined
  } else {
    range.type = 'noEnd'
  }
  return { pattern, range }
}

function buildGraphBody(local) {
  const allDay = Boolean(Number(local.all_day))
  const body = {
    subject: local.title || 'Untitled event',
    body: { contentType: 'text', content: local.description || '' },
    location: { displayName: local.location || '' }
  }
  if (allDay) {
    const startDate = String(local.start_at || '').slice(0, 10)
    const endDate = String(local.end_at || local.start_at || '').slice(0, 10)
    body.isAllDay = true
    body.start = { dateTime: `${startDate}T00:00:00`, timeZone: 'UTC' }
    body.end = { dateTime: `${addDays(endDate >= startDate ? endDate : startDate, 1)}T00:00:00`, timeZone: 'UTC' }
  } else {
    const timeZone = local.timezone || deviceTimeZone()
    body.start = { dateTime: `${String(local.start_at).slice(0, 16)}:00`, timeZone }
    body.end = { dateTime: `${String(local.end_at).slice(0, 16)}:00`, timeZone }
  }
  const rruleText = local.external_rrule || (local.recurrence && local.recurrence !== 'none' ? recurrenceToRRuleForProvider(local.recurrence) : '')
  if (rruleText) {
    const recurrence = rruleToGraphRecurrence(rruleText)
    if (recurrence) body.recurrence = recurrence
  }
  return body
}

function recurrenceToRRuleForProvider(recurrence) {
  switch (String(recurrence || '')) {
    case 'daily':
      return 'FREQ=DAILY'
    case 'weekly':
      return 'FREQ=WEEKLY'
    case 'monthly':
      return 'FREQ=MONTHLY'
    case 'yearly':
      return 'FREQ=YEARLY'
    default:
      return ''
  }
}

export function createMicrosoftProvider({ config = {}, fetchImpl = fetch } = {}) {
  async function fetchEvents(account, calendar, { syncToken = '' } = {}) {
    let url
    if (syncToken && /^https?:\/\//i.test(syncToken)) {
      url = syncToken
    } else {
      const params = new URLSearchParams({
        $select: 'id,iCalUId,subject,bodyPreview,body,location,start,end,isAllDay,isCancelled,recurrence,seriesMasterId,type,changeKey,lastModifiedDateTime,originalStart',
        $top: '100'
      })
      url = `${GRAPH}/me/calendars/${encodeURIComponent(calendar.provider_calendar_id)}/events/delta?${params.toString()}`
    }
    const items = []
    let nextSyncToken = ''
    let guard = 0
    while (url && guard < 100) {
      guard += 1
      const data = await request(fetchImpl, url, { token: account.access_token })
      items.push(...(data?.value || []))
      if (data?.['@odata.deltaLink']) nextSyncToken = data['@odata.deltaLink']
      url = data?.['@odata.nextLink'] || ''
    }
    return { events: normalizeGraphItems(items), nextSyncToken, fullSnapshot: false }
  }

  return {
    provider: 'microsoft',
    fetchCalendars: async account => {
      let url = `${GRAPH}/me/calendars?$top=100&$select=id,name,hexColor,canEdit,isDefaultCalendar`
      const calendars = []
      let guard = 0
      while (url && guard < 20) {
        guard += 1
        const data = await request(fetchImpl, url, { token: account.access_token })
        for (const item of data?.value || []) {
          const canWrite = item.canEdit !== false
          calendars.push({
            provider_calendar_id: String(item.id),
            name: item.name || String(item.id),
            description: '',
            color: item.hexColor || '#C9E1FA',
            timezone: '',
            is_primary: item.isDefaultCalendar ? 1 : 0,
            can_write: canWrite,
            sync_direction: canWrite ? 'two_way' : 'read'
          })
        }
        url = data?.['@odata.nextLink'] || ''
      }
      return calendars
    },
    fetchEvents,
    createEvent: async (account, calendar, local) => {
      const data = await request(
        fetchImpl,
        `${GRAPH}/me/calendars/${encodeURIComponent(calendar.provider_calendar_id)}/events`,
        { method: 'POST', token: account.access_token, body: buildGraphBody(local) }
      )
      return {
        external_event_id: String(data.id),
        external_etag: data['@odata.etag'] || data.changeKey || '',
        external_updated_at: data.lastModifiedDateTime || new Date().toISOString()
      }
    },
    updateEvent: async (account, calendar, externalEventId, local) => {
      const data = await request(fetchImpl, `${GRAPH}/me/events/${encodeURIComponent(externalEventId)}`, {
        method: 'PATCH',
        token: account.access_token,
        body: buildGraphBody(local)
      })
      return {
        external_event_id: String(data.id || externalEventId),
        external_etag: data['@odata.etag'] || data.changeKey || '',
        external_updated_at: data.lastModifiedDateTime || new Date().toISOString()
      }
    },
    deleteEvent: async (account, calendar, externalEventId) => {
      await request(fetchImpl, `${GRAPH}/me/events/${encodeURIComponent(externalEventId)}`, {
        method: 'DELETE',
        token: account.access_token
      })
      return true
    },
    refreshToken: async account => refreshOAuthTokens('microsoft', config, account.refresh_token, fetchImpl),
    fetchProfile: async account => {
      const data = await request(fetchImpl, `${GRAPH}/me?$select=id,mail,userPrincipalName,displayName`, {
        token: account.access_token
      })
      return {
        provider_account_id: data?.id || '',
        email: data?.mail || data?.userPrincipalName || '',
        display_name: data?.displayName || data?.mail || 'Microsoft Calendar'
      }
    }
  }
}

export { normalizeGraphItems, buildGraphBody, parseRRule }
