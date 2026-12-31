import { insert, query, run } from 'src/database/connection'
import { nowISO, updateById } from './helpers'
import { fromMajor, normalizeCurrency, toMajor } from 'src/utils/money'

const TX_COLUMNS = [
  'type', 'amount', 'amount_minor', 'currency', 'account_id', 'category', 'note', 'transaction_date',
  'is_recurring', 'recurrence', 'next_date', 'parent_id', 'source_type', 'source_id', 'voided_at'
]
const BUDGET_COLUMNS = ['category', 'month', 'amount', 'base_amount_minor', 'currency']
const SAVINGS_COLUMNS = ['title', 'target_amount', 'current_amount', 'target_date', 'color', 'icon', 'note']

function buildTxFilter({ start = '', end = '', type = '', category = '', search = '' } = {}) {
  const where = ["COALESCE(voided_at, '') = ''"]
  const values = []
  if (start) {
    where.push('transaction_date >= ?')
    values.push(start)
  }
  if (end) {
    where.push('transaction_date <= ?')
    values.push(end)
  }
  if (type) {
    where.push('type = ?')
    values.push(type)
  }
  if (category) {
    where.push('category = ?')
    values.push(category)
  }
  if (String(search || '').trim()) {
    const like = `%${String(search).trim().toLowerCase()}%`
    where.push('(LOWER(note) LIKE ? OR LOWER(category) LIKE ?)')
    values.push(like, like)
  }
  return { clause: where.join(' AND '), values }
}

export async function listTransactions(options = {}) {
  const limit = Math.max(1, Number(options.limit) || 20)
  const offset = Math.max(0, Number(options.offset) || 0)
  const { clause, values } = buildTxFilter(options)
  return query(
    `SELECT * FROM transactions WHERE ${clause}
     ORDER BY transaction_date DESC, id DESC LIMIT ? OFFSET ?`,
    [...values, limit, offset]
  )
}

export async function countTransactions(options = {}) {
  const { clause, values } = buildTxFilter(options)
  const rows = await query(`SELECT COUNT(*) AS total FROM transactions WHERE ${clause}`, values)
  return Number(rows[0]?.total ?? 0)
}

export async function getTransactionsInRange(start, end, type = '') {
  const { clause, values } = buildTxFilter({ start, end, type })
  return query(`SELECT * FROM transactions WHERE ${clause} ORDER BY transaction_date ASC, id ASC`, values)
}

export async function getTransaction(id) {
  const rows = await query('SELECT * FROM transactions WHERE id = ?', [id])
  return rows[0] || null
}

export async function createTransaction(data) {
  const now = nowISO()
  const currency = data.currency ? normalizeCurrency(data.currency) : ''
  const minor = data.amount_minor !== undefined && data.amount_minor !== null
    ? Number(data.amount_minor)
    : fromMajor(data.amount ?? 0, currency || 'PHP')
  return insert(
    `INSERT INTO transactions (
      type, amount, amount_minor, currency, account_id, transfer_id, transfer_direction,
      source_type, source_id, category, note, transaction_date, is_recurring, recurrence, next_date,
      parent_id, idempotency_key, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.type, currency ? toMajor(minor, currency) : Number(data.amount) || 0, minor, currency,
      data.account_id ?? null, data.transfer_id ?? null, data.transfer_direction ?? null,
      data.source_type ?? 'manual', data.source_id ?? null, data.category, data.note ?? '',
      data.transaction_date, data.is_recurring ? 1 : 0, data.recurrence ?? 'none', data.next_date ?? null,
      data.parent_id ?? null, data.idempotency_key ?? null, now, now
    ]
  )
}

export async function updateTransaction(id, data) {
  const copy = { ...data }
  if (copy.is_recurring !== undefined) copy.is_recurring = copy.is_recurring ? 1 : 0
  await updateById('transactions', TX_COLUMNS, id, copy)
}

export async function deleteTransaction(id) {
  await run('DELETE FROM transactions WHERE id = ?', [id])
}

export async function getDueRecurringTransactions(today) {
  return query(
    `SELECT * FROM transactions
     WHERE is_recurring = 1 AND next_date IS NOT NULL AND next_date <= ?
       AND COALESCE(voided_at, '') = ''
     ORDER BY next_date ASC, id ASC`,
    [today]
  )
}

export async function updateRecurringNextDate(id, nextDate) {
  await updateById('transactions', ['next_date'], id, { next_date: nextDate })
}

export async function getBudgetsForMonth(month) {
  return query(
    `SELECT * FROM budgets WHERE month = ?
     ORDER BY CASE WHEN category = 'Overall' THEN 0 ELSE 1 END, category COLLATE NOCASE`,
    [month]
  )
}

export async function getBudget(category, month) {
  const rows = await query('SELECT * FROM budgets WHERE category = ? AND month = ?', [category, month])
  return rows[0] || null
}

export async function upsertBudget(category, month, amount, options = {}) {
  const now = nowISO()
  const currency = normalizeCurrency(options.currency || 'PHP')
  const minor = options.amount_minor !== undefined && options.amount_minor !== null
    ? Number(options.amount_minor)
    : fromMajor(amount, currency)
  await run(
    `INSERT INTO budgets (category, month, amount, base_amount_minor, currency, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(category, month) DO UPDATE SET
       amount = excluded.amount, base_amount_minor = excluded.base_amount_minor,
       currency = excluded.currency, updated_at = excluded.updated_at`,
    [category, month, toMajor(minor, currency), minor, currency, now, now]
  )
  return getBudget(category, month)
}

export async function updateBudget(id, data) {
  await updateById('budgets', BUDGET_COLUMNS, id, data)
}

export async function deleteBudget(id) {
  await run('DELETE FROM budgets WHERE id = ?', [id])
}

export async function countBudgets() {
  const rows = await query('SELECT COUNT(*) AS total FROM budgets')
  return Number(rows[0]?.total ?? 0)
}

export async function listSavingsGoals() {
  return query('SELECT * FROM savings_goals ORDER BY id DESC')
}

export async function getSavingsGoal(id) {
  const rows = await query('SELECT * FROM savings_goals WHERE id = ?', [id])
  return rows[0] || null
}

export async function createSavingsGoal(data) {
  const now = nowISO()
  return insert(
    `INSERT INTO savings_goals (title, target_amount, current_amount, target_date, color, icon, note, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.title, Number(data.target_amount) || 0, Number(data.current_amount) || 0, data.target_date ?? null,
      data.color ?? '#C9E1FA', data.icon ?? 'piggy-bank', data.note ?? '', now, now
    ]
  )
}

export async function updateSavingsGoal(id, data) {
  await updateById('savings_goals', SAVINGS_COLUMNS, id, data)
}

export async function deleteSavingsGoal(id) {
  await run('DELETE FROM savings_goals WHERE id = ?', [id])
}

export async function searchTransactions(term, limit = 30) {
  const { clause, values } = buildTxFilter({ search: term })
  return query(`SELECT * FROM transactions WHERE ${clause} ORDER BY transaction_date DESC LIMIT ?`, [...values, limit])
}

export async function countAllTransactions() {
  const rows = await query('SELECT COUNT(*) AS total FROM transactions')
  return Number(rows[0]?.total ?? 0)
}
