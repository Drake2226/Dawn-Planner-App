import { insert, query, run, transaction } from 'src/database/connection'
import { nowISO, updateById } from './helpers'

const REVIEW_COLUMNS = [
  'review_type', 'title', 'period_start', 'period_end', 'review_date', 'status', 'completed_at'
]
const SCHEDULE_COLUMNS = ['review_type', 'interval_days', 'reminder_time', 'is_enabled']

export async function listReviews({ status = '' } = {}) {
  if (status) {
    return query(
      'SELECT * FROM goal_reviews WHERE status = ? ORDER BY review_date DESC, id DESC',
      [status]
    )
  }
  return query('SELECT * FROM goal_reviews ORDER BY review_date DESC, id DESC')
}

export async function getReview(id) {
  const rows = await query('SELECT * FROM goal_reviews WHERE id = ?', [id])
  return rows[0] || null
}

export async function createReview(data) {
  const now = nowISO()
  return transaction(async () => {
    const reviewId = await insert(
      `INSERT INTO goal_reviews (review_type, title, period_start, period_end, review_date, status, completed_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'draft', NULL, ?, ?)`,
      [
        data.review_type,
        String(data.title || '').trim(),
        data.period_start,
        data.period_end,
        data.review_date,
        now,
        now
      ]
    )
    let position = 0
    for (const question of data.questions || []) {
      await insert(
        `INSERT INTO goal_review_responses (review_id, question_key, question_text, response_text, position, created_at, updated_at)
         VALUES (?, ?, ?, '', ?, ?, ?)`,
        [reviewId, question.key, question.text, position, now, now]
      )
      position += 1
    }
    return reviewId
  })
}

export async function updateReview(id, data) {
  await updateById('goal_reviews', REVIEW_COLUMNS, id, data)
}

export async function deleteReview(id) {
  await run('DELETE FROM goal_reviews WHERE id = ?', [id])
}

export async function listResponses(reviewId) {
  return query(
    'SELECT * FROM goal_review_responses WHERE review_id = ? ORDER BY position ASC, id ASC',
    [reviewId]
  )
}

export async function saveResponses(reviewId, answers = []) {
  const now = nowISO()
  return transaction(async () => {
    let position = 0
    for (const item of answers) {
      if (!item?.key) continue
      const existing = await query(
        'SELECT id FROM goal_review_responses WHERE review_id = ? AND question_key = ?',
        [reviewId, item.key]
      )
      if (existing.length) {
        await run(
          'UPDATE goal_review_responses SET response_text = ?, updated_at = ? WHERE id = ?',
          [String(item.response || ''), now, existing[0].id]
        )
      } else {
        await insert(
          `INSERT INTO goal_review_responses (review_id, question_key, question_text, response_text, position, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [reviewId, item.key, item.question || item.key, String(item.response || ''), position, now, now]
        )
      }
      position += 1
    }
  })
}

export async function listSnapshots(reviewId) {
  return query('SELECT * FROM goal_review_snapshots WHERE review_id = ? ORDER BY id ASC', [reviewId])
}

export async function createSnapshot(reviewId, snapshotType, data) {
  const rows = await query(
    'SELECT id FROM goal_review_snapshots WHERE review_id = ? AND snapshot_type = ?',
    [reviewId, snapshotType]
  )
  if (rows.length) {
    throw new Error('This review already has a saved historical snapshot.')
  }
  return insert(
    'INSERT INTO goal_review_snapshots (review_id, snapshot_type, data, created_at) VALUES (?, ?, ?, ?)',
    [reviewId, snapshotType, JSON.stringify(data ?? {}), nowISO()]
  )
}

export async function getSchedule(id = 1) {
  const rows = await query('SELECT * FROM goal_review_schedules WHERE id = ?', [id])
  return rows[0] || null
}

export async function ensureSchedule() {
  let schedule = await getSchedule(1)
  if (schedule) return schedule
  const now = nowISO()
  await run(
    `INSERT OR IGNORE INTO goal_review_schedules (id, review_type, interval_days, reminder_time, is_enabled, created_at, updated_at)
     VALUES (1, 'monthly', 30, '09:00', 0, ?, ?)`,
    [now, now]
  )
  schedule = await getSchedule(1)
  return schedule
}

export async function updateSchedule(id, data) {
  await updateById('goal_review_schedules', SCHEDULE_COLUMNS, id, data)
}
