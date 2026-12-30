import { insert, query, run } from 'src/database/connection'
import { nowISO, updateById } from './helpers'

const PROFILE_COLUMNS = [
  'monthly_income', 'income_frequency', 'existing_savings', 'savings_target', 'savings_target_date',
  'monthly_savings_goal', 'fixed_monthly_expenses', 'variable_expenses', 'preferences'
]
const PLAN_COLUMNS = [
  'income', 'income_basis', 'essential_total', 'discretionary_total', 'savings_allocation',
  'total_allocated', 'deficit', 'deficit_amount', 'feasible', 'has_history', 'status', 'warnings',
  'accepted_at'
]
const BILL_COLUMNS = [
  'name', 'category', 'amount', 'provider', 'frequency', 'due_date', 'next_due_date',
  'last_paid_date', 'active', 'notes'
]
const GOAL_COLUMNS = [
  'title', 'category', 'goal_type', 'target_amount', 'monthly_contribution', 'target_date',
  'savings_goal_id', 'note', 'active'
]

// ---------- Financial profile ----------

export async function getBudgetProfile() {
  const rows = await query('SELECT * FROM budget_profiles WHERE id = 1')
  return rows[0] || null
}

export async function upsertBudgetProfile(data) {
  const now = nowISO()
  const existing = await getBudgetProfile()
  const values = [
    data.monthly_income ?? 0,
    data.income_frequency ?? 'monthly',
    data.existing_savings ?? 0,
    data.savings_target ?? 0,
    data.savings_target_date ?? null,
    data.monthly_savings_goal ?? 0,
    data.fixed_monthly_expenses ?? 0,
    data.variable_expenses ?? 0,
    data.preferences ?? '{}'
  ]
  if (existing) {
    await run(
      `UPDATE budget_profiles SET
        monthly_income = ?, income_frequency = ?, existing_savings = ?, savings_target = ?,
        savings_target_date = ?, monthly_savings_goal = ?, fixed_monthly_expenses = ?,
        variable_expenses = ?, preferences = ?, updated_at = ?
       WHERE id = 1`,
      [...values, now]
    )
  } else {
    await run(
      `INSERT INTO budget_profiles (
        id, monthly_income, income_frequency, existing_savings, savings_target, savings_target_date,
        monthly_savings_goal, fixed_monthly_expenses, variable_expenses, preferences, created_at, updated_at
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [...values, now, now]
    )
  }
  return getBudgetProfile()
}

// ---------- Budget plans ----------

export async function createBudgetPlan(plan) {
  const now = nowISO()
  return insert(
    `INSERT INTO budget_plans (
      month, income, income_basis, essential_total, discretionary_total, savings_allocation,
      total_allocated, deficit, deficit_amount, feasible, has_history, status, warnings,
      generated_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?)`,
    [
      plan.month, plan.income ?? 0, plan.income_basis ?? 'profile', plan.essential_total ?? 0,
      plan.discretionary_total ?? 0, plan.savings_allocation ?? 0, plan.total_allocated ?? 0,
      plan.deficit ? 1 : 0, plan.deficit_amount ?? 0, plan.feasible ? 1 : 0, plan.has_history ? 1 : 0,
      JSON.stringify(plan.warnings ?? []), now, now, now
    ]
  )
}

export async function insertPlanAllocations(planId, allocations = []) {
  for (const item of allocations) {
    await run(
      `INSERT INTO budget_plan_allocations (
        plan_id, category, amount, essential, basis, historical_avg, recurring_monthly, explanation
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        planId, item.category, Number(item.amount) || 0, item.essential ? 1 : 0, item.basis ?? 'none',
        Number(item.historicalAvg) || 0, Number(item.recurringMonthly) || 0, item.explanation ?? ''
      ]
    )
  }
}

export async function supersedePlansForMonth(month, keepId = null) {
  const now = nowISO()
  if (keepId) {
    await run(
      `UPDATE budget_plans SET status = 'superseded', updated_at = ?
       WHERE month = ? AND id != ? AND status != 'superseded'`,
      [now, month, keepId]
    )
  } else {
    await run(
      `UPDATE budget_plans SET status = 'superseded', updated_at = ?
       WHERE month = ? AND status != 'superseded'`,
      [now, month]
    )
  }
}

export async function getPlanAllocations(planId) {
  return query('SELECT * FROM budget_plan_allocations WHERE plan_id = ? ORDER BY id ASC', [planId])
}

export async function getBudgetPlan(id) {
  const rows = await query('SELECT * FROM budget_plans WHERE id = ?', [id])
  if (!rows[0]) return null
  const plan = rows[0]
  const allocations = await getPlanAllocations(id)
  return {
    ...plan,
    deficit: Boolean(plan.deficit),
    feasible: Boolean(plan.feasible),
    has_history: Boolean(plan.has_history),
    warnings: safeParse(plan.warnings, []),
    allocations: allocations.map(item => ({
      ...item,
      essential: Boolean(item.essential),
      historicalAvg: Number(item.historical_avg) || 0,
      recurringMonthly: Number(item.recurring_monthly) || 0
    }))
  }
}

export async function getLatestPlanForMonth(month) {
  const rows = await query(
    `SELECT id FROM budget_plans WHERE month = ? AND status != 'superseded' ORDER BY id DESC LIMIT 1`,
    [month]
  )
  if (!rows[0]) return null
  return getBudgetPlan(rows[0].id)
}

export async function getAcceptedPlanForMonth(month) {
  const rows = await query(
    `SELECT id FROM budget_plans WHERE month = ? AND status = 'accepted' ORDER BY id DESC LIMIT 1`,
    [month]
  )
  if (!rows[0]) return null
  return getBudgetPlan(rows[0].id)
}

export async function markBudgetPlanAccepted(id) {
  const now = nowISO()
  await updateById('budget_plans', PLAN_COLUMNS, id, { status: 'accepted', accepted_at: now })
}

export async function updateBudgetPlan(id, data) {
  await updateById('budget_plans', PLAN_COLUMNS, id, data)
}

// ---------- Financial goals ----------

export async function listFinancialGoals() {
  return query('SELECT * FROM financial_goals ORDER BY active DESC, id DESC')
}

export async function getFinancialGoal(id) {
  const rows = await query('SELECT * FROM financial_goals WHERE id = ?', [id])
  return rows[0] || null
}

export async function createFinancialGoal(data) {
  const now = nowISO()
  return insert(
    `INSERT INTO financial_goals (
      title, category, goal_type, target_amount, monthly_contribution, target_date,
      savings_goal_id, note, active, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.title, data.category ?? 'Other', data.goal_type ?? 'savings', data.target_amount ?? 0,
      data.monthly_contribution ?? 0, data.target_date ?? null, data.savings_goal_id ?? null,
      data.note ?? '', data.active === false ? 0 : 1, now, now
    ]
  )
}

export async function updateFinancialGoal(id, data) {
  const copy = { ...data }
  if (copy.active !== undefined) copy.active = copy.active ? 1 : 0
  await updateById('financial_goals', GOAL_COLUMNS, id, copy)
}

export async function deleteFinancialGoal(id) {
  await run('DELETE FROM financial_goals WHERE id = ?', [id])
}

// ---------- Recurring bills ----------

export async function listRecurringBills() {
  return query('SELECT * FROM recurring_bills ORDER BY active DESC, next_due_date ASC, id ASC')
}

export async function getRecurringBill(id) {
  const rows = await query('SELECT * FROM recurring_bills WHERE id = ?', [id])
  return rows[0] || null
}

export async function createRecurringBill(data) {
  const now = nowISO()
  return insert(
    `INSERT INTO recurring_bills (
      name, category, amount, provider, frequency, due_date, next_due_date, last_paid_date,
      active, notes, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.name, data.category ?? 'Bills', data.amount ?? 0, data.provider ?? '', data.frequency ?? 'monthly',
      data.due_date ?? data.next_due_date, data.next_due_date, data.last_paid_date ?? null,
      data.active === false ? 0 : 1, data.notes ?? '', now, now
    ]
  )
}

export async function updateRecurringBill(id, data) {
  const copy = { ...data }
  if (copy.active !== undefined) copy.active = copy.active ? 1 : 0
  await updateById('recurring_bills', BILL_COLUMNS, id, copy)
}

export async function deleteRecurringBill(id) {
  await run('DELETE FROM recurring_bills WHERE id = ?', [id])
}

// ---------- Benchmarks ----------

export async function listBenchmarks({ category = '' } = {}) {
  if (category) {
    return query(
      `SELECT * FROM category_benchmarks WHERE category = ? ORDER BY observed_at DESC, imported_at DESC, id DESC`,
      [category]
    )
  }
  return query(
    `SELECT * FROM category_benchmarks ORDER BY category COLLATE NOCASE, observed_at DESC, imported_at DESC, id DESC`
  )
}

export async function upsertBenchmark(data) {
  const now = nowISO()
  await run(
    `INSERT INTO category_benchmarks (
      category, item, region, period, value, unit, source_key, source_name, source_url,
      observed_at, imported_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(category, item, region, period, source_key) DO UPDATE SET
      value = excluded.value, unit = excluded.unit, source_name = excluded.source_name,
      source_url = excluded.source_url, observed_at = excluded.observed_at,
      imported_at = excluded.imported_at`,
    [
      data.category, data.item ?? '', data.region ?? '', data.period, Number(data.value) || 0,
      data.unit ?? '', data.source_key, data.source_name, data.source_url ?? '', data.observed_at ?? null, now
    ]
  )
}

export async function deleteBenchmark(id) {
  await run('DELETE FROM category_benchmarks WHERE id = ?', [id])
}

// ---------- Integrations & sync logs ----------

export async function listIntegrationSources() {
  return query('SELECT * FROM integration_sources ORDER BY id ASC')
}

export async function getIntegrationSource(key) {
  const rows = await query('SELECT * FROM integration_sources WHERE key = ?', [key])
  return rows[0] || null
}

export async function updateIntegrationSource(key, data) {
  const allowed = ['status', 'last_synced_at', 'last_error', 'config']
  const keys = allowed.filter(column => data[column] !== undefined)
  if (!keys.length) return
  const values = keys.map(column => data[column])
  await run(
    `UPDATE integration_sources SET ${keys.map(column => `${column} = ?`).join(', ')}, updated_at = ? WHERE key = ?`,
    [...values, nowISO(), key]
  )
}

export async function createSyncLog(data) {
  const now = nowISO()
  return insert(
    `INSERT INTO sync_logs (source_key, status, records, message, started_at, finished_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [data.source_key, data.status, data.records ?? 0, data.message ?? '', data.started_at ?? now, data.finished_at ?? now, now]
  )
}

export async function listSyncLogs({ sourceKey = '', limit = 50 } = {}) {
  const safeLimit = Math.max(1, Number(limit) || 50)
  if (sourceKey) {
    return query('SELECT * FROM sync_logs WHERE source_key = ? ORDER BY created_at DESC, id DESC LIMIT ?', [sourceKey, safeLimit])
  }
  return query('SELECT * FROM sync_logs ORDER BY created_at DESC, id DESC LIMIT ?', [safeLimit])
}

function safeParse(text, fallback) {
  try {
    const value = JSON.parse(text)
    return value ?? fallback
  } catch {
    return fallback
  }
}
