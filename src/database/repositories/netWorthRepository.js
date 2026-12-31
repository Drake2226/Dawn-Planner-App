import { insert, query, run } from 'src/database/connection'
import { nowISO, updateById } from './helpers'

const ASSET_COLUMNS = [
  'name', 'asset_type', 'value_minor', 'currency', 'acquisition_date', 'description', 'notes',
  'linked_account_id', 'include_in_net_worth', 'is_archived'
]

export async function listAssets({ includeArchived = false } = {}) {
  return query(
    `SELECT a.*, fa.name AS linked_account_name FROM assets a
     LEFT JOIN financial_accounts fa ON fa.id = a.linked_account_id
     ${includeArchived ? '' : 'WHERE a.is_archived = 0'}
     ORDER BY a.is_archived ASC, a.asset_type ASC, a.id ASC`
  )
}

export async function getAsset(id) {
  const rows = await query(
    `SELECT a.*, fa.name AS linked_account_name FROM assets a
     LEFT JOIN financial_accounts fa ON fa.id = a.linked_account_id WHERE a.id = ?`,
    [id]
  )
  return rows[0] || null
}

export async function createAsset(data) {
  const now = nowISO()
  return insert(
    `INSERT INTO assets (
      name, asset_type, value_minor, currency, acquisition_date, description, notes,
      linked_account_id, include_in_net_worth, is_archived, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.name, data.asset_type, data.value_minor, data.currency, data.acquisition_date ?? null,
      data.description ?? '', data.notes ?? '', data.linked_account_id ?? null,
      data.include_in_net_worth === 0 ? 0 : 1, data.is_archived ? 1 : 0, now, now
    ]
  )
}

export async function updateAsset(id, data) {
  await updateById('assets', ASSET_COLUMNS, id, data)
}

export async function deleteAssetRow(id) {
  await run('DELETE FROM assets WHERE id = ?', [id])
}

export async function upsertAssetValueHistory(assetId, valueMinor, recordedDate, note = '') {
  const now = nowISO()
  await run(
    `INSERT INTO asset_value_history (asset_id, value_minor, recorded_date, note, created_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(asset_id, recorded_date) DO UPDATE SET
       value_minor = excluded.value_minor, note = excluded.note`,
    [assetId, valueMinor, recordedDate, note, now]
  )
}

export async function listAssetValueHistory(assetId) {
  return query(
    'SELECT * FROM asset_value_history WHERE asset_id = ? ORDER BY recorded_date DESC, id DESC',
    [assetId]
  )
}

export async function latestAssetValue(assetId) {
  const rows = await query(
    'SELECT * FROM asset_value_history WHERE asset_id = ? ORDER BY recorded_date DESC, id DESC LIMIT 1',
    [assetId]
  )
  return rows[0] || null
}

// Snapshots are unique per (snapshot_date, period_type). Re-running the same
// snapshot on the same day updates it in place instead of duplicating history.
export async function upsertSnapshot(data) {
  const now = nowISO()
  await run(
    `INSERT INTO net_worth_snapshots (
      snapshot_date, period_type, currency, total_assets_minor, total_liabilities_minor,
      net_worth_minor, breakdown, note, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(snapshot_date, period_type) DO UPDATE SET
      currency = excluded.currency,
      total_assets_minor = excluded.total_assets_minor,
      total_liabilities_minor = excluded.total_liabilities_minor,
      net_worth_minor = excluded.net_worth_minor,
      breakdown = excluded.breakdown,
      note = excluded.note`,
    [
      data.snapshot_date, data.period_type || 'manual', data.currency,
      data.total_assets_minor || 0, data.total_liabilities_minor || 0, data.net_worth_minor || 0,
      data.breakdown || '{}', data.note || '', now
    ]
  )
  const rows = await query(
    'SELECT * FROM net_worth_snapshots WHERE snapshot_date = ? AND period_type = ?',
    [data.snapshot_date, data.period_type || 'manual']
  )
  return rows[0] || null
}

export async function listSnapshots(limit = 120) {
  return query(
    'SELECT * FROM net_worth_snapshots ORDER BY snapshot_date DESC, id DESC LIMIT ?',
    [limit]
  )
}

export async function getSnapshot(id) {
  const rows = await query('SELECT * FROM net_worth_snapshots WHERE id = ?', [id])
  return rows[0] || null
}

export async function latestSnapshot(periodType = null) {
  const rows = periodType
    ? await query(
      'SELECT * FROM net_worth_snapshots WHERE period_type = ? ORDER BY snapshot_date DESC, id DESC LIMIT 1',
      [periodType]
    )
    : await query('SELECT * FROM net_worth_snapshots ORDER BY snapshot_date DESC, id DESC LIMIT 1')
  return rows[0] || null
}

export async function deleteSnapshot(id) {
  await run('DELETE FROM net_worth_snapshots WHERE id = ?', [id])
}
