import { insert, query, run } from 'src/database/connection'
import { nowISO, updateById } from './helpers'

const RULE_COLUMNS = ['category', 'mode', 'max_carry_minor', 'max_overspend_minor', 'expiry_periods', 'active']
const ROLLOVER_COLUMNS = ['status']
const LOT_COLUMNS = ['remaining_minor']

export async function listRules() {
  return query('SELECT * FROM budget_rollover_rules ORDER BY category ASC')
}

export async function getRuleByCategory(category) {
  const rows = await query('SELECT * FROM budget_rollover_rules WHERE category = ?', [category])
  return rows[0] || null
}

export async function getRule(id) {
  const rows = await query('SELECT * FROM budget_rollover_rules WHERE id = ?', [id])
  return rows[0] || null
}

export async function upsertRule(data) {
  const now = nowISO()
  await run(
    `INSERT INTO budget_rollover_rules
      (category, mode, max_carry_minor, max_overspend_minor, expiry_periods, active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(category) DO UPDATE SET
       mode = excluded.mode,
       max_carry_minor = excluded.max_carry_minor,
       max_overspend_minor = excluded.max_overspend_minor,
       expiry_periods = excluded.expiry_periods,
       active = excluded.active,
       updated_at = excluded.updated_at`,
    [
      data.category, data.mode, data.max_carry_minor ?? null, data.max_overspend_minor ?? null,
      data.expiry_periods ?? null, data.active === 0 ? 0 : 1, now, now
    ]
  )
  return getRuleByCategory(data.category)
}

export async function deleteRuleRow(id) {
  await run('DELETE FROM budget_rollover_rules WHERE id = ?', [id])
}

export async function listPeriods(limit = 60) {
  return query('SELECT * FROM budget_periods ORDER BY period_key DESC LIMIT ?', [limit])
}

export async function getPeriod(periodKey) {
  const rows = await query('SELECT * FROM budget_periods WHERE period_key = ?', [periodKey])
  return rows[0] || null
}

export async function upsertClosedPeriod(periodKey, label) {
  const now = nowISO()
  await run(
    `INSERT INTO budget_periods (period_key, label, period_type, closed_at, created_at, updated_at)
     VALUES (?, ?, 'monthly', ?, ?, ?)
     ON CONFLICT(period_key) DO UPDATE SET
       label = excluded.label, closed_at = COALESCE(budget_periods.closed_at, excluded.closed_at),
       updated_at = excluded.updated_at`,
    [periodKey, label, now, now, now]
  )
  return getPeriod(periodKey)
}

export async function getRollover(category, sourcePeriod) {
  const rows = await query(
    'SELECT * FROM budget_rollovers WHERE category = ? AND source_period = ?',
    [category, sourcePeriod]
  )
  return rows[0] || null
}

export async function getRolloverById(id) {
  const rows = await query('SELECT * FROM budget_rollovers WHERE id = ?', [id])
  return rows[0] || null
}

export async function getRolloverByKey(key) {
  const rows = await query('SELECT * FROM budget_rollovers WHERE idempotency_key = ?', [key])
  return rows[0] || null
}

export async function createRolloverRow(data) {
  const now = nowISO()
  return insert(
    `INSERT INTO budget_rollovers (
      category, source_period, destination_period, source_budget_id, rule_id, rule_mode,
      original_budget_minor, actual_spending_minor, unused_minor, overspend_minor,
      rollover_amount_minor, capped, idempotency_key, status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'applied', ?, ?)`,
    [
      data.category, data.source_period, data.destination_period, data.source_budget_id ?? null,
      data.rule_id ?? null, data.rule_mode, data.original_budget_minor, data.actual_spending_minor,
      data.unused_minor, data.overspend_minor, data.rollover_amount_minor, data.capped ? 1 : 0,
      data.idempotency_key, now, now
    ]
  )
}

export async function setRolloverStatus(id, status) {
  await updateById('budget_rollovers', ROLLOVER_COLUMNS, id, { status })
}

export async function listRollovers({ sourcePeriod = null, destinationPeriod = null, status = null, limit = 500 } = {}) {
  const where = ['1 = 1']
  const values = []
  if (sourcePeriod) { where.push('source_period = ?'); values.push(sourcePeriod) }
  if (destinationPeriod) { where.push('destination_period = ?'); values.push(destinationPeriod) }
  if (status) { where.push('status = ?'); values.push(status) }
  return query(
    `SELECT * FROM budget_rollovers WHERE ${where.join(' AND ')}
     ORDER BY source_period DESC, category ASC LIMIT ?`,
    [...values, limit]
  )
}

export async function createLot(data) {
  const now = nowISO()
  return insert(
    `INSERT INTO budget_rollover_lots
      (category, origin_period, available_period, rollover_id, amount_minor, remaining_minor,
       expires_period, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.category, data.origin_period, data.available_period, data.rollover_id ?? null,
      data.amount_minor, data.remaining_minor ?? data.amount_minor, data.expires_period ?? null, now, now
    ]
  )
}

export async function listLots({ category = null, maxPeriod = null, includeDepleted = false } = {}) {
  const where = ['1 = 1']
  const values = []
  if (category) { where.push('category = ?'); values.push(category) }
  if (maxPeriod) { where.push('available_period <= ?'); values.push(maxPeriod) }
  if (!includeDepleted) where.push('remaining_minor > 0')
  return query(
    `SELECT * FROM budget_rollover_lots WHERE ${where.join(' AND ')}
     ORDER BY available_period ASC, expires_period IS NULL, expires_period ASC, id ASC`,
    values
  )
}

export async function getLot(id) {
  const rows = await query('SELECT * FROM budget_rollover_lots WHERE id = ?', [id])
  return rows[0] || null
}

export async function updateLotRemaining(id, remainingMinor) {
  await updateById('budget_rollover_lots', LOT_COLUMNS, id, { remaining_minor: Math.max(0, Number(remainingMinor) || 0) })
}

export async function zeroLot(id) {
  await updateLotRemaining(id, 0)
}

export async function listAdjustments({ category = null, periodKey = null, limit = 200 } = {}) {
  const where = ['1 = 1']
  const values = []
  if (category) { where.push('category = ?'); values.push(category) }
  if (periodKey) { where.push('period_key = ?'); values.push(periodKey) }
  return query(
    `SELECT * FROM budget_rollover_adjustments WHERE ${where.join(' AND ')}
     ORDER BY period_key DESC, id DESC LIMIT ?`,
    [...values, limit]
  )
}

export async function createAdjustment(data) {
  return insert(
    `INSERT INTO budget_rollover_adjustments (category, period_key, amount_minor, reason, created_at)
     VALUES (?, ?, ?, ?, ?)`,
    [data.category, data.period_key, data.amount_minor, data.reason ?? '', nowISO()]
  )
}

export async function deleteAdjustmentRow(id) {
  await run('DELETE FROM budget_rollover_adjustments WHERE id = ?', [id])
}

export async function countRolloversForPeriod(periodKey) {
  const rows = await query('SELECT COUNT(*) AS total FROM budget_rollovers WHERE source_period = ?', [periodKey])
  return Number(rows[0]?.total || 0)
}
