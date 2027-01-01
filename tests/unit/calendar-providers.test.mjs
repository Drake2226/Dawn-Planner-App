import test from 'node:test'
import assert from 'node:assert/strict'
import { createGoogleProvider } from '../../src/services/calendar/googleProvider.js'
import { createMicrosoftProvider } from '../../src/services/calendar/microsoftProvider.js'
import { createIcsProvider } from '../../src/services/calendar/icsProvider.js'
import {
  oauthConfig,
  isOAuthConfigured,
  buildAuthorizationRequest,
  exchangeAuthorizationCode,
  refreshOAuthTokens,
  revokeOAuthToken,
  parseOAuthCallback,
  createPkcePair,
  codeChallengeFor
} from '../../src/services/calendar/oauth.js'
import { formatLocalDateTime, localDateOf, parseDateTime } from '../../src/utils/calendar/time.js'

function jsonResponse(data, { status = 200, headers = {} } = {}) {
  const lower = Object.fromEntries(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]))
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: key => lower[String(key).toLowerCase()] ?? null },
    json: async () => data,
    text: async () => (typeof data === 'string' ? data : JSON.stringify(data))
  }
}

test('Google Calendar provider lists calendars, incrementally fetches and normalizes events', async () => {
  const requests = []
  const expectedUtcStart = formatLocalDateTime(new Date('2025-02-10T09:00:00Z'))
  const expectedExceptionDate = localDateOf(parseDateTime('2025-02-24T12:00:00Z'))
  const responses = [
    // calendarList
    jsonResponse({
      items: [
        { id: 'primary', summary: 'Owner', summaryOverride: 'My Calendar', backgroundColor: '#ffddaa', timeZone: 'UTC', primary: true, accessRole: 'owner' },
        { id: 'shared', summary: 'Holidays', accessRole: 'reader' }
      ]
    }),
    // events page 1
    jsonResponse({
      items: [
        {
          id: 'timed-1',
          iCalUID: 'timed-1@google.com',
          summary: 'Team sync',
          description: 'Weekly status',
          location: 'Room 4',
          status: 'confirmed',
          etag: '"etag-1"',
          updated: '2025-02-09T10:00:00.000Z',
          start: { dateTime: '2025-02-10T09:00:00Z', timeZone: 'UTC' },
          end: { dateTime: '2025-02-10T10:00:00Z', timeZone: 'UTC' }
        },
        {
          id: 'allday-1',
          summary: 'Conference',
          etag: '"etag-2"',
          updated: '2025-02-09T11:00:00.000Z',
          start: { date: '2025-02-10' },
          end: { date: '2025-02-12' }
        },
        {
          id: 'master-1',
          iCalUID: 'master-1@google.com',
          summary: 'Standup',
          status: 'confirmed',
          etag: '"etag-3"',
          updated: '2025-02-09T12:00:00.000Z',
          start: { dateTime: '2025-02-10T09:30:00Z', timeZone: 'UTC' },
          end: { dateTime: '2025-02-10T09:45:00Z', timeZone: 'UTC' },
          recurrence: ['RRULE:FREQ=WEEKLY;BYDAY=MO;COUNT=3', 'EXDATE;TZID=Asia/Manila:20250217T093000']
        },
        {
          id: 'cancelled-1',
          summary: 'Cancelled meeting',
          status: 'cancelled',
          etag: '"etag-4"',
          updated: '2025-02-09T13:00:00.000Z',
          start: { dateTime: '2025-02-10T11:00:00Z' },
          end: { dateTime: '2025-02-10T12:00:00Z' }
        }
      ],
      nextPageToken: 'page-2'
    }),
    // events page 2
    jsonResponse({
      items: [
        {
          id: 'exception-1',
          recurringEventId: 'master-1',
          originalStartTime: { dateTime: '2025-02-24T12:00:00Z', timeZone: 'UTC' },
          summary: 'Standup (moved)',
          description: 'Moved later',
          location: 'Room 9',
          status: 'confirmed',
          start: { dateTime: '2025-02-24T14:00:00Z', timeZone: 'UTC' },
          end: { dateTime: '2025-02-24T14:30:00Z', timeZone: 'UTC' }
        }
      ],
      nextSyncToken: 'sync-token-1'
    }),
    // userinfo
    jsonResponse({ sub: 'user-123', email: 'me@example.com', name: 'Me Example' }),
    // token refresh
    jsonResponse({ access_token: 'fresh-token', expires_in: 3600, refresh_token: 'fresh-refresh', scope: 'calendar' }),
    // create event
    jsonResponse({ id: 'created-1', etag: '"etag-c"', updated: '2025-02-10T00:00:00.000Z' }),
    // update event
    jsonResponse({ id: 'created-1', etag: '"etag-u"', updated: '2025-02-10T01:00:00.000Z' }),
    // delete (204)
    jsonResponse(null, { status: 204 })
  ]
  const fetchImpl = async (url, init = {}) => {
    requests.push({ url, init })
    const next = responses.shift()
    assert.ok(next, `unexpected request ${url}`)
    return next
  }
  const provider = createGoogleProvider({ config: { clientId: 'gid', redirectUri: 'app://callback' }, fetchImpl })
  const account = { access_token: 'access-1', refresh_token: 'refresh-1' }

  const calendars = await provider.fetchCalendars(account)
  assert.equal(calendars.length, 2)
  assert.equal(calendars[0].provider_calendar_id, 'primary')
  assert.equal(calendars[0].name, 'My Calendar')
  assert.equal(calendars[0].can_write, true)
  assert.equal(calendars[0].sync_direction, 'two_way')
  assert.equal(calendars[1].name, 'Holidays')
  assert.equal(calendars[1].can_write, false)
  assert.equal(calendars[1].sync_direction, 'read')
  assert.equal(requests[0].init.headers.Authorization, 'Bearer access-1')
  assert.match(requests[0].url, /calendarList\?maxResults=250/)

  const fetched = await provider.fetchEvents(account, { provider_calendar_id: 'primary' }, { syncToken: 'old-token' })
  assert.equal(fetched.nextSyncToken, 'sync-token-1')
  assert.equal(fetched.fullSnapshot, false)
  assert.equal(fetched.events.length, 4)
  assert.match(requests[1].url, /calendars\/primary\/events\?/)
  assert.match(requests[1].url, /syncToken=old-token/)
  assert.match(requests[1].url, /singleEvents=false/)
  assert.match(requests[1].url, /showDeleted=true/)
  assert.match(requests[2].url, /pageToken=page-2/)

  const timed = fetched.events.find(event => event.external_event_id === 'timed-1')
  assert.equal(timed.start_at, expectedUtcStart)
  assert.equal(timed.description, 'Weekly status')
  assert.equal(timed.location, 'Room 4')
  assert.equal(timed.external_uid, 'timed-1@google.com')
  assert.equal(timed.external_etag, '"etag-1"')
  assert.equal(timed.external_updated_at, '2025-02-09T10:00:00.000Z')
  assert.equal(timed.all_day, 0)

  const allDay = fetched.events.find(event => event.external_event_id === 'allday-1')
  assert.equal(allDay.all_day, 1)
  assert.equal(allDay.start_at, '2025-02-10T00:00')
  assert.equal(allDay.end_at, '2025-02-11T23:59')

  const master = fetched.events.find(event => event.external_event_id === 'master-1')
  assert.equal(master.recurrence, 'weekly')
  assert.equal(master.external_rrule, 'FREQ=WEEKLY;BYDAY=MO;COUNT=3')
  assert.equal(master.overrides.length, 2)
  const exdate = master.overrides.find(override => override.occurrence_date === '2025-02-17')
  assert.equal(exdate.is_cancelled, 1)
  const moved = master.overrides.find(override => override.occurrence_date === expectedExceptionDate)
  assert.equal(moved.is_cancelled, 0)
  assert.equal(moved.override_title, 'Standup (moved)')
  assert.equal(moved.override_start_at, formatLocalDateTime(new Date('2025-02-24T14:00:00Z')))
  assert.equal(moved.override_location, 'Room 9')
  assert.equal(fetched.events.some(event => event.external_event_id === 'exception-1'), false)

  const cancelled = fetched.events.find(event => event.external_event_id === 'cancelled-1')
  assert.equal(cancelled.status, 'cancelled')

  const profile = await provider.fetchProfile(account)
  assert.deepEqual(profile, { provider_account_id: 'user-123', email: 'me@example.com', display_name: 'Me Example' })
  assert.match(requests[3].url, /oauth2\/v3\/userinfo/)

  const tokens = await provider.refreshToken(account)
  assert.equal(tokens.access_token, 'fresh-token')
  assert.equal(tokens.refresh_token, 'fresh-refresh')
  assert.ok(new Date(tokens.token_expires_at).getTime() > Date.now())
  const refreshBody = new URLSearchParams(requests[4].init.body)
  assert.equal(refreshBody.get('grant_type'), 'refresh_token')
  assert.equal(refreshBody.get('refresh_token'), 'refresh-1')
  assert.equal(refreshBody.get('client_id'), 'gid')

  const created = await provider.createEvent(account, { provider_calendar_id: 'primary' }, {
    title: 'New event',
    description: 'Notes',
    location: 'Office',
    start_at: '2025-02-12T09:00',
    end_at: '2025-02-12T10:30',
    all_day: 0,
    recurrence: 'weekly',
    timezone: 'Asia/Manila'
  })
  assert.equal(created.external_event_id, 'created-1')
  assert.equal(created.external_etag, '"etag-c"')
  assert.equal(requests[5].init.method, 'POST')
  const createBody = JSON.parse(requests[5].init.body)
  assert.equal(createBody.summary, 'New event')
  assert.equal(createBody.start.dateTime, '2025-02-12T09:00:00')
  assert.equal(createBody.start.timeZone, 'Asia/Manila')
  assert.deepEqual(createBody.recurrence, ['RRULE:FREQ=WEEKLY'])

  const updated = await provider.updateEvent(account, { provider_calendar_id: 'primary' }, 'created-1', {
    title: 'All day',
    description: '',
    location: '',
    start_at: '2025-02-13T00:00',
    end_at: '2025-02-13T23:59',
    all_day: 1,
    recurrence: 'none',
    external_etag: '"etag-c"'
  })
  assert.equal(requests[6].init.method, 'PATCH')
  assert.equal(requests[6].init.headers['If-Match'], '"etag-c"')
  const updateBody = JSON.parse(requests[6].init.body)
  assert.deepEqual(updateBody.start, { date: '2025-02-13' })
  assert.deepEqual(updateBody.end, { date: '2025-02-14' })
  assert.equal(updated.external_etag, '"etag-u"')
  assert.equal(updated.external_event_id, 'created-1')

  await provider.deleteEvent(account, { provider_calendar_id: 'primary' }, 'created-1')
  assert.equal(requests[7].init.method, 'DELETE')
  assert.match(requests[7].url, /events\/created-1$/)
})

test('Google provider retries expired sync tokens and normalizes API errors', async () => {
  const requests = []
  const fetchImpl = async (url, init = {}) => {
    requests.push({ url, init })
    if (requests.length === 1) {
      return jsonResponse({ error: { message: 'Sync token invalid', status: 'GONE' } }, { status: 410 })
    }
    if (requests.length === 2) {
      return jsonResponse({ items: [{ id: 'fresh-1', summary: 'Fresh', start: { dateTime: '2025-02-10T09:00:00Z' }, end: { dateTime: '2025-02-10T10:00:00Z' } }], nextSyncToken: 'fresh-token' })
    }
    if (requests.length === 3) {
      return jsonResponse({ error: { message: 'Invalid Credentials', status: 'UNAUTHENTICATED' } }, { status: 401 })
    }
    if (requests.length === 4) {
      return jsonResponse({ error: { message: 'Quota exceeded', status: 'RESOURCE_EXHAUSTED' } }, { status: 429, headers: { 'Retry-After': '30' } })
    }
    throw new TypeError('Failed to fetch')
  }
  const provider = createGoogleProvider({ config: { clientId: 'gid' }, fetchImpl })
  const account = { access_token: 'token' }
  const result = await provider.fetchEvents(account, { provider_calendar_id: 'primary' }, { syncToken: 'stale-token' })
  assert.equal(result.nextSyncToken, 'fresh-token')
  assert.equal(result.events[0].external_event_id, 'fresh-1')
  assert.equal(requests.length, 2)
  assert.match(requests[0].url, /syncToken=stale-token/)
  assert.equal(/syncToken=/.test(requests[1].url), false, 'retry drops the expired syncToken')

  await assert.rejects(
    () => provider.fetchEvents(account, { provider_calendar_id: 'primary' }, {}),
    error => error.status === 401 && error.code === 'auth_expired' && /Invalid Credentials/.test(error.message)
  )
  await assert.rejects(
    () => provider.fetchCalendars(account),
    error => error.status === 429 && error.retryAfter === '30' && /Quota exceeded/.test(error.message)
  )
  await assert.rejects(
    () => provider.fetchCalendars(account),
    error => error.code === 'network' && /Failed to fetch/.test(error.message)
  )
})

test('Microsoft Graph provider normalizes calendars, delta events, recurrence and exceptions', async () => {
  const requests = []
  const expectedUtcStart = formatLocalDateTime(new Date(Date.UTC(2025, 1, 10, 9, 0, 0)))
  const expectedMovedStart = formatLocalDateTime(new Date(Date.UTC(2025, 1, 19, 11, 0, 0)))
  const responses = [
    // calendars
    jsonResponse({
      value: [
        { id: 'cal-1', name: 'Calendar', hexColor: '#abcdef', canEdit: true, isDefaultCalendar: true },
        { id: 'cal-2', name: 'Shared', canEdit: false }
      ]
    }),
    // delta page 1
    jsonResponse({
      value: [
        {
          id: 'ms-1',
          iCalUId: 'ms-1@outlook.com',
          subject: 'Outlook meeting',
          bodyPreview: 'Preview text',
          location: { displayName: 'Teams' },
          start: { dateTime: '2025-02-10T09:00:00.0000000', timeZone: 'UTC' },
          end: { dateTime: '2025-02-10T10:00:00.0000000', timeZone: 'UTC' },
          isAllDay: false,
          changeKey: 'change-1',
          lastModifiedDateTime: '2025-02-09T10:00:00Z',
          type: 'singleInstance'
        },
        {
          id: 'ms-allday',
          subject: 'Out of office',
          start: { dateTime: '2025-02-10T00:00:00.0000000', timeZone: 'UTC' },
          end: { dateTime: '2025-02-12T00:00:00.0000000', timeZone: 'UTC' },
          isAllDay: true,
          changeKey: 'change-2'
        },
        {
          id: 'ms-series',
          iCalUId: 'ms-series@outlook.com',
          subject: 'Class',
          start: { dateTime: '2025-02-10T10:00:00.0000000', timeZone: 'UTC' },
          end: { dateTime: '2025-02-10T11:00:00.0000000', timeZone: 'UTC' },
          type: 'seriesMaster',
          changeKey: 'change-3',
          recurrence: {
            pattern: { type: 'weekly', interval: 2, daysOfWeek: ['monday', 'wednesday'] },
            range: { type: 'numbered', numberOfOccurrences: 4 }
          }
        },
        { id: 'ms-removed', '@removed': { reason: 'deleted' } }
      ],
      '@odata.nextLink': 'https://graph.microsoft.com/v1.0/next-page'
    }),
    // delta page 2
    jsonResponse({
      value: [
        {
          id: 'ms-exception',
          seriesMasterId: 'ms-series',
          type: 'exception',
          subject: 'Class (moved)',
          originalStart: '2025-02-19T10:00:00.0000000',
          start: { dateTime: '2025-02-19T11:00:00.0000000', timeZone: 'UTC' },
          end: { dateTime: '2025-02-19T12:00:00.0000000', timeZone: 'UTC' },
          changeKey: 'change-4'
        }
      ],
      '@odata.deltaLink': 'https://graph.microsoft.com/v1.0/delta-link-1'
    }),
    // profile
    jsonResponse({ id: 'ms-user', mail: 'me@outlook.com', userPrincipalName: 'me@outlook.com', displayName: 'Me Outlook' }),
    // create
    jsonResponse({ id: 'new-ms', changeKey: 'change-new', lastModifiedDateTime: '2025-02-10T00:00:00Z', '@odata.etag': 'W/"etag-new"' }),
    // update
    jsonResponse({ id: 'new-ms', changeKey: 'change-upd', lastModifiedDateTime: '2025-02-10T01:00:00Z', '@odata.etag': 'W/"etag-upd"' }),
    // delete
    jsonResponse(null, { status: 204 }),
    // refresh token
    jsonResponse({ access_token: 'ms-access', expires_in: 3600, refresh_token: 'ms-refresh' })
  ]
  const fetchImpl = async (url, init = {}) => {
    requests.push({ url, init })
    const next = responses.shift()
    assert.ok(next, `unexpected request ${url}`)
    return next
  }
  const provider = createMicrosoftProvider({ config: { clientId: 'mid', tenant: 'contoso' }, fetchImpl })
  const account = { access_token: 'ms-token', refresh_token: 'ms-refresh-old' }

  const calendars = await provider.fetchCalendars(account)
  assert.equal(calendars.length, 2)
  assert.equal(calendars[0].provider_calendar_id, 'cal-1')
  assert.equal(calendars[0].can_write, true)
  assert.equal(calendars[0].color, '#abcdef')
  assert.equal(calendars[0].sync_direction, 'two_way')
  assert.equal(calendars[1].can_write, false)
  assert.match(requests[0].url, /\/me\/calendars\?/)
  assert.equal(requests[0].init.headers.Authorization, 'Bearer ms-token')

  const fetched = await provider.fetchEvents(account, { provider_calendar_id: 'cal-1' }, { syncToken: '' })
  assert.equal(fetched.nextSyncToken, 'https://graph.microsoft.com/v1.0/delta-link-1')
  assert.equal(fetched.events.length, 4)
  assert.match(requests[1].url, /\/me\/calendars\/cal-1\/events\/delta\?/)
  assert.equal(requests[2].url, 'https://graph.microsoft.com/v1.0/next-page')

  const timed = fetched.events.find(event => event.external_event_id === 'ms-1')
  assert.equal(timed.start_at, expectedUtcStart)
  assert.equal(timed.description, 'Preview text')
  assert.equal(timed.location, 'Teams')
  assert.equal(timed.external_etag, 'change-1')
  assert.equal(timed.external_updated_at, '2025-02-09T10:00:00Z')
  assert.equal(timed.external_uid, 'ms-1@outlook.com')

  const allDay = fetched.events.find(event => event.external_event_id === 'ms-allday')
  assert.equal(allDay.all_day, 1)
  assert.equal(allDay.end_at, '2025-02-11T23:59')

  const series = fetched.events.find(event => event.external_event_id === 'ms-series')
  assert.equal(series.recurrence, 'weekly')
  assert.equal(series.external_rrule, 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=4')
  assert.equal(series.overrides.length, 1)
  assert.equal(series.overrides[0].occurrence_date, '2025-02-19')
  assert.equal(series.overrides[0].override_start_at, expectedMovedStart)
  assert.equal(series.overrides[0].override_title, 'Class (moved)')
  assert.equal(fetched.events.some(event => event.external_event_id === 'ms-exception'), false)

  const removed = fetched.events.find(event => event.external_event_id === 'ms-removed')
  assert.equal(removed.status, 'cancelled')

  // Incremental URL is used directly when the sync token is a deltaLink.
  const deltaFetch = async (url, init = {}) => {
    requests.push({ url, init })
    return jsonResponse({ value: [], '@odata.deltaLink': 'https://graph.microsoft.com/v1.0/delta-link-2' })
  }
  const deltaProvider = createMicrosoftProvider({ config: { clientId: 'mid' }, fetchImpl: deltaFetch })
  const deltaResult = await deltaProvider.fetchEvents(account, { provider_calendar_id: 'cal-1' }, { syncToken: 'https://graph.microsoft.com/v1.0/delta-link-1' })
  assert.equal(deltaResult.nextSyncToken, 'https://graph.microsoft.com/v1.0/delta-link-2')
  assert.equal(requests[3].url, 'https://graph.microsoft.com/v1.0/delta-link-1')

  const profile = await provider.fetchProfile(account)
  assert.equal(profile.email, 'me@outlook.com')
  assert.equal(profile.display_name, 'Me Outlook')
  assert.equal(profile.provider_account_id, 'ms-user')

  const created = await provider.createEvent(account, { provider_calendar_id: 'cal-1' }, {
    title: 'Review',
    description: 'Agenda',
    location: 'Room 1',
    start_at: '2025-02-14T09:00',
    end_at: '2025-02-14T10:00',
    all_day: 0,
    recurrence: 'daily',
    timezone: 'UTC'
  })
  assert.equal(created.external_event_id, 'new-ms')
  assert.equal(created.external_etag, 'W/"etag-new"')
  assert.equal(requests[5].init.method, 'POST')
  const createBody = JSON.parse(requests[5].init.body)
  assert.equal(createBody.subject, 'Review')
  assert.equal(createBody.start.dateTime, '2025-02-14T09:00:00')
  assert.equal(createBody.recurrence.pattern.type, 'daily')
  assert.equal(createBody.recurrence.range.type, 'noEnd')

  const updated = await provider.updateEvent(account, { provider_calendar_id: 'cal-1' }, 'new-ms', {
    title: 'Review moved',
    description: '',
    location: '',
    start_at: '2025-02-14T00:00',
    end_at: '2025-02-14T23:59',
    all_day: 1,
    recurrence: 'none'
  })
  assert.equal(requests[6].init.method, 'PATCH')
  assert.match(requests[6].url, /\/me\/events\/new-ms$/)
  const updateBody = JSON.parse(requests[6].init.body)
  assert.equal(updateBody.isAllDay, true)
  assert.equal(updateBody.end.dateTime, '2025-02-15T00:00:00')
  assert.equal(updated.external_etag, 'W/"etag-upd"')

  await provider.deleteEvent(account, { provider_calendar_id: 'cal-1' }, 'new-ms')
  assert.equal(requests[7].init.method, 'DELETE')
  assert.match(requests[7].url, /\/me\/events\/new-ms$/)

  const tokens = await provider.refreshToken(account)
  assert.equal(tokens.access_token, 'ms-access')
  const refreshBody = new URLSearchParams(requests[8].init.body)
  assert.equal(refreshBody.get('refresh_token'), 'ms-refresh-old')
  assert.match(requests[8].url, /login\.microsoftonline\.com\/contoso\/oauth2\/v2\.0\/token/)
  assert.match(refreshBody.get('scope'), /Calendars\.ReadWrite/)
})

test('ICS feed provider parses read-only feeds and normalizes errors', async () => {
  const feed = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'BEGIN:VEVENT',
    'UID:feed-evt-1@example.com',
    'SUMMARY:Feed meeting',
    'DTSTART:20250210T090000',
    'DTEND:20250210T100000',
    'RRULE:FREQ=DAILY;COUNT=2',
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n')
  let calls = 0
  let mode = 'ok'
  const fetchImpl = async (url, init) => {
    calls += 1
    assert.equal(url, 'https://example.com/team.ics')
    if (mode === 'http403') return jsonResponse('Forbidden', { status: 403 })
    if (mode === 'network') throw new TypeError('Failed to fetch')
    return { ok: true, status: 200, headers: { get: () => null }, text: async () => feed }
  }
  const provider = createIcsProvider({ fetchImpl })
  const account = { provider: 'ics', feed_url: 'https://example.com/team.ics', display_name: 'Team feed' }

  const calendars = await provider.fetchCalendars(account)
  assert.equal(calendars.length, 1)
  assert.equal(calendars[0].provider_calendar_id, 'ics-feed')
  assert.equal(calendars[0].can_write, false)
  assert.equal(calendars[0].sync_direction, 'read')

  const result = await provider.fetchEvents(account, calendars[0])
  assert.equal(result.fullSnapshot, true)
  assert.equal(result.nextSyncToken, '')
  assert.equal(result.events.length, 1)
  const event = result.events[0]
  assert.equal(event.external_event_id, 'feed-evt-1@example.com')
  assert.equal(event.external_uid, 'feed-evt-1@example.com')
  assert.equal(event.title, 'Feed meeting')
  assert.equal(event.start_at, '2025-02-10T09:00')
  assert.equal(event.recurrence, 'daily')
  assert.equal(event.external_rrule, 'FREQ=DAILY;COUNT=2')
  assert.match(event.external_etag, /^ics-/)
  assert.equal(event.status, 'active')
  const firstEtag = event.external_etag
  const again = await provider.fetchEvents(account, calendars[0])
  assert.equal(again.events[0].external_etag, firstEtag)

  mode = 'http403'
  await assert.rejects(() => provider.fetchEvents(account, calendars[0]), error => error.status === 403 && error.code === 'auth_expired')
  mode = 'network'
  await assert.rejects(() => provider.fetchEvents(account, calendars[0]), error => error.code === 'network')
  await assert.rejects(
    () => provider.fetchEvents({ feed_url: 'ftp://example.com/feed.ics' }, calendars[0]),
    error => error.code === 'invalid_feed'
  )
  await assert.rejects(() => provider.createEvent(account, calendars[0], {}), error => error.code === 'read_only' && error.status === 405)
  await assert.rejects(() => provider.updateEvent(account, calendars[0], 'x', {}), error => error.code === 'read_only')
  await assert.rejects(() => provider.deleteEvent(account, calendars[0], 'x'), error => error.code === 'read_only')
  assert.ok(calls >= 2)
})

test('OAuth PKCE helpers build authorization URLs, exchange/refresh tokens and parse callbacks', async () => {
  const google = oauthConfig('google', { clientId: 'gid', redirectUri: 'dawn://cb' })
  assert.equal(google.clientId, 'gid')
  assert.equal(google.redirectUri, 'dawn://cb')
  assert.match(google.authorizeUrl, /accounts\.google\.com/)
  assert.match(google.tokenUrl, /oauth2\.googleapis\.com\/token/)
  assert.ok(google.scopes.includes('https://www.googleapis.com/auth/calendar.events'))
  const microsoft = oauthConfig('microsoft', { clientId: 'mid', tenant: 'contoso' })
  assert.match(microsoft.authorizeUrl, /login\.microsoftonline\.com\/contoso\/oauth2\/v2\.0\/authorize/)
  assert.match(microsoft.tokenUrl, /contoso\/oauth2\/v2\.0\/token/)
  assert.ok(microsoft.scopes.includes('offline_access'))
  assert.ok(microsoft.scopes.includes('Calendars.ReadWrite'))
  assert.throws(() => oauthConfig('apple'), /not supported/)
  assert.equal(isOAuthConfigured('google', { clientId: '' }), false)
  assert.equal(isOAuthConfigured('google', { clientId: 'gid' }), true)
  assert.equal(isOAuthConfigured('yahoo', {}), false)

  const pair = await createPkcePair()
  assert.ok(pair.codeVerifier.length >= 43)
  assert.equal(pair.codeChallenge, await codeChallengeFor(pair.codeVerifier))
  assert.match(pair.codeChallenge, /^[A-Za-z0-9_-]+$/)

  const request = await buildAuthorizationRequest('google', { clientId: 'gid', redirectUri: 'dawn://cb' })
  const url = new URL(request.url)
  assert.equal(url.origin + url.pathname, 'https://accounts.google.com/o/oauth2/v2/auth')
  assert.equal(url.searchParams.get('client_id'), 'gid')
  assert.equal(url.searchParams.get('redirect_uri'), 'dawn://cb')
  assert.equal(url.searchParams.get('response_type'), 'code')
  assert.equal(url.searchParams.get('code_challenge'), await codeChallengeFor(request.codeVerifier))
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256')
  assert.equal(url.searchParams.get('state'), request.state)
  assert.equal(url.searchParams.get('access_type'), 'offline')
  assert.match(url.searchParams.get('scope'), /calendar\.events/)
  const second = await buildAuthorizationRequest('microsoft', { clientId: 'mid', tenant: 'contoso', redirectUri: 'dawn://cb' })
  assert.notEqual(second.state, request.state)
  assert.notEqual(second.codeVerifier, request.codeVerifier)
  const msUrl = new URL(second.url)
  assert.equal(msUrl.searchParams.get('response_mode'), 'query')
  assert.match(msUrl.searchParams.get('scope'), /Calendars\.ReadWrite/)
  await assert.rejects(() => buildAuthorizationRequest('google', { clientId: '' }), /client id/i)
  await assert.rejects(() => buildAuthorizationRequest('apple', { clientId: 'x' }), /not supported/)

  const calls = []
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, init })
    if (calls.length === 1) {
      return jsonResponse({ access_token: 'access-1', refresh_token: 'refresh-1', expires_in: 3600, scope: 'calendar', token_type: 'Bearer' })
    }
    if (calls.length === 2) {
      return jsonResponse({ error: 'invalid_grant', error_description: 'Code expired' }, { status: 400 })
    }
    if (calls.length === 3) {
      return jsonResponse({ access_token: 'access-2', expires_in: 1800 })
    }
    return jsonResponse({})
  }
  const tokens = await exchangeAuthorizationCode(
    'google',
    { clientId: 'gid', redirectUri: 'dawn://cb' },
    { code: 'auth-code', codeVerifier: 'verifier-1', redirectUri: 'dawn://cb' },
    fetchImpl
  )
  assert.equal(tokens.access_token, 'access-1')
  assert.equal(tokens.refresh_token, 'refresh-1')
  assert.equal(tokens.scopes, 'calendar')
  assert.ok(new Date(tokens.token_expires_at).getTime() > Date.now())
  const exchangeBody = new URLSearchParams(calls[0].init.body)
  assert.equal(calls[0].url, 'https://oauth2.googleapis.com/token')
  assert.equal(exchangeBody.get('client_id'), 'gid')
  assert.equal(exchangeBody.get('grant_type'), 'authorization_code')
  assert.equal(exchangeBody.get('code'), 'auth-code')
  assert.equal(exchangeBody.get('code_verifier'), 'verifier-1')
  assert.equal(exchangeBody.get('redirect_uri'), 'dawn://cb')

  await assert.rejects(
    () => exchangeAuthorizationCode('google', { clientId: 'gid' }, { code: 'bad', codeVerifier: 'v', redirectUri: 'dawn://cb' }, fetchImpl),
    error => error.status === 400 && error.code === 'invalid_grant' && /Code expired/.test(error.message)
  )
  await assert.rejects(() => refreshOAuthTokens('google', { clientId: 'gid' }, '', fetchImpl), error => error.code === 'invalid_grant')
  const refreshed = await refreshOAuthTokens('google', { clientId: 'gid' }, 'refresh-old', fetchImpl)
  assert.equal(refreshed.access_token, 'access-2')
  const refreshBody = new URLSearchParams(calls[2].init.body)
  assert.equal(refreshBody.get('grant_type'), 'refresh_token')
  assert.equal(refreshBody.get('refresh_token'), 'refresh-old')
  assert.equal(await revokeOAuthToken('google', { clientId: 'gid' }, 'access-1', fetchImpl), true)
  assert.match(calls[3].url, /oauth2\.googleapis\.com\/revoke\?token=access-1/)
  assert.equal(await revokeOAuthToken('microsoft', { clientId: 'mid' }, 'token', fetchImpl), false)
  assert.equal(await revokeOAuthToken('google', {}, 'token', fetchImpl), true)

  const callback = parseOAuthCallback('dawn://cb?code=abc&state=xyz')
  assert.equal(callback.code, 'abc')
  assert.equal(callback.state, 'xyz')
  assert.equal(callback.error, '')
  const denied = parseOAuthCallback('dawn://cb?error=access_denied&error_description=User%20denied&state=xyz')
  assert.equal(denied.error, 'access_denied')
  assert.match(denied.errorDescription, /User denied/)
  assert.equal(denied.state, 'xyz')
  assert.equal(parseOAuthCallback('not a url').error, 'invalid_callback')
})
