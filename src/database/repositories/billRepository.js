import { insert, query, run } from 'src/database/connection'
import { nowISO, updateById } from './helpers'

const BILL_COLUMNS = [
  'name', 'category', 'amount', 'amount_minor', 'amount_type', 'currency', 'provider', 'frequency',
  'interval_count', 'interval_unit', 'due_date', 'next_due_date', 'last_paid_date', 'end_date',
  'account_id', 'autopay', 'reminder_days', 'reminder_enabled', 'active', 'archived', 'notes'
]
const OCCURRENCE_COLUMNS = ['expected_amount_minor', 'status', 'paid_at', 'note']
const PAYMENT_COLUMNS = ['transaction_id', 'voided_at']

export async function listBills({ includeArchived = false, activeOnly = false } = {}) {
  const where = []
  if (!includeArchived) where.push('archived = 0')
  if (activeOnly) where.push('active = 1 AND archived = 0')
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : ''
  return query(
    `SELECT b.*, a.name AS account_name
     FROM recurring_bills b LEFT JOIN financial_accounts a ON a.id = b.account_id
     ${clause.replace(/\barchived\b/g, 'b.archived').replace(/\bactive\b/g, 'b.active')}
     ORDER BY b.next_due_date ASC, b.id ASC`
  )
}

export async function getBill(id) {
  const rows = await query(
    `SELECT b.*, a.name AS account_name
     FROM recurring_bills b LEFT JOIN financial_accounts a ON a.id = b.account_id WHERE b.id = ?`,
    [id]
  )
  return rows[0] || null
}

export async function createBill(data) {
  const now = nowISO()
  return insert(
    `INSERT INTO recurring_bills (
      name, category, amount, amount_minor, amount_type, currency, provider, frequency,
      interval_count, interval_unit, due_date, next_due_date, last_paid_date, end_date,
      account_id, autopay, reminder_days, reminder_enabled, active, archived, notes,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.name, data.category, data.amount, data.amount_minor, data.amount_type, data.currency,
      data.provider ?? '', data.frequency, data.interval_count ?? 1, data.interval_unit ?? 'month',
      data.due_date ?? null, data.next_due_date, data.last_paid_date ?? null, data.end_date ?? null,
      data.account_id ?? null, data.autopay ? 1 : 0, data.reminder_days ?? 0,
      data.reminder_enabled === 0 ? 0 : 1, data.active === 0 ? 0 : 1, 0, data.notes ?? '', now, now
    ]
  )
}

export async function updateBill(id, data) {
  const copy = { ...data }
  for (const key of ['autopay', 'reminder_enabled', 'active', 'archived']) {
    if (copy[key] !== undefined && typeof copy[key] === 'boolean') copy[key] = copy[key] ? 1 : 0
  }
  await updateById('recurring_bills', BILL_COLUMNS, id, copy)
}

export async function deleteBillRow(id) {
  await run('DELETE FROM recurring_bills WHERE id = ?', [id])
}

export async function deleteUpcomingOccurrences(billId) {
  await run("DELETE FROM bill_occurrences WHERE bill_id = ? AND status = 'upcoming'", [billId])
}

export async function upsertOccurrence(billId, date, expectedAmountMinor, status = 'upcoming') {
  const now = nowISO()
  await run(
    `INSERT INTO bill_occurrences (bill_id, occurrence_date, expected_amount_minor, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(bill_id, occurrence_date) DO UPDATE SET
       expected_amount_minor = CASE WHEN bill_occurrences.status = 'upcoming' THEN excluded.expected_amount_minor ELSE bill_occurrences.expected_amount_minor END,
       updated_at = excluded.updated_at`,
    [billId, date, expectedAmountMinor, status, now, now]
  )
  return getOccurrenceByDate(billId, date)
}

export async function getOccurrenceByDate(billId, date) {
  const rows = await query('SELECT * FROM bill_occurrences WHERE bill_id = ? AND occurrence_date = ?', [billId, date])
  return rows[0] || null
}

export async function getOccurrence(id) {
  const rows = await query('SELECT * FROM bill_occurrences WHERE id = ?', [id])
  return rows[0] || null
}

export async function updateOccurrence(id, data) {
  await updateById('bill_occurrences', OCCURRENCE_COLUMNS, id, data)
}

export async function listOccurrences({ billId = null, from = null, to = null, status = null, limit = 500 } = {}) {
  const where = ['1 = 1']
  const values = []
  if (billId) { where.push('o.bill_id = ?'); values.push(billId) }
  if (from) { where.push('o.occurrence_date >= ?'); values.push(from) }
  if (to) { where.push('o.occurrence_date <= ?'); values.push(to) }
  if (status) { where.push('o.status = ?'); values.push(status) }
  return query(
    `SELECT o.*, b.name AS bill_name, b.category AS bill_category, b.currency AS bill_currency,
       b.amount_type AS bill_amount_type, b.account_id AS default_account_id,
       p.id AS payment_id, p.amount_minor AS paid_amount_minor, p.payment_date AS paid_date
     FROM bill_occurrences o
     JOIN recurring_bills b ON b.id = o.bill_id
     LEFT JOIN bill_payments p ON p.occurrence_id = o.id AND p.voided_at IS NULL
     WHERE ${where.join(' AND ')}
     ORDER BY o.occurrence_date ASC, o.id ASC LIMIT ?`,
    [...values, limit]
  )
}

export async function getPayment(id) {
  const rows = await query('SELECT * FROM bill_payments WHERE id = ?', [id])
  return rows[0] || null
}

export async function getPaymentByOccurrence(occurrenceId) {
  const rows = await query('SELECT * FROM bill_payments WHERE occurrence_id = ? AND voided_at IS NULL', [occurrenceId])
  return rows[0] || null
}

export async function findPaymentByKey(key) {
  if (!key) return null
  const rows = await query('SELECT * FROM bill_payments WHERE idempotency_key = ?', [key])
  return rows[0] || null
}

export async function createPaymentRow(data) {
  const now = nowISO()
  return insert(
    `INSERT INTO bill_payments (
      bill_id, occurrence_id, account_id, payment_date, amount_minor, currency, idempotency_key,
      note, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.bill_id, data.occurrence_id, data.account_id ?? null, data.payment_date, data.amount_minor,
      data.currency, data.idempotency_key ?? null, data.note ?? '', now, now
    ]
  )
}

export async function updatePayment(id, data) {
  await updateById('bill_payments', PAYMENT_COLUMNS, id, data)
}

export async function listPayments(billId) {
  return query(
    `SELECT p.*, a.name AS account_name FROM bill_payments p
     LEFT JOIN financial_accounts a ON a.id = p.account_id
     WHERE p.bill_id = ? AND p.voided_at IS NULL ORDER BY p.payment_date DESC, p.id DESC`,
    [billId]
  )
}

export async function paymentCount(billId) {
  const rows = await query('SELECT COUNT(*) AS total FROM bill_payments WHERE bill_id = ?', [billId])
  return Number(rows[0]?.total || 0)
}
