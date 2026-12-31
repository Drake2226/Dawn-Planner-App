// Pure net worth calculation. Every entry must already be expressed in the
// reporting currency's minor units. Linked assets (assets pointing at an
// account) mirror that account's balance and the account is left out of the
// cash total so the same money is never counted twice.

export function summarizeNetWorth({ accounts = [], assets = [], liabilities = [], currency = 'PHP' } = {}) {
  const linkedAccountIds = new Set()
  for (const asset of assets) {
    if (asset.include_in_net_worth === 0 || asset.is_archived) continue
    if (asset.linked_account_id !== null && asset.linked_account_id !== undefined) {
      linkedAccountIds.add(Number(asset.linked_account_id))
    }
  }

  const accountBreakdown = []
  let accountTotal = 0
  for (const account of accounts) {
    if (account.is_active === 0 || account.include_in_net_worth === 0) continue
    if (linkedAccountIds.has(Number(account.account_id))) continue
    accountTotal += Number(account.value_minor) || 0
    accountBreakdown.push({
      id: account.account_id,
      name: account.name,
      type: account.account_type || 'account',
      value_minor: Number(account.value_minor) || 0
    })
  }

  const assetBreakdown = []
  let unlinkedAssetTotal = 0
  let linkedAssetTotal = 0
  for (const asset of assets) {
    if (asset.include_in_net_worth === 0 || asset.is_archived) continue
    const linked = asset.linked_account_id !== null && asset.linked_account_id !== undefined
    const value = Number(asset.value_minor) || 0
    if (linked) linkedAssetTotal += value
    else unlinkedAssetTotal += value
    assetBreakdown.push({
      id: asset.asset_id ?? asset.id,
      name: asset.name,
      type: asset.asset_type || 'other',
      linked_account_id: asset.linked_account_id ?? null,
      value_minor: value
    })
  }

  const liabilityBreakdown = []
  let liabilityTotal = 0
  for (const debt of liabilities) {
    if (debt.status === 'archived') continue
    const value = Math.max(0, Number(debt.value_minor) || 0)
    if (value === 0) continue
    liabilityTotal += value
    liabilityBreakdown.push({
      id: debt.debt_id ?? debt.id,
      name: debt.name,
      type: debt.category || 'debt',
      value_minor: value
    })
  }

  const totalAssetsMinor = accountTotal + unlinkedAssetTotal + linkedAssetTotal
  return {
    currency,
    totalAssetsMinor,
    totalLiabilitiesMinor: liabilityTotal,
    netWorthMinor: totalAssetsMinor - liabilityTotal,
    accountTotalMinor: accountTotal,
    unlinkedAssetTotalMinor: unlinkedAssetTotal,
    linkedAssetTotalMinor: linkedAssetTotal,
    liquidAssetsMinor: accountTotal + linkedAssetTotal,
    breakdown: {
      accounts: accountBreakdown,
      assets: assetBreakdown,
      liabilities: liabilityBreakdown
    }
  }
}

export function netWorthChange(currentMinor, previousMinor) {
  const cur = Number(currentMinor) || 0
  if (previousMinor === null || previousMinor === undefined) {
    return { changeMinor: 0, changePercent: null, hasPrevious: false }
  }
  const prev = Number(previousMinor) || 0
  const changeMinor = cur - prev
  const changePercent = prev === 0 ? null : (changeMinor / Math.abs(prev)) * 100
  return { changeMinor, changePercent, hasPrevious: true }
}

export function assetValueTrend(history = []) {
  const rows = [...history].sort((a, b) => String(a.recorded_date).localeCompare(String(b.recorded_date)))
  if (!rows.length) return { latestMinor: null, changeMinor: 0, changePercent: null }
  const latest = Number(rows[rows.length - 1].value_minor) || 0
  if (rows.length === 1) return { latestMinor: latest, changeMinor: 0, changePercent: null }
  const first = Number(rows[0].value_minor) || 0
  const changeMinor = latest - first
  return {
    latestMinor: latest,
    changeMinor,
    changePercent: first === 0 ? null : (changeMinor / Math.abs(first)) * 100
  }
}

export function assetAllocation(assets = []) {
  const totals = new Map()
  let total = 0
  for (const asset of assets) {
    const value = Number(asset.value_minor) || 0
    if (value <= 0) continue
    const key = asset.asset_type || 'other'
    totals.set(key, (totals.get(key) || 0) + value)
    total += value
  }
  return [...totals.entries()]
    .map(([type, value_minor]) => ({
      type,
      value_minor,
      percent: total > 0 ? (value_minor / total) * 100 : 0
    }))
    .sort((a, b) => b.value_minor - a.value_minor)
}
