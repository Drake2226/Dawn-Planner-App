// Pure helpers that keep task writes idempotent and stop accidental duplicates.

const KEY_MAX_LENGTH = 120
export const DEFAULT_DUPLICATE_WINDOW_MS = 5000
export const DUPLICATE_GUARD_MS = 2000

export function normalizeIdempotencyKey(key) {
  const value = String(key ?? '').trim()
  if (!value) return null
  return value.slice(0, KEY_MAX_LENGTH)
}

export function newTaskKey() {
  let random = ''
  if (typeof globalThis !== 'undefined' && globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
    random = globalThis.crypto.randomUUID()
  } else {
    random = `${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`
  }
  return normalizeIdempotencyKey(`task:${Date.now().toString(36)}:${random}`)
}

// A recurring task's next copy gets a stable key, so completing the same task
// twice can never create two copies for the same date.
export function buildRecurringKey(taskId, dueDate) {
  if (taskId === null || taskId === undefined || !dueDate) return null
  return normalizeIdempotencyKey(`recurring:${taskId}:${dueDate}`)
}

export function normalizeTitle(title) {
  return String(title ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
}

export function taskFingerprint(task = {}) {
  return [
    normalizeTitle(task.title),
    String(task.description ?? '').trim().toLowerCase(),
    String(task.due_date ?? ''),
    String(task.start_time ?? ''),
    String(task.category ?? '').trim().toLowerCase()
  ].join('\u0001')
}

// Returns the copy made by a recent duplicate tap, so a double tap cannot make two copies.
export function recentDuplicateCopy(entry, now = Date.now(), windowMs = DUPLICATE_GUARD_MS) {
  if (!entry || entry.copyId === null || entry.copyId === undefined) return null
  const age = now - Number(entry.at)
  if (!Number.isFinite(age) || age < 0 || age > windowMs) return null
  return entry.copyId
}

export function findRecentDuplicate(
  tasks,
  candidate,
  { windowMs = DEFAULT_DUPLICATE_WINDOW_MS, now = Date.now(), excludeId = null } = {}
) {
  if (!normalizeTitle(candidate?.title)) return null
  if (!Array.isArray(tasks) || !tasks.length) return null
  const target = taskFingerprint(candidate)
  for (const task of tasks) {
    if (excludeId !== null && excludeId !== undefined && Number(task.id) === Number(excludeId)) continue
    if (!['pending', 'in_progress'].includes(task.status || 'pending')) continue
    if (taskFingerprint(task) !== target) continue
    const createdAt = Date.parse(task.created_at || '')
    if (!Number.isFinite(createdAt)) continue
    const age = now - createdAt
    if (age >= 0 && age <= windowMs) return task
  }
  return null
}
