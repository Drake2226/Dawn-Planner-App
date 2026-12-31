import { runExclusive, transaction } from 'src/database/connection'
import * as netWorthRepo from 'src/database/repositories/netWorthRepository'
import * as accountRepo from 'src/database/repositories/accountRepository'
import * as debtRepo from 'src/database/repositories/debtRepository'
import { piniaInstance } from 'src/stores'
import { useUiStore } from 'src/stores/ui'
import { isValidISO, todayISO } from 'src/utils/dates'
import { normalizeCurrency, parseMoney } from 'src/utils/money'
import { convertMinor, reportingCurrency } from 'src/services/AccountService'
import { assetAllocation, assetValueTrend, netWorthChange, summarizeNetWorth } from 'src/utils/netWorthCalc'

export const ASSET_TYPES = [
  { value: 'cash', label: 'Cash' },
  { value: 'bank', label: 'Bank' },
  { value: 'savings', label: 'Savings' },
  { value: 'investment', label: 'Investments' },
  { value: 'real_estate', label: 'Real Estate' },
  { value: 'vehicle', label: 'Vehicle' },
  { value: 'valuables', label: 'Valuables' },
  { value: 'other', label: 'Other Asset' }
]
const ASSET_TYPE_VALUES = ASSET_TYPES.map(item => item.value)
const SNAPSHOT_PERIODS = ['daily', 'weekly', 'monthly', 'yearly', 'manual']

function uiRef() { return useUiStore(piniaInstance) }

export async function listAssets(options = {}) {
  return netWorthRepo.listAssets(options)
}

export async function getAsset(id) {
  return netWorthRepo.getAsset(id)
}

export async function saveAsset(form = {}, { id = null } = {}) {
  return runExclusive(async () => {
    const name = String(form.name || '').trim()
    if (!name) throw new Error('Asset name is required.')
    const assetType = ASSET_TYPE_VALUES.includes(form.asset_type) ? form.asset_type : 'other'
    let linkedAccount = null
    if (form.linked_account_id) {
      linkedAccount = await accountRepo.getAccount(Number(form.linked_account_id))
      if (!linkedAccount) throw new Error('Linked account not found.')
    }
    const currency = normalizeCurrency(form.currency || linkedAccount?.currency || reportingCurrency())
    if (linkedAccount && linkedAccount.currency !== currency) {
      throw new Error('Linked account must use the same currency as the asset.')
    }
    let valueMinor
    if (linkedAccount) {
      // Linked assets mirror the account balance; the explicit value mirrors too.
      valueMinor = Number(linkedAccount.current_balance_minor) || 0
    } else {
      valueMinor = parseMoney(form.value ?? '0', currency)
      if (!Number.isFinite(valueMinor) || valueMinor < 0) throw new Error('Enter a valid asset value.')
    }
    if (form.acquisition_date && !isValidISO(form.acquisition_date)) {
      throw new Error('Choose a valid acquisition date.')
    }
    const payload = {
      name,
      asset_type: assetType,
      value_minor: Math.max(0, valueMinor),
      currency,
      acquisition_date: form.acquisition_date || null,
      description: String(form.description || '').trim(),
      notes: String(form.notes || '').trim(),
      linked_account_id: linkedAccount?.id ?? null,
      include_in_net_worth: form.include_in_net_worth === false || Number(form.include_in_net_worth) === 0 ? 0 : 1,
      is_archived: form.is_archived ? 1 : 0
    }
    let assetId = id
    if (id) {
      const existing = await netWorthRepo.getAsset(id)
      if (!existing) throw new Error('Asset not found.')
      await netWorthRepo.updateAsset(id, payload)
    } else {
      assetId = await netWorthRepo.createAsset(payload)
    }
    if (!linkedAccount) {
      await netWorthRepo.upsertAssetValueHistory(assetId, payload.value_minor, todayISO(), 'Asset saved')
    }
    await accountRepo.writeAudit('asset', assetId, id ? 'updated' : 'created', name, {
      value_minor: payload.value_minor, currency
    })
    uiRef().notify(id ? 'Asset updated' : 'Asset added')
    uiRef().bump()
    return netWorthRepo.getAsset(assetId)
  })
}

export async function recordAssetValue(assetId, form = {}) {
  return runExclusive(async () => {
    const asset = await netWorthRepo.getAsset(assetId)
    if (!asset) throw new Error('Asset not found.')
    if (asset.linked_account_id) {
      throw new Error('This asset mirrors a linked account. Update the account balance instead.')
    }
    const date = form.recorded_date || todayISO()
    if (!isValidISO(date)) throw new Error('Choose a valid valuation date.')
    const value = parseMoney(form.value, asset.currency)
    if (!Number.isFinite(value) || value < 0) throw new Error('Enter a valid asset value.')
    await transaction(async () => {
      await netWorthRepo.upsertAssetValueHistory(assetId, value, date, String(form.note || '').trim())
      const latest = await netWorthRepo.latestAssetValue(assetId)
      await netWorthRepo.updateAsset(assetId, { value_minor: Number(latest?.value_minor ?? value) })
      await accountRepo.writeAudit('asset', assetId, 'valuation', `${asset.name} valued`, {
        value_minor: value, recorded_date: date
      })
    })
    uiRef().notify('Asset value updated')
    uiRef().bump()
    return netWorthRepo.getAsset(assetId)
  })
}

export async function setAssetArchived(assetId, archived = true) {
  return runExclusive(async () => {
    const asset = await netWorthRepo.getAsset(assetId)
    if (!asset) throw new Error('Asset not found.')
    await netWorthRepo.updateAsset(assetId, { is_archived: archived ? 1 : 0 })
    await accountRepo.writeAudit('asset', assetId, archived ? 'archived' : 'restored', asset.name)
    uiRef().notify(archived ? 'Asset archived' : 'Asset restored', 'info')
    uiRef().bump()
    return netWorthRepo.getAsset(assetId)
  })
}

export async function deleteAssetById(assetId) {
  return runExclusive(async () => {
    const asset = await netWorthRepo.getAsset(assetId)
    if (!asset) return
    await netWorthRepo.deleteAssetRow(assetId)
    await accountRepo.writeAudit('asset', assetId, 'deleted', asset.name)
    uiRef().notify('Asset deleted', 'info')
    uiRef().bump()
  })
}

export async function listAssetHistory(assetId) {
  return netWorthRepo.listAssetValueHistory(assetId)
}

async function toBase(amountMinor, currency, base, asOf) {
  if (normalizeCurrency(currency) === base) return { amount_minor: Number(amountMinor) || 0, missingRate: false }
  return convertMinor(amountMinor, currency, base, asOf)
}

export async function getNetWorth({ asOf = todayISO() } = {}) {
  const base = reportingCurrency()
  const [accounts, assets, debts] = await Promise.all([
    accountRepo.listAccounts({ includeArchived: true }),
    netWorthRepo.listAssets({ includeArchived: true }),
    debtRepo.listDebts({ includeArchived: true })
  ])
  const warnings = []
  const accountValues = new Map()
  const accountEntries = []
  for (const account of accounts) {
    const converted = await toBase(account.current_balance_minor, account.currency, base, asOf)
    if (converted.missingRate) {
      warnings.push(`No exchange rate for ${account.currency} → ${base} (${account.name}).`)
      accountValues.set(account.id, 0)
      continue
    }
    accountValues.set(account.id, converted.amount_minor)
    accountEntries.push({
      account_id: account.id,
      name: account.name,
      account_type: account.account_type,
      value_minor: converted.amount_minor,
      is_active: Number(account.is_active),
      include_in_net_worth: Number(account.include_in_net_worth)
    })
  }

  const assetEntries = []
  for (const asset of assets) {
    let sourceMinor = Number(asset.value_minor) || 0
    if (asset.linked_account_id) sourceMinor = accountValues.get(asset.linked_account_id) ?? 0
    const converted = await toBase(sourceMinor, asset.currency, base, asOf)
    if (converted.missingRate) {
      warnings.push(`No exchange rate for ${asset.currency} → ${base} (${asset.name}).`)
    }
    assetEntries.push({
      asset_id: asset.id,
      name: asset.name,
      asset_type: asset.asset_type,
      linked_account_id: asset.linked_account_id,
      include_in_net_worth: Number(asset.include_in_net_worth),
      is_archived: Number(asset.is_archived),
      value_minor: converted.missingRate ? 0 : converted.amount_minor,
      currency: asset.currency
    })
  }

  const liabilityEntries = []
  for (const debt of debts) {
    const converted = await toBase(debt.current_balance_minor, debt.currency, base, asOf)
    if (converted.missingRate) {
      warnings.push(`No exchange rate for ${debt.currency} → ${base} (${debt.name}).`)
    }
    liabilityEntries.push({
      debt_id: debt.id,
      name: debt.name,
      category: debt.category,
      status: debt.status,
      value_minor: converted.missingRate ? 0 : converted.amount_minor,
      currency: debt.currency
    })
  }

  const summary = summarizeNetWorth({
    accounts: accountEntries,
    assets: assetEntries,
    liabilities: liabilityEntries,
    currency: base
  })
  const snapshots = await netWorthRepo.listSnapshots(24)
  const previous = snapshots.find(row => row.snapshot_date < asOf && row.currency === base) || null
  const change = netWorthChange(summary.netWorthMinor, previous ? previous.net_worth_minor : null)
  const activeAssets = assets
    .filter(asset => Number(asset.is_archived) !== 1)
    .map(asset => ({
      ...asset,
      value_minor: asset.linked_account_id
        ? (accountValues.get(asset.linked_account_id) ?? 0)
        : asset.value_minor
    }))
  return {
    ...summary,
    asOf,
    assets,
    accounts,
    debts,
    warnings,
    allocation: assetAllocation(activeAssets),
    previousSnapshot: previous,
    ...change,
    snapshots: snapshots.map(row => ({ ...row, breakdown: safeParse(row.breakdown) }))
  }
}

function safeParse(text) {
  try { return JSON.parse(text || '{}') } catch { return {} }
}

export async function snapshotNetWorth({ date = todayISO(), period_type = 'manual', note = '' } = {}) {
  return runExclusive(async () => {
    if (!isValidISO(date)) throw new Error('Choose a valid snapshot date.')
    const periodType = SNAPSHOT_PERIODS.includes(period_type) ? period_type : 'manual'
    const summary = await getNetWorth({ asOf: date })
    const snapshot = await netWorthRepo.upsertSnapshot({
      snapshot_date: date,
      period_type: periodType,
      currency: summary.currency,
      total_assets_minor: summary.totalAssetsMinor,
      total_liabilities_minor: summary.totalLiabilitiesMinor,
      net_worth_minor: summary.netWorthMinor,
      breakdown: JSON.stringify(summary.breakdown),
      note: String(note || '').trim()
    })
    await accountRepo.writeAudit('net_worth_snapshot', snapshot.id, 'snapshot', `${date} (${periodType})`, {
      net_worth_minor: summary.netWorthMinor, currency: summary.currency
    })
    uiRef().notify('Net worth snapshot saved')
    uiRef().bump()
    return snapshot
  })
}

export async function ensureDailySnapshot(today = todayISO()) {
  // Only create an automatic snapshot once the user has real financial records.
  const [accounts, assets, debts] = await Promise.all([
    accountRepo.listAccounts({ includeArchived: true }),
    netWorthRepo.listAssets({ includeArchived: true }),
    debtRepo.listDebts({ includeArchived: true })
  ])
  if (!accounts.length && !assets.length && !debts.length) return null
  const existing = await netWorthRepo.listSnapshots(1)
  if (existing[0]?.snapshot_date === today && existing[0]?.period_type === 'daily') return existing[0]
  return snapshotNetWorth({ date: today, period_type: 'daily', note: 'Automatic daily snapshot' })
}

export async function listSnapshots(limit = 120) {
  const rows = await netWorthRepo.listSnapshots(limit)
  return rows.map(row => ({ ...row, breakdown: safeParse(row.breakdown) })).reverse()
}

export async function deleteSnapshot(id) {
  return runExclusive(async () => {
    await netWorthRepo.deleteSnapshot(id)
    uiRef().notify('Snapshot removed', 'info')
    uiRef().bump()
  })
}

export { assetValueTrend }
