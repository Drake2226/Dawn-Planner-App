import { insert, query, run } from 'src/database/connection'
import { nowISO, updateById } from './helpers'

const PROMPT_COLUMNS = ['category', 'prompt_text', 'is_default', 'is_favorite', 'is_active']
const SESSION_COLUMNS = ['title', 'category', 'session_date', 'status', 'journal_entry_id']
const RESPONSE_COLUMNS = ['prompt_id', 'question_text', 'response_text', 'position']

// ---------- Prompts ----------

export async function listPrompts(options = {}) {
  const where = ['1 = 1']
  const values = []
  if (!options.includeInactive) where.push('is_active = 1')
  if (options.category) {
    where.push('category = ?')
    values.push(options.category)
  }
  if (options.favoritesOnly) where.push('is_favorite = 1')
  if (String(options.search || '').trim()) {
    where.push('(LOWER(prompt_text) LIKE ? OR LOWER(category) LIKE ?)')
    const like = `%${String(options.search).trim().toLowerCase()}%`
    values.push(like, like)
  }
  return query(
    `SELECT * FROM journal_prompts WHERE ${where.join(' AND ')} ORDER BY is_favorite DESC, category ASC, id ASC`,
    values
  )
}

export async function getPrompt(id) {
  const rows = await query('SELECT * FROM journal_prompts WHERE id = ?', [id])
  return rows[0] || null
}

export async function createPrompt(data) {
  const now = nowISO()
  return insert(
    `INSERT INTO journal_prompts (category, prompt_text, is_default, is_favorite, is_active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      data.category || 'Self-Reflection',
      data.prompt_text,
      data.is_default ? 1 : 0,
      data.is_favorite ? 1 : 0,
      data.is_active === false ? 0 : 1,
      now,
      now
    ]
  )
}

export async function updatePrompt(id, data) {
  const copy = { ...data }
  await updateById('journal_prompts', PROMPT_COLUMNS, id, copy)
}

export async function deletePrompt(id) {
  await run('DELETE FROM journal_prompts WHERE id = ?', [id])
}

export async function listPromptHistory(limit = 30) {
  return query(
    `SELECT r.id, r.session_id, r.prompt_id, r.question_text, r.response_text, r.updated_at,
            s.title AS session_title, s.category AS session_category, s.session_date, s.status AS session_status,
            s.journal_entry_id
     FROM guided_journal_responses r
     JOIN guided_journal_sessions s ON s.id = r.session_id
     WHERE TRIM(r.response_text) <> ''
     ORDER BY r.updated_at DESC, r.id DESC LIMIT ?`,
    [Math.max(1, Number(limit) || 30)]
  )
}

// ---------- Sessions ----------

export async function listSessions(options = {}) {
  const where = ['1 = 1']
  const values = []
  if (options.status) {
    where.push('s.status = ?')
    values.push(options.status)
  }
  const limit = Math.max(1, Number(options.limit) || 50)
  return query(
    `SELECT s.*, e.title AS entry_title, e.entry_date AS entry_date
     FROM guided_journal_sessions s
     LEFT JOIN journal_entries e ON e.id = s.journal_entry_id
     WHERE ${where.join(' AND ')}
     ORDER BY s.session_date DESC, s.id DESC LIMIT ?`,
    [...values, limit]
  )
}

export async function getSession(id) {
  const rows = await query('SELECT * FROM guided_journal_sessions WHERE id = ?', [id])
  return rows[0] || null
}

export async function getSessionWithDetails(id) {
  const session = await getSession(id)
  if (!session) return null
  const responses = await listResponses(id)
  return { ...session, responses }
}

export async function createSession(data) {
  const now = nowISO()
  return insert(
    `INSERT INTO guided_journal_sessions (title, category, session_date, status, journal_entry_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      data.title,
      data.category || 'Self-Reflection',
      data.session_date,
      data.status || 'draft',
      data.journal_entry_id ?? null,
      now,
      now
    ]
  )
}

export async function updateSession(id, data) {
  const copy = { ...data }
  await updateById('guided_journal_sessions', SESSION_COLUMNS, id, copy)
}

export async function deleteSession(id) {
  await run('DELETE FROM guided_journal_sessions WHERE id = ?', [id])
}

// ---------- Responses ----------

export async function listResponses(sessionId) {
  return query(
    'SELECT * FROM guided_journal_responses WHERE session_id = ? ORDER BY position ASC, id ASC',
    [sessionId]
  )
}

export async function createResponse(data) {
  const now = nowISO()
  return insert(
    `INSERT INTO guided_journal_responses
      (session_id, prompt_id, question_text, response_text, position, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      data.session_id,
      data.prompt_id ?? null,
      data.question_text,
      data.response_text ?? '',
      Number(data.position) || 0,
      now,
      now
    ]
  )
}

export async function updateResponse(id, data) {
  const copy = { ...data }
  await updateById('guided_journal_responses', RESPONSE_COLUMNS, id, copy)
}

export async function deleteResponsesForSession(sessionId) {
  await run('DELETE FROM guided_journal_responses WHERE session_id = ?', [sessionId])
}
