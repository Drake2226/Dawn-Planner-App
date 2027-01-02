import { insert, query, run } from 'src/database/connection'
import { likeTerm, nowISO } from './helpers'

function parseCapture(row) {
  if (!row) return null
  let payload = {}
  try {
    payload = JSON.parse(row.payload || '{}')
  } catch {
    payload = {}
  }
  return {
    ...row,
    payload,
    tags: row.tags ? String(row.tags).split(',').map(tag => tag.trim()).filter(Boolean) : []
  }
}

export async function listQuickCaptures({ status = null, type = null, search = '', limit = 200 } = {}) {
  const clauses = []
  const values = []
  if (status) {
    clauses.push('status = ?')
    values.push(status)
  }
  if (type && type !== 'all') {
    clauses.push('capture_type = ?')
    values.push(type)
  }
  const term = String(search || '').trim().toLowerCase()
  if (term) {
    clauses.push('(LOWER(title) LIKE ? OR LOWER(content) LIKE ? OR LOWER(tags) LIKE ? OR LOWER(category) LIKE ?)')
    const like = likeTerm(term)
    values.push(like, like, like, like)
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''
  const rows = await query(
    `SELECT * FROM quick_captures ${where} ORDER BY captured_at DESC, id DESC LIMIT ?`,
    [...values, Number(limit)]
  )
  return rows.map(parseCapture)
}

export async function getQuickCapture(id) {
  const rows = await query('SELECT * FROM quick_captures WHERE id = ?', [Number(id)])
  return parseCapture(rows[0])
}

export async function findQuickCaptureByIdempotencyKey(key) {
  if (!key) return null
  const rows = await query('SELECT * FROM quick_captures WHERE idempotency_key = ? LIMIT 1', [String(key)])
  return parseCapture(rows[0])
}

export async function createQuickCapture(data) {
  const now = nowISO()
  const id = await insert(
    `INSERT INTO quick_captures (
      capture_type, title, content, tags, category, related_goal_id, status,
      linked_module, linked_record_id, payload, captured_at, processed_at,
      idempotency_key, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.capture_type,
      data.title || '',
      data.content || '',
      Array.isArray(data.tags) ? data.tags.join(', ') : (data.tags || ''),
      data.category || '',
      data.related_goal_id ?? null,
      data.status || 'inbox',
      data.linked_module || '',
      data.linked_record_id ?? null,
      JSON.stringify(data.payload || {}),
      data.captured_at || now,
      data.processed_at ?? null,
      data.idempotency_key || null,
      now,
      now
    ]
  )
  return getQuickCapture(id)
}

export async function updateQuickCapture(id, data) {
  const existing = await getQuickCapture(id)
  if (!existing) throw new Error('Capture not found.')
  const fields = {
    capture_type: data.capture_type ?? existing.capture_type,
    title: data.title ?? existing.title,
    content: data.content ?? existing.content,
    tags: data.tags !== undefined
      ? (Array.isArray(data.tags) ? data.tags.join(', ') : data.tags)
      : existing.tags.join(', '),
    category: data.category ?? existing.category,
    related_goal_id: data.related_goal_id !== undefined ? data.related_goal_id : existing.related_goal_id,
    status: data.status ?? existing.status,
    linked_module: data.linked_module !== undefined ? data.linked_module : existing.linked_module,
    linked_record_id: data.linked_record_id !== undefined ? data.linked_record_id : existing.linked_record_id,
    payload: data.payload !== undefined ? JSON.stringify(data.payload) : JSON.stringify(existing.payload),
    processed_at: data.processed_at !== undefined ? data.processed_at : existing.processed_at
  }
  await run(
    `UPDATE quick_captures SET
      capture_type = ?, title = ?, content = ?, tags = ?, category = ?, related_goal_id = ?, status = ?,
      linked_module = ?, linked_record_id = ?, payload = ?, processed_at = ?, updated_at = ?
     WHERE id = ?`,
    [
      fields.capture_type, fields.title, fields.content, fields.tags, fields.category, fields.related_goal_id, fields.status,
      fields.linked_module, fields.linked_record_id, fields.payload, fields.processed_at, nowISO(), Number(id)
    ]
  )
  return getQuickCapture(id)
}

export async function deleteQuickCapture(id) {
  await run('DELETE FROM quick_captures WHERE id = ?', [Number(id)])
}
