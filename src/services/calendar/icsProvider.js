// ICS feed provider adapter. Feeds are read-only snapshots parsed with the
// shared RFC 5545 parser; UID-based deduplication is handled by the sync engine.
import { parseIcs } from '../../utils/calendar/ics.js'

function hashText(text) {
  let hash = 2166136261
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return `ics-${(hash >>> 0).toString(16)}`
}

function readOnlyError() {
  const error = new Error('ICS feeds are read-only. Import the calendar as a file to edit events locally.')
  error.code = 'read_only'
  error.status = 405
  return error
}

export function createIcsProvider({ fetchImpl = fetch } = {}) {
  return {
    provider: 'ics',
    fetchCalendars: async account => [
      {
        provider_calendar_id: 'ics-feed',
        name: account.display_name || 'ICS calendar feed',
        description: account.feed_url || '',
        color: '#C9E1FA',
        timezone: '',
        is_primary: 1,
        can_write: false,
        sync_direction: 'read'
      }
    ],
    fetchEvents: async account => {
      const url = String(account.feed_url || '')
      if (!/^https?:\/\//i.test(url)) {
        const error = new Error('This ICS feed URL is not valid.')
        error.code = 'invalid_feed'
        error.status = 400
        throw error
      }
      let response
      try {
        response = await fetchImpl(url, { method: 'GET', headers: { Accept: 'text/calendar, text/plain, */*' } })
      } catch (error) {
        const wrapped = new Error(error?.message || 'Network error while fetching the ICS feed.')
        wrapped.code = 'network'
        throw wrapped
      }
      if (!response.ok) {
        const error = new Error(`The ICS feed could not be loaded (${response.status}).`)
        error.status = Number(response.status) || 400
        error.code = response.status === 401 || response.status === 403 ? 'auth_expired' : 'feed_error'
        error.retryAfter = response.headers?.get?.('Retry-After') || null
        throw error
      }
      const text = await response.text()
      const parsed = parseIcs(text)
      const events = parsed.events.map((event, index) => {
        const uid = String(event.uid || `ics-${index}-${hashText(`${event.title}|${event.start_at}`)}`)
        const etag = hashText(
          JSON.stringify([
            event.title,
            event.description,
            event.location,
            event.start_at,
            event.end_at,
            event.all_day,
            event.recurrence,
            event.external_rrule,
            event.overrides
          ])
        )
        return {
          external_event_id: uid,
          external_uid: uid,
          title: event.title,
          description: event.description || '',
          location: event.location || '',
          start_at: event.start_at,
          end_at: event.end_at,
          all_day: event.all_day ? 1 : 0,
          recurrence: event.recurrence || 'none',
          external_rrule: event.external_rrule || '',
          timezone: '',
          external_etag: etag,
          external_updated_at: null,
          status: event.status === 'CANCELLED' ? 'cancelled' : 'active',
          overrides: event.overrides || []
        }
      })
      return { events, nextSyncToken: '', fullSnapshot: true }
    },
    createEvent: async () => {
      throw readOnlyError()
    },
    updateEvent: async () => {
      throw readOnlyError()
    },
    deleteEvent: async () => {
      throw readOnlyError()
    }
  }
}
