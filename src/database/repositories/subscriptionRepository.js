import { insert, query, run } from 'src/database/connection'
import { nowISO, updateById } from './helpers'

const SUB_COLUMNS = [
  'name', 'provider', 'category', 'plan_name', 'amount_minor', 'currency', 'billing_frequency',
  'interval_count', 'interval_unit', 'next_billing_date', 'payment_method', 'account_id',
  'trial_start_date', 'trial_end_date', 'auto_renew', 'status', 'paused_at', 'cancelled_at',
  'reminder_days', 'notes'
]
const OCCURRENCE_COLUMNS = ['expected_amount_minor', 'status', 'transaction_id', 'charged_at', 'note']

export async function listSubscriptions({ includeCancelled = false } = {}) {
  const where = includeCancelled ? '1 = 1' : "s.status <> 'cancelled'"
  return query(
    `SELECT s.*, a.name AS account_name FROM subscriptions s
     LEFT JOIN financial_accounts a ON a.id = s.account_id
     WHERE ${where}
     ORDER BY CASE s.status WHEN 'active' THEN 0 WHEN 'paused' THEN 1 ELSE 2 END,
       s.next_billing_date IS NULL, s.next_billing_date ASC, s.id DESC`
  )
}

export async function listAllSubscriptions() {
  return listSubscriptions({ includeCancelled: true })
}

export async function getSubscription(id) {
  const rows = await query(
    `SELECT s.*, a.name AS account_name FROM subscriptions s
     LEFT JOIN financial_accounts a ON a.id = s.account_id WHERE s.id = ?`,
    [id]
  )
  return rows[0] || null
}

export async function createSubscription(data) {
  const now = nowISO()
  return insert(
    `INSERT INTO subscriptions (
      name, provider, category, plan_name, amount_minor, currency, billing_frequency,
      interval_count, interval_unit, next_billing_date, payment_method, account_id,
      trial_start_date, trial_end_date, auto_renew, status, paused_at, cancelled_at,
      reminder_days, notes, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.name, data.provider ?? '', data.category, data.plan_name ?? '', data.amount_minor,
      data.currency, data.billing_frequency, data.interval_count ?? 1, data.interval_unit ?? 'month',
      data.next_billing_date ?? null, data.payment_method ?? '', data.account_id ?? null,
      data.trial_start_date ?? null, data.trial_end_date ?? null, data.auto_renew ? 1 : 0,
      data.status ?? 'active', data.paused_at ?? null, data.cancelled_at ?? null,
      data.reminder_days ?? 3, data.notes ?? '', now, now
    ]
  )
}

export async function updateSubscription(id, data) {
  const copy = { ...data }
  if (copy.auto_renew !== undefined) copy.auto_renew = copy.auto_renew ? 1 : 0
  await updateById('subscriptions', SUB_COLUMNS, id, copy)
}

export async function deleteSubscriptionRow(id) {
  await run('DELETE FROM subscriptions WHERE id = ?', [id])
}

export async function addPriceHistory(data) {
  return insert(
    `INSERT INTO subscription_price_history
      (subscription_id, old_amount_minor, new_amount_minor, currency, effective_date, reason, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      data.subscription_id, data.old_amount_minor ?? null, data.new_amount_minor, data.currency,
      data.effective_date, data.reason ?? '', nowISO()
    ]
  )
}

export async function listPriceHistory(subscriptionId) {
  return query(
    `SELECT * FROM subscription_price_history WHERE subscription_id = ?
     ORDER BY effective_date DESC, id DESC`,
    [subscriptionId]
  )
}

export async function deleteUpcomingOccurrences(subscriptionId) {
  await run(
    "DELETE FROM subscription_occurrences WHERE subscription_id = ? AND status = 'upcoming'",
    [subscriptionId]
  )
}

export async function upsertOccurrence(subscriptionId, date, expectedAmountMinor, status = 'upcoming') {
  const now = nowISO()
  await run(
    `INSERT INTO subscription_occurrences
      (subscription_id, occurrence_date, expected_amount_minor, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(subscription_id, occurrence_date) DO UPDATE SET
       expected_amount_minor = CASE WHEN subscription_occurrences.status = 'upcoming' THEN excluded.expected_amount_minor ELSE subscription_occurrences.expected_amount_minor END,
       updated_at = excluded.updated_at`,
    [subscriptionId, date, expectedAmountMinor, status, now, now]
  )
  return getOccurrenceByDate(subscriptionId, date)
}

export async function getOccurrenceByDate(subscriptionId, date) {
  const rows = await query(
    'SELECT * FROM subscription_occurrences WHERE subscription_id = ? AND occurrence_date = ?',
    [subscriptionId, date]
  )
  return rows[0] || null
}

export async function getOccurrence(id) {
  const rows = await query('SELECT * FROM subscription_occurrences WHERE id = ?', [id])
  return rows[0] || null
}

export async function updateOccurrence(id, data) {
  await updateById('subscription_occurrences', OCCURRENCE_COLUMNS, id, data)
}

export async function listOccurrences({ subscriptionId = null, from = null, to = null, status = null, limit = 500 } = {}) {
  const where = ['1 = 1']
  const values = []
  if (subscriptionId) { where.push('o.subscription_id = ?'); values.push(subscriptionId) }
  if (from) { where.push('o.occurrence_date >= ?'); values.push(from) }
  if (to) { where.push('o.occurrence_date <= ?'); values.push(to) }
  if (status) { where.push('o.status = ?'); values.push(status) }
  return query(
    `SELECT o.*, s.name AS subscription_name, s.provider AS provider, s.category AS category,
       s.currency AS currency, s.account_id AS default_account_id, s.status AS subscription_status
     FROM subscription_occurrences o
     JOIN subscriptions s ON s.id = o.subscription_id
     WHERE ${where.join(' AND ')}
     ORDER BY o.occurrence_date ASC, o.id ASC LIMIT ?`,
    [...values, limit]
  )
}

export async function countCharges(subscriptionId) {
  const rows = await query(
    "SELECT COUNT(*) AS total FROM subscription_occurrences WHERE subscription_id = ? AND status = 'charged'",
    [subscriptionId]
  )
  return Number(rows[0]?.total || 0)
}
