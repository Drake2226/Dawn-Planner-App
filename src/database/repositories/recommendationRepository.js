import { insert, query, run } from 'src/database/connection'
import { nowISO } from './helpers'
import { placeholders } from './helpers'

const RECOMMENDATION_COLUMNS = [
  'category', 'title', 'explanation', 'supporting_data', 'current_budget', 'suggested_budget',
  'potential_savings', 'confidence', 'priority', 'status', 'source', 'resolved_at'
]

function hydrate(row) {
  if (!row) return null
  let supportingData = {}
  try {
    supportingData = JSON.parse(row.supporting_data || '{}') ?? {}
  } catch {
    supportingData = {}
  }
  return {
    ...row,
    supportingData,
    confidence: Number(row.confidence) || 0,
    currentBudget: row.current_budget === null || row.current_budget === undefined ? null : Number(row.current_budget),
    suggestedBudget: row.suggested_budget === null || row.suggested_budget === undefined ? null : Number(row.suggested_budget),
    potentialSavings: row.potential_savings === null || row.potential_savings === undefined ? null : Number(row.potential_savings)
  }
}

export async function listRecommendations({ category = '', priority = '', status = 'active', month = '', limit = 100 } = {}) {
  const where = ['1 = 1']
  const values = []
  if (category) {
    where.push('category = ?')
    values.push(category)
  }
  if (priority) {
    where.push('priority = ?')
    values.push(priority)
  }
  if (status && status !== 'all') {
    where.push('status = ?')
    values.push(status)
  }
  if (month) {
    where.push('month = ?')
    values.push(month)
  }
  const safeLimit = Math.max(1, Number(limit) || 100)
  const rows = await query(
    `SELECT * FROM budget_recommendations WHERE ${where.join(' AND ')}
     ORDER BY CASE priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END,
       COALESCE(potential_savings, 0) DESC, confidence DESC, id DESC
     LIMIT ?`,
    [...values, safeLimit]
  )
  return rows.map(hydrate)
}

export async function getRecommendation(id) {
  const rows = await query('SELECT * FROM budget_recommendations WHERE id = ?', [id])
  return hydrate(rows[0] || null)
}

export async function findRecommendationsByKeys(keys = []) {
  if (!keys.length) return []
  const rows = await query(
    `SELECT * FROM budget_recommendations WHERE dedupe_key IN (${placeholders(keys.length)})`,
    keys
  )
  return rows.map(hydrate)
}

export async function createRecommendation(data) {
  const now = nowISO()
  return insert(
    `INSERT INTO budget_recommendations (
      dedupe_key, month, category, type, title, explanation, supporting_data, current_budget,
      suggested_budget, potential_savings, confidence, priority, status, source, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`,
    [
      data.dedupeKey, data.month, data.category ?? 'Other', data.type ?? 'advice', data.title, data.explanation,
      JSON.stringify(data.supportingData ?? {}),
      data.currentBudget ?? null, data.suggestedBudget ?? null, data.potentialSavings ?? null,
      data.confidence ?? 0.5, data.priority ?? 'medium', data.source ?? 'personal_history', now, now
    ]
  )
}

export async function updateRecommendation(id, data) {
  const keys = ['month', 'title', 'explanation', 'supporting_data', 'current_budget', 'suggested_budget', 'potential_savings', 'confidence', 'priority']
    .filter(column => data[column] !== undefined)
  if (!keys.length) return
  const values = keys.map(column => column === 'supporting_data' ? JSON.stringify(data[column] ?? {}) : data[column])
  await run(
    `UPDATE budget_recommendations SET ${keys.map(column => `${column} = ?`).join(', ')}, updated_at = ? WHERE id = ?`,
    [...values, nowISO(), id]
  )
}

export async function setRecommendationStatus(id, status) {
  const now = nowISO()
  const resolvedAt = status === 'active' ? null : now
  await run(
    `UPDATE budget_recommendations SET status = ?, resolved_at = ?, updated_at = ? WHERE id = ?`,
    [status, resolvedAt, now, id]
  )
}

export async function addRecommendationHistory(recommendationId, action, note = '') {
  await run(
    `INSERT INTO recommendation_history (recommendation_id, action, note, created_at) VALUES (?, ?, ?, ?)`,
    [recommendationId, action, note, nowISO()]
  )
}

export async function listRecommendationHistory({ recommendationId = null, limit = 50 } = {}) {
  const safeLimit = Math.max(1, Number(limit) || 50)
  if (recommendationId) {
    return query(
      `SELECT * FROM recommendation_history WHERE recommendation_id = ? ORDER BY created_at DESC, id DESC LIMIT ?`,
      [recommendationId, safeLimit]
    )
  }
  return query(
    `SELECT h.*, r.title AS recommendation_title, r.category AS recommendation_category
     FROM recommendation_history h
     LEFT JOIN budget_recommendations r ON r.id = h.recommendation_id
     ORDER BY h.created_at DESC, h.id DESC LIMIT ?`,
    [safeLimit]
  )
}

export async function countRecommendationsByStatus() {
  const rows = await query('SELECT status, COUNT(*) AS total FROM budget_recommendations GROUP BY status')
  const counts = { active: 0, accepted: 0, dismissed: 0, completed: 0 }
  for (const row of rows) counts[row.status] = Number(row.total) || 0
  return counts
}

export { RECOMMENDATION_COLUMNS }
