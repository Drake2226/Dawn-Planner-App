import { query, run } from 'src/database/connection'
import { nowISO } from './helpers'

const ASSUMPTION_COLUMNS = [
  'currency', 'include_confirmed', 'include_recurring', 'include_bills', 'include_subscriptions',
  'include_debt_minimums', 'include_budget_warnings', 'discretionary_monthly_minor',
  'income_override_minor', 'buffer_minor', 'updated_at'
]

export async function getForecastAssumptions() {
  const rows = await query('SELECT * FROM forecast_assumptions WHERE id = 1')
  return rows[0] || null
}

export async function saveForecastAssumptions(data) {
  const now = nowISO()
  const existing = await getForecastAssumptions()
  const merged = {
    currency: data.currency ?? existing?.currency ?? 'PHP',
    include_confirmed: data.include_confirmed ?? existing?.include_confirmed ?? 1,
    include_recurring: data.include_recurring ?? existing?.include_recurring ?? 1,
    include_bills: data.include_bills ?? existing?.include_bills ?? 1,
    include_subscriptions: data.include_subscriptions ?? existing?.include_subscriptions ?? 1,
    include_debt_minimums: data.include_debt_minimums ?? existing?.include_debt_minimums ?? 1,
    include_budget_warnings: data.include_budget_warnings ?? existing?.include_budget_warnings ?? 1,
    discretionary_monthly_minor: data.discretionary_monthly_minor ?? existing?.discretionary_monthly_minor ?? 0,
    income_override_minor: data.income_override_minor !== undefined ? data.income_override_minor : (existing?.income_override_minor ?? null),
    buffer_minor: data.buffer_minor ?? existing?.buffer_minor ?? 0,
    updated_at: now
  }
  const keys = ASSUMPTION_COLUMNS.filter(key => merged[key] !== undefined)
  const values = keys.map(key => (typeof merged[key] === 'boolean' ? (merged[key] ? 1 : 0) : merged[key]))
  if (existing) {
    await run(
      `UPDATE forecast_assumptions SET ${keys.map(key => `${key} = ?`).join(', ')} WHERE id = 1`,
      values
    )
  } else {
    await run(
      `INSERT INTO forecast_assumptions (id, ${keys.join(', ')}) VALUES (1, ${keys.map(() => '?').join(', ')})`,
      values
    )
  }
  return getForecastAssumptions()
}
