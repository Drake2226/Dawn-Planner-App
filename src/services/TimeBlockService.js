import * as blockRepo from 'src/database/repositories/timeBlockRepository'
import * as eventRepo from 'src/database/repositories/eventRepository'
import { piniaInstance } from 'src/stores'
import { useUiStore } from 'src/stores/ui'
import { expandEvents } from 'src/services/EventService'
import { previewConflicts, recheckRange } from 'src/services/ConflictService'
import {
  parseLocalDateTime, toLocalDateTimeInput, todayISO, addDays, combineDateTime
} from 'src/utils/dates'

function uiRef() { return useUiStore(piniaInstance) }

export const RECURRENCE_RULES = ['none', 'daily', 'weekdays', 'weekly', 'custom']

function diffMinutes(start, end) {
  const a = parseLocalDateTime(start)
  const b = parseLocalDateTime(end)
  if (!a || !b) return 0
  return Math.round((b.getTime() - a.getTime()) / 60000)
}

export async function previewBlockConflicts(data = {}, excludeId = null) {
  if (!data.start_at || !data.end_at) return []
  return previewConflicts({
    item_type: 'time_block',
    id: excludeId || null,
    title: data.title || 'Time block',
    start_at: data.start_at,
    end_at: data.end_at,
    all_day: 0,
    status: data.status || 'planned'
  })
}

async function recheckBlockRange(block) {
  if (!block?.start_at) return null
  const startDate = String(block.start_at).slice(0, 10)
  const endDate = String(block.end_at || block.start_at).slice(0, 10)
  try {
    return await recheckRange({ rangeStart: addDays(startDate, -1), rangeEnd: addDays(endDate >= startDate ? endDate : startDate, 1) })
  } catch {
    return null
  }
}

export async function createBlock(data) {
  if (!data.start_at || !data.end_at) throw new Error('Start and end times are required.')
  const start = parseLocalDateTime(data.start_at)
  const end = parseLocalDateTime(data.end_at)
  if (!start || !end || end <= start) throw new Error('End time must be after start time.')
  const id = await blockRepo.createBlock({
    task_id: data.task_id ?? null,
    title: data.title || 'Time block',
    description: data.description || '',
    start_at: data.start_at,
    end_at: data.end_at,
    timezone: data.timezone || '',
    status: data.status || 'planned',
    color: data.color || '#C9E1FA',
    recurrence_rule: data.recurrence_rule || 'none',
    actual_duration_seconds: data.actual_duration_seconds || 0
  })
  const created = await blockRepo.getBlock(id)
  await recheckBlockRange(created)
  uiRef().notify('Time block added')
  uiRef().bump()
  return created
}

export async function updateBlock(id, patch) {
  if (patch.start_at && patch.end_at) {
    const s = parseLocalDateTime(patch.start_at)
    const e = parseLocalDateTime(patch.end_at)
    if (!s || !e || e <= s) throw new Error('End time must be after start time.')
  }
  const before = await blockRepo.getBlock(id)
  await blockRepo.updateBlock(id, patch)
  const updated = await blockRepo.getBlock(id)
  await recheckBlockRange(before)
  if (updated && updated.start_at !== before?.start_at) await recheckBlockRange(updated)
  uiRef().bump()
  return updated
}

export async function deleteBlock(id) {
  const before = await blockRepo.getBlock(id)
  await blockRepo.deleteBlock(id)
  await recheckBlockRange(before)
  uiRef().notify('Time block removed', 'info')
  uiRef().bump()
}

export async function moveBlock(id, newStartAt, newEndAt = null) {
  const block = await blockRepo.getBlock(id)
  if (!block) throw new Error('Block not found.')
  const duration = diffMinutes(block.start_at, block.end_at)
  const end = newEndAt || toLocalDateTimeInput(new Date(parseLocalDateTime(newStartAt).getTime() + duration * 60000))
  return updateBlock(id, { start_at: newStartAt, end_at: end })
}

export async function resizeBlock(id, { start_at, end_at } = {}) {
  const patch = {}
  if (start_at) patch.start_at = start_at
  if (end_at) patch.end_at = end_at
  return updateBlock(id, patch)
}

export function detectConflicts(candidate, items = []) {
  const cStart = parseLocalDateTime(candidate.start_at)
  const cEnd = parseLocalDateTime(candidate.end_at)
  if (!cStart || !cEnd) return []
  const conflicts = []
  for (const item of items) {
    if (item.id === candidate.id && item.type === candidate.type) continue
    const iStart = parseLocalDateTime(item.start_at)
    const iEnd = parseLocalDateTime(item.end_at)
    if (!iStart || !iEnd) continue
    if (cStart < iEnd && iStart < cEnd) {
      const overlap = Math.round((Math.min(cEnd, iEnd) - Math.max(cStart, iStart)) / 60000)
      conflicts.push({ item, overlapMinutes: overlap })
    }
  }
  return conflicts
}

export async function getBlocksForRange(rangeStart, rangeEnd) {
  const blocks = await blockRepo.listBlocksInRange(`${rangeStart}T00:00`, `${rangeEnd}T23:59`)
  // Expand recurrence.
  const expanded = []
  for (const b of blocks) {
    if (b.recurrence_rule === 'none') {
      expanded.push({ ...b, occurrence_date: b.start_at.slice(0, 10), occurrence_key: `block-${b.id}` })
      continue
    }
    // Simple expansion for daily/weekdays/weekly within range.
    let cursor = b.start_at.slice(0, 10)
    const endRange = rangeEnd
    let guard = 0
    while (cursor <= endRange && guard < 365) {
      const shifted = shiftBlock(b, cursor)
      if (shifted.start_at.slice(0, 10) >= rangeStart) {
        expanded.push(shifted)
      }
      cursor = nextOccurrence(cursor, b.recurrence_rule)
      guard += 1
    }
  }
  return expanded
}

function shiftBlock(block, date) {
  const baseStart = parseLocalDateTime(block.start_at)
  const baseEnd = parseLocalDateTime(block.end_at)
  const duration = baseEnd && baseStart ? baseEnd.getTime() - baseStart.getTime() : 0
  const startTime = block.start_at.slice(11, 16) || '09:00'
  const start = parseLocalDateTime(combineDateTime(date, startTime))
  const end = new Date(start.getTime() + duration)
  return {
    ...block,
    start_at: toLocalDateTimeInput(start),
    end_at: toLocalDateTimeInput(end),
    occurrence_date: date,
    occurrence_key: `block-${block.id}::${date}`,
    is_recurrence_instance: date !== block.start_at.slice(0, 10)
  }
}

function nextOccurrence(date, rule) {
  const d = new Date(date + 'T00:00')
  if (rule === 'daily') d.setDate(d.getDate() + 1)
  else if (rule === 'weekdays') {
    do { d.setDate(d.getDate() + 1) } while (d.getDay() === 0 || d.getDay() === 6)
  } else if (rule === 'weekly') d.setDate(d.getDate() + 7)
  else d.setDate(d.getDate() + 1)
  return d.toISOString().slice(0, 10)
}

export async function getDailyBlocks(date) {
  return getBlocksForRange(date, date)
}

export async function getWeeklyBlocks(startDate) {
  const end = addDays(startDate, 6)
  return getBlocksForRange(startDate, end)
}

export async function detectBlockConflicts(candidate, rangeStart, rangeEnd) {
  const blocks = await getBlocksForRange(rangeStart, rangeEnd)
  const events = await expandEvents(await eventRepo.listAllEvents(), rangeStart, rangeEnd)
  const items = [
    ...blocks.map(b => ({ ...b, type: 'block', start_at: b.start_at, end_at: b.end_at, title: b.title })),
    ...events.map(e => ({ ...e, type: 'event', start_at: e.start_at, end_at: e.end_at, title: e.title }))
  ].filter(i => !(i.type === candidate.type && i.id === candidate.id))
  return detectConflicts(candidate, items)
}
