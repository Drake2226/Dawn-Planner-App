import { insert, query, run } from 'src/database/connection'
import { nowISO, updateById } from './helpers'

const ACCOUNT_COLUMNS = [
  'name', 'account_type', 'institution', 'currency', 'initial_balance_minor', 'color', 'icon',
  'is_active', 'include_in_net_worth', 'overdraft_allowed', 'notes', 'sort_order', 'archived_at'
]

const BALANCE_EXPR = `a.initial_balance_minor + COALESCE((
  SELECT SUM(CASE
    WHEN t.type = 'income' THEN t.amount_minor
    WHEN t.type = 'transfer' AND t.transfer_direction = 'in' THEN t.amount_minor
    ELSE -t.amount_minor END)
  FROM transactions t
  WHERE t.account_id = a.id AND t.voided_at IS NULL AND t.transaction_date <= ?
), 0)`

export async function listAccounts({ includeArchived = false, search = '' } = {}) {
  const where = ['1 = 1']
  const values = []
  if (!includeArchived) where.push('a.is_active = 1')
  if (String(search || '').trim()) {
    where.push('(LOWER(a.name) LIKE ? OR LOWER(a.institution) LIKE ? OR LOWER(a.account_type) LIKE ?)')
    const like = `%${String(search).trim().toLowerCase()}%`
    values.push(like, like, like)
  }
  return query(
    `SELECT a.*, ${BALANCE_EXPR} AS current_balance_minor
     FROM financial_accounts a WHERE ${where.join(' AND ')}
     ORDER BY a.is_active DESC, a.sort_order ASC, a.id ASC`,
    [...values, new Date().toISOString().slice(0, 10)]
  )
}

export async function getAccount(id, asOf = new Date().toISOString().slice(0, 10)) {
  const rows = await query(
    `SELECT a.*, ${BALANCE_EXPR} AS current_balance_minor
     FROM financial_accounts a WHERE a.id = ?`,
    [asOf, id]
  )
  return rows[0] || null
}

export async function getAccountBalance(id, asOf = new Date().toISOString().slice(0, 10)) {
  const rows = await query(
    `SELECT ${BALANCE_EXPR} AS balance_minor FROM financial_accounts a WHERE a.id = ?`,
    [asOf, id]
  )
  return Number(rows[0]?.balance_minor ?? 0)
}

export async function createAccount(data) {
  const now = nowISO()
  const count = await query('SELECT COUNT(*) AS total FROM financial_accounts')
  return insert(
    `INSERT INTO financial_accounts (
      name, account_type, institution, currency, initial_balance_minor, color, icon,
      is_active, include_in_net_worth, overdraft_allowed, notes, sort_order, archived_at,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.name, data.account_type, data.institution ?? '', data.currency,
      data.initial_balance_minor ?? 0, data.color ?? '#C9E1FA', data.icon ?? 'wallet',
      data.is_active === 0 ? 0 : 1, data.include_in_net_worth === 0 ? 0 : 1,
      data.overdraft_allowed ? 1 : 0, data.notes ?? '', data.sort_order ?? Number(count[0]?.total || 0),
      data.archived_at ?? null, now, now
    ]
  )
}

export async function updateAccount(id, data) {
  await updateById('financial_accounts', ACCOUNT_COLUMNS, id, data)
}

export async function deleteAccount(id) {
  await run('DELETE FROM financial_accounts WHERE id = ?', [id])
}

export async function accountReferences(id) {
  const checks = [
    ['transactions', 'SELECT COUNT(*) AS total FROM transactions WHERE account_id = ?'],
    ['transfers', 'SELECT COUNT(*) AS total FROM account_transfers WHERE source_account_id = ? OR destination_account_id = ?'],
    ['debts', 'SELECT COUNT(*) AS total FROM debts WHERE linked_account_id = ?'],
    ['bill_payments', 'SELECT COUNT(*) AS total FROM bill_payments WHERE account_id = ?'],
    ['subscriptions', 'SELECT COUNT(*) AS total FROM subscriptions WHERE account_id = ?'],
    ['recurring_bills', 'SELECT COUNT(*) AS total FROM recurring_bills WHERE account_id = ?'],
    ['assets', 'SELECT COUNT(*) AS total FROM assets WHERE linked_account_id = ?'],
    ['receipts', 'SELECT COUNT(*) AS total FROM receipts WHERE account_id = ?']
  ]
  let total = 0
  for (const [, sql] of checks) {
    const params = sql.includes('OR') ? [id, id] : [id]
    const rows = await query(sql, params)
    total += Number(rows[0]?.total || 0)
  }
  return total
}

export async function listAccountActivity(accountId, limit = 50) {
  return query(
    `SELECT * FROM transactions
     WHERE account_id = ? AND voided_at IS NULL
     ORDER BY transaction_date DESC, id DESC LIMIT ?`,
    [accountId, limit]
  )
}

export async function listAllAccountBalances(asOf) {
  return listAccounts({ includeArchived: true })
    .then(accounts => accounts.map(account => ({
      ...account,
      current_balance_minor: Number(account.current_balance_minor || 0)
    })))
}

// ---------- Transfers ----------

export async function getTransfer(id) {
  const rows = await query('SELECT * FROM account_transfers WHERE id = ?', [id])
  return rows[0] || null
}

export async function getTransferByIdempotencyKey(key) {
  if (!key) return null
  const rows = await query('SELECT * FROM account_transfers WHERE idempotency_key = ?', [key])
  return rows[0] || null
}

export async function createTransferRow(data) {
  const now = nowISO()
  return insert(
    `INSERT INTO account_transfers (
      source_account_id, destination_account_id, amount_minor, currency, dest_amount_minor,
      dest_currency, transfer_date, notes, idempotency_key, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.source_account_id, data.destination_account_id, data.amount_minor, data.currency,
      data.dest_amount_minor, data.dest_currency, data.transfer_date, data.notes ?? '',
      data.idempotency_key ?? null, now, now
    ]
  )
}

export async function voidTransferRow(id) {
  const now = nowISO()
  await run('UPDATE account_transfers SET voided_at = ?, updated_at = ? WHERE id = ?', [now, now, id])
}

export async function getTransferLegs(transferId) {
  return query('SELECT * FROM transactions WHERE transfer_id = ? ORDER BY id ASC', [transferId])
}

export async function listTransfers(limit = 50) {
  return query(
    `SELECT tr.*, s.name AS source_name, d.name AS destination_name
     FROM account_transfers tr
     JOIN financial_accounts s ON s.id = tr.source_account_id
     JOIN financial_accounts d ON d.id = tr.destination_account_id
     WHERE tr.voided_at IS NULL
     ORDER BY tr.transfer_date DESC, tr.id DESC LIMIT ?`,
    [limit]
  )
}

// ---------- Currency rates ----------

export async function upsertCurrencyRate({ base_currency, quote_currency, rate_scaled, effective_date }) {
  const now = nowISO()
  await run(
    `INSERT INTO currency_rates (base_currency, quote_currency, rate_scaled, effective_date, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(base_currency, quote_currency, effective_date) DO UPDATE SET
       rate_scaled = excluded.rate_scaled, updated_at = excluded.updated_at`,
    [base_currency, quote_currency, rate_scaled, effective_date, now, now]
  )
}

export async function getLatestRate(baseCurrency, quoteCurrency, asOf = new Date().toISOString().slice(0, 10)) {
  if (baseCurrency === quoteCurrency) return { rate_scaled: 100000000, effective_date: asOf }
  const rows = await query(
    `SELECT * FROM currency_rates
     WHERE base_currency = ? AND quote_currency = ? AND effective_date <= ?
     ORDER BY effective_date DESC, id DESC LIMIT 1`,
    [baseCurrency, quoteCurrency, asOf]
  )
  if (rows[0]) return rows[0]
  const inverse = await query(
    `SELECT * FROM currency_rates
     WHERE base_currency = ? AND quote_currency = ? AND effective_date <= ?
     ORDER BY effective_date DESC, id DESC LIMIT 1`,
    [quoteCurrency, baseCurrency, asOf]
  )
  if (!inverse[0]) return null
  return {
    rate_scaled: Math.round((100000000 * 100000000) / Number(inverse[0].rate_scaled)),
    effective_date: inverse[0].effective_date,
    inverted: true
  }
}

export async function listCurrencyRates() {
  return query('SELECT * FROM currency_rates ORDER BY base_currency, quote_currency, effective_date DESC')
}

// ---------- Audit ----------

export async function writeAudit(entity, entityId, action, summary = '', details = {}) {
  await run(
    `INSERT INTO financial_audit_log (entity, entity_id, action, summary, details, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [entity, entityId ?? null, action, String(summary || ''), JSON.stringify(details || {}), nowISO()]
  )
}

export async function listAudit(entity = null, limit = 100) {
  if (entity) {
    return query('SELECT * FROM financial_audit_log WHERE entity = ? ORDER BY id DESC LIMIT ?', [entity, limit])
  }
  return query('SELECT * FROM financial_audit_log ORDER BY id DESC LIMIT ?', [limit])
}

export async function findTransactionByIdempotencyKey(key) {
  if (!key) return null
  const rows = await query('SELECT * FROM transactions WHERE idempotency_key = ?', [key])
  return rows[0] || null
}
