import { query } from 'src/database/connection'

// Read-only cross-module queries for mood correlations. Missing modules are
// handled by the caller: empty results mean "not enough data", never zero.

export async function dailyHabitCompletions(startDate, endDate) {
  return query(
    `SELECT log_date, COUNT(*) AS total FROM habit_logs
     WHERE completed = 1 AND log_date >= ? AND log_date <= ? GROUP BY log_date`,
    [startDate, endDate]
  )
}

export async function dailySleep(startDate, endDate) {
  return query(
    `SELECT log_date, SUM(duration_minutes) AS duration_minutes, AVG(quality) AS quality FROM sleep_logs
     WHERE log_date >= ? AND log_date <= ?
     GROUP BY log_date HAVING SUM(duration_minutes) > 0`,
    [startDate, endDate]
  )
}

export async function dailySteps(startDate, endDate) {
  return query(
    'SELECT log_date, steps FROM step_logs WHERE log_date >= ? AND log_date <= ?',
    [startDate, endDate]
  )
}

export async function dailyWellness(startDate, endDate) {
  return query(
    `SELECT log_date, meditation_minutes, breathing_sessions FROM wellness_logs
     WHERE log_date >= ? AND log_date <= ?`,
    [startDate, endDate]
  )
}

export async function dailyJournalCounts(startDate, endDate) {
  return query(
    `SELECT entry_date AS log_date, COUNT(*) AS total FROM journal_entries
     WHERE entry_date >= ? AND entry_date <= ? GROUP BY entry_date`,
    [startDate, endDate]
  )
}

export async function completedTasksBetween(isoStart, isoEnd) {
  return query(
    `SELECT id, due_date, completed_at FROM tasks
     WHERE status = 'completed' AND completed_at IS NOT NULL
       AND completed_at >= ? AND completed_at <= ?`,
    [isoStart, isoEnd]
  )
}

export async function dailyFinanceActivity(startDate, endDate) {
  return query(
    `SELECT transaction_date AS log_date, COUNT(*) AS total,
            COALESCE(SUM(CASE WHEN type = 'expense' THEN amount_minor ELSE 0 END), 0) AS spent_minor
     FROM transactions
     WHERE transaction_date >= ? AND transaction_date <= ? AND voided_at IS NULL
     GROUP BY transaction_date`,
    [startDate, endDate]
  )
}

export async function dailyEvents(startDate, endDate) {
  return query(
    `SELECT substr(start_at, 1, 10) AS log_date, COUNT(*) AS total FROM events
     WHERE substr(start_at, 1, 10) >= ? AND substr(start_at, 1, 10) <= ?
     GROUP BY substr(start_at, 1, 10)`,
    [startDate, endDate]
  )
}

export async function dailyWater(startDate, endDate) {
  return query(
    `SELECT log_date, COALESCE(SUM(amount_ml), 0) AS total_ml FROM water_logs
     WHERE log_date >= ? AND log_date <= ? GROUP BY log_date`,
    [startDate, endDate]
  )
}
