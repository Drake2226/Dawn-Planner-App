import { query } from 'src/database/connection'

async function safeQuery(sql, values = []) {
  try {
    return await query(sql, values)
  } catch {
    return []
  }
}

export async function listBudgetsForExport() {
  return safeQuery('SELECT * FROM budgets ORDER BY month DESC, category COLLATE NOCASE ASC')
}

export async function listWellnessExport() {
  const [wellnessLogs, waterLogs, stepLogs, sleepLogs, workouts] = await Promise.all([
    safeQuery('SELECT * FROM wellness_logs ORDER BY log_date ASC'),
    safeQuery('SELECT * FROM water_logs ORDER BY log_date ASC, id ASC'),
    safeQuery('SELECT * FROM step_logs ORDER BY log_date ASC'),
    safeQuery('SELECT * FROM sleep_logs ORDER BY log_date ASC'),
    safeQuery('SELECT * FROM workout_sessions ORDER BY workout_date ASC, id ASC')
  ])
  return { wellnessLogs, waterLogs, stepLogs, sleepLogs, workouts }
}
