import { insert, query, run } from 'src/database/connection'
import { nowISO, updateById } from './helpers'

const NOTIFICATION_COLUMNS = [
  'module', 'record_id', 'title', 'body', 'schedule_at', 'notification_id', 'enabled', 'repeat_rule'
]

export async function listNotifications() {
  return query('SELECT * FROM notification_records ORDER BY schedule_at ASC, id ASC')
}

export async function listUpcomingNotifications(fromISO, limit = 10) {
  return query(
    'SELECT * FROM notification_records WHERE schedule_at >= ? ORDER BY schedule_at ASC, id ASC LIMIT ?',
    [fromISO, limit]
  )
}

export async function getNotification(id) {
  const rows = await query('SELECT * FROM notification_records WHERE id = ?', [id])
  return rows[0] || null
}

export async function findNotificationsByRecord(module, recordId = null) {
  if (recordId === null || recordId === undefined) {
    return query('SELECT * FROM notification_records WHERE module = ? AND record_id IS NULL ORDER BY id ASC', [module])
  }
  return query('SELECT * FROM notification_records WHERE module = ? AND record_id = ? ORDER BY id ASC', [module, recordId])
}

export async function createNotificationRecord(data) {
  const now = nowISO()
  return insert(
    `INSERT INTO notification_records (
      module, record_id, title, body, schedule_at, notification_id, enabled, repeat_rule, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.module, data.record_id ?? null, data.title, data.body ?? '', data.schedule_at,
      data.notification_id ?? null, data.enabled === false ? 0 : 1, data.repeat_rule ?? 'none', now, now
    ]
  )
}

export async function updateNotificationRecord(id, data) {
  const copy = { ...data }
  if (copy.enabled !== undefined) copy.enabled = copy.enabled ? 1 : 0
  await updateById('notification_records', NOTIFICATION_COLUMNS, id, copy)
}

export async function deleteNotificationRecord(id) {
  await run('DELETE FROM notification_records WHERE id = ?', [id])
}

export async function deleteNotificationsByModule(module) {
  await run('DELETE FROM notification_records WHERE module = ?', [module])
}
