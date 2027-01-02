import { query } from 'src/database/connection'

// Additional searchable modules that were not part of SearchService before Batch 8.
// Each query is parameterized and guarded so a missing optional table cannot break search.

async function safeQuery(sql, values) {
  try {
    return await query(sql, values)
  } catch {
    return []
  }
}

export async function searchQuickCaptures(like, limit = 10) {
  return safeQuery(
    `SELECT id, capture_type, title, content, tags, category, status, captured_at
     FROM quick_captures
     WHERE LOWER(title) LIKE ? OR LOWER(content) LIKE ? OR LOWER(tags) LIKE ?
     ORDER BY captured_at DESC LIMIT ?`,
    [like, like, like, limit]
  )
}

export async function searchBudgets(like, limit = 10) {
  return safeQuery(
    `SELECT id, month, income, savings_allocation, status
     FROM budget_plans
     WHERE LOWER(month) LIKE ? OR LOWER(status) LIKE ?
     ORDER BY month DESC LIMIT ?`,
    [like, like, limit]
  )
}

export async function searchFinancialGoals(like, limit = 10) {
  return safeQuery(
    `SELECT id, title, category, target_amount, monthly_contribution, active
     FROM financial_goals
     WHERE LOWER(title) LIKE ? OR LOWER(category) LIKE ?
     ORDER BY id DESC LIMIT ?`,
    [like, like, limit]
  )
}

export async function searchSavedLocations(like, limit = 10) {
  return safeQuery(
    `SELECT id, name, kind, address
     FROM saved_locations
     WHERE LOWER(name) LIKE ? OR LOWER(address) LIKE ?
     ORDER BY id DESC LIMIT ?`,
    [like, like, limit]
  )
}

export async function searchGoalRoadmaps(like, limit = 10) {
  return safeQuery(
    `SELECT id, goal_id, title, summary
     FROM goal_roadmaps
     WHERE LOWER(title) LIKE ? OR LOWER(summary) LIKE ?
     ORDER BY id DESC LIMIT ?`,
    [like, like, limit]
  )
}

export async function searchReminders(like, limit = 10) {
  return safeQuery(
    `SELECT id, title, body, module, schedule_at
     FROM notification_records
     WHERE LOWER(title) LIKE ? OR LOWER(body) LIKE ?
     ORDER BY schedule_at DESC LIMIT ?`,
    [like, like, limit]
  )
}
