import { insert, query, run } from 'src/database/connection'
import { nowISO, updateById } from './helpers'

const DEBT_COLUMNS = [
  'name', 'lender', 'category', 'original_amount_minor', 'opening_balance_minor', 'currency',
  'interest_rate_bps', 'interest_method', 'minimum_payment_minor', 'payment_frequency',
  'interval_count', 'interval_unit', 'start_date', 'due_date', 'expected_payoff_date',
  'linked_account_id', 'status', 'notes'
]
const PAYMENT_COLUMNS = ['transaction_id', 'voided_at']

const BALANCE_SQL = `d.opening_balance_minor
  + COALESCE((SELECT SUM(a.amount_minor) FROM debt_adjustments a WHERE a.debt_id = d.id), 0)
  - COALESCE((SELECT SUM(p.principal_minor) FROM debt_payments p WHERE p.debt_id = d.id AND p.voided_at IS NULL), 0)`

export async function listDebts({ includeArchived = false } = {}) {
  const where = includeArchived ? '1 = 1' : "d.status <> 'archived'"
  return query(
    `SELECT d.*, (${BALANCE_SQL}) AS current_balance_minor,
      COALESCE((SELECT SUM(p.total_minor) FROM debt_payments p WHERE p.debt_id = d.id AND p.voided_at IS NULL), 0) AS total_paid_minor
     FROM debts d WHERE ${where}
     ORDER BY CASE d.status WHEN 'active' THEN 0 WHEN 'paid' THEN 1 ELSE 2 END, d.due_date IS NULL, d.due_date ASC, d.id DESC`
  )
}

export async function getDebt(id) {
  const rows = await query(
    `SELECT d.*, (${BALANCE_SQL}) AS current_balance_minor,
      COALESCE((SELECT SUM(p.total_minor) FROM debt_payments p WHERE p.debt_id = d.id AND p.voided_at IS NULL), 0) AS total_paid_minor
     FROM debts d WHERE d.id = ?`,
    [id]
  )
  return rows[0] || null
}

export async function createDebt(data) {
  const now = nowISO()
  return insert(
    `INSERT INTO debts (
      name, lender, category, original_amount_minor, opening_balance_minor, currency,
      interest_rate_bps, interest_method, minimum_payment_minor, payment_frequency,
      interval_count, interval_unit, start_date, due_date, expected_payoff_date,
      linked_account_id, status, notes, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.name, data.lender ?? '', data.category, data.original_amount_minor, data.opening_balance_minor,
      data.currency, data.interest_rate_bps ?? 0, data.interest_method ?? 'amortized',
      data.minimum_payment_minor ?? 0, data.payment_frequency ?? 'monthly', data.interval_count ?? 1,
      data.interval_unit ?? 'month', data.start_date, data.due_date ?? null,
      data.expected_payoff_date ?? null, data.linked_account_id ?? null, data.status ?? 'active',
      data.notes ?? '', now, now
    ]
  )
}

export async function updateDebt(id, data) {
  await updateById('debts', DEBT_COLUMNS, id, data)
}

export async function deleteDebtRow(id) {
  await run('DELETE FROM debts WHERE id = ?', [id])
}

export async function debtPaymentCount(id) {
  const rows = await query('SELECT COUNT(*) AS total FROM debt_payments WHERE debt_id = ?', [id])
  return Number(rows[0]?.total || 0)
}

export async function debtAdjustmentCount(id) {
  const rows = await query('SELECT COUNT(*) AS total FROM debt_adjustments WHERE debt_id = ?', [id])
  return Number(rows[0]?.total || 0)
}

export async function listPayments(debtId) {
  return query(
    `SELECT p.*, a.name AS account_name
     FROM debt_payments p LEFT JOIN financial_accounts a ON a.id = p.account_id
     WHERE p.debt_id = ? AND p.voided_at IS NULL ORDER BY p.payment_date DESC, p.id DESC`,
    [debtId]
  )
}

export async function getPayment(id) {
  const rows = await query('SELECT * FROM debt_payments WHERE id = ?', [id])
  return rows[0] || null
}

export async function findPaymentByKey(key) {
  if (!key) return null
  const rows = await query('SELECT * FROM debt_payments WHERE idempotency_key = ?', [key])
  return rows[0] || null
}

export async function createPaymentRow(data) {
  const now = nowISO()
  return insert(
    `INSERT INTO debt_payments (
      debt_id, account_id, payment_date, total_minor, principal_minor, interest_minor, fees_minor,
      currency, idempotency_key, note, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.debt_id, data.account_id ?? null, data.payment_date, data.total_minor, data.principal_minor,
      data.interest_minor ?? 0, data.fees_minor ?? 0, data.currency, data.idempotency_key ?? null,
      data.note ?? '', now, now
    ]
  )
}

export async function updatePayment(id, data) {
  await updateById('debt_payments', PAYMENT_COLUMNS, id, data)
}

export async function listAdjustments(debtId) {
  return query('SELECT * FROM debt_adjustments WHERE debt_id = ? ORDER BY adjustment_date DESC, id DESC', [debtId])
}

export async function createAdjustment(data) {
  return insert(
    `INSERT INTO debt_adjustments (debt_id, adjustment_date, amount_minor, reason, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [data.debt_id, data.adjustment_date, data.amount_minor, data.reason ?? '', data.note ?? '', nowISO()]
  )
}
