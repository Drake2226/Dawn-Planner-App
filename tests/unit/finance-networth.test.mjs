import test from 'node:test'
import assert from 'node:assert/strict'
import {
  assetAllocation,
  assetValueTrend,
  netWorthChange,
  summarizeNetWorth
} from '../../src/utils/netWorthCalc.js'

const baseInputs = () => ({
  currency: 'PHP',
  accounts: [
    { account_id: 1, name: 'Cash', account_type: 'cash', value_minor: 500000, is_active: 1, include_in_net_worth: 1 },
    { account_id: 2, name: 'Bank', account_type: 'bank', value_minor: 1000000, is_active: 1, include_in_net_worth: 1 },
    { account_id: 3, name: 'Old wallet', account_type: 'cash', value_minor: 999999, is_active: 0, include_in_net_worth: 1 }
  ],
  assets: [
    {
      asset_id: 10, name: 'House', asset_type: 'real_estate', value_minor: 5000000,
      include_in_net_worth: 1, is_archived: 0, linked_account_id: null
    },
    {
      asset_id: 11, name: 'Linked bank', asset_type: 'bank', value_minor: 1000000,
      include_in_net_worth: 1, is_archived: 0, linked_account_id: 2
    }
  ],
  liabilities: [
    { debt_id: 20, name: 'Loan', category: 'personal_loan', value_minor: 200000, status: 'active' },
    { debt_id: 21, name: 'Archived loan', category: 'other', value_minor: 80000, status: 'archived' },
    { debt_id: 22, name: 'Cleared card', category: 'credit_card', value_minor: 0, status: 'active' }
  ]
})

test('summarizeNetWorth totals accounts, assets and liabilities without double counting linked accounts', () => {
  const result = summarizeNetWorth(baseInputs())
  assert.equal(result.currency, 'PHP')
  assert.equal(result.accountTotalMinor, 500000)
  assert.equal(result.unlinkedAssetTotalMinor, 5000000)
  assert.equal(result.linkedAssetTotalMinor, 1000000)
  assert.equal(result.totalAssetsMinor, 6500000)
  assert.equal(result.totalLiabilitiesMinor, 200000)
  assert.equal(result.netWorthMinor, 6300000)
  assert.equal(result.liquidAssetsMinor, 1500000)
  assert.deepEqual(result.breakdown.accounts.map(row => row.id), [1])
  assert.deepEqual(result.breakdown.assets.map(row => row.id), [10, 11])
  assert.deepEqual(result.breakdown.liabilities.map(row => row.id), [20])
  assert.deepEqual(result.breakdown.assets[0], {
    id: 10, name: 'House', type: 'real_estate', linked_account_id: null, value_minor: 5000000
  })
})

test('summarizeNetWorth excludes archived and opted-out records and ignores excluded linked assets', () => {
  const input = baseInputs()
  input.assets.push({
    asset_id: 12, name: 'Excluded linked', asset_type: 'bank', value_minor: 500000,
    include_in_net_worth: 0, is_archived: 0, linked_account_id: 1
  })
  input.assets.push({
    asset_id: 13, name: 'Archived asset', asset_type: 'vehicle', value_minor: 300000,
    include_in_net_worth: 1, is_archived: 1, linked_account_id: null
  })
  input.accounts.push({
    account_id: 4, name: 'Hidden account', account_type: 'cash', value_minor: 100000,
    is_active: 1, include_in_net_worth: 0
  })
  const result = summarizeNetWorth(input)
  // Account 2 is still linked by asset 11; account 1 is not linked by excluded asset 12.
  assert.deepEqual(result.breakdown.accounts.map(row => row.id), [1])
  assert.deepEqual(result.breakdown.assets.map(row => row.id), [10, 11])
  assert.equal(result.accountTotalMinor, 500000)
  assert.equal(result.totalAssetsMinor, 6500000)
  assert.equal(result.netWorthMinor, 6300000)
})

test('summarizeNetWorth handles empty inputs and negative net worth', () => {
  const empty = summarizeNetWorth()
  assert.equal(empty.totalAssetsMinor, 0)
  assert.equal(empty.totalLiabilitiesMinor, 0)
  assert.equal(empty.netWorthMinor, 0)
  assert.deepEqual(empty.breakdown, { accounts: [], assets: [], liabilities: [] })

  const negative = summarizeNetWorth({
    accounts: [{ account_id: 1, name: 'Wallet', value_minor: 10000, is_active: 1, include_in_net_worth: 1 }],
    liabilities: [{ debt_id: 1, name: 'Card', value_minor: 50000, status: 'active' }]
  })
  assert.equal(negative.netWorthMinor, -40000)
  assert.equal(negative.totalLiabilitiesMinor, 50000)
})

test('summarizeNetWorth treats missing flags and linked ids conservatively', () => {
  const result = summarizeNetWorth({
    accounts: [{ account_id: 1, name: 'Implied active', value_minor: 5000 }],
    assets: [{ asset_id: 2, name: 'Implied included', value_minor: 7000 }],
    liabilities: [{ debt_id: 3, name: 'Implied active', value_minor: 1000 }]
  })
  assert.equal(result.accountTotalMinor, 5000)
  assert.equal(result.unlinkedAssetTotalMinor, 7000)
  assert.equal(result.totalLiabilitiesMinor, 1000)
  assert.equal(result.netWorthMinor, 11000)
  assert.equal(result.breakdown.assets[0].linked_account_id, null)
})

test('netWorthChange reports absolute and percentage change since the previous snapshot', () => {
  assert.deepEqual(netWorthChange(120000, null), { changeMinor: 0, changePercent: null, hasPrevious: false })
  assert.deepEqual(netWorthChange(120000, undefined), { changeMinor: 0, changePercent: null, hasPrevious: false })
  const up = netWorthChange(120000, 100000)
  assert.equal(up.hasPrevious, true)
  assert.equal(up.changeMinor, 20000)
  assert.equal(up.changePercent, 20)
  const down = netWorthChange(80000, 100000)
  assert.equal(down.changeMinor, -20000)
  assert.equal(down.changePercent, -20)
  // Negative prior net worth grows toward zero: percent uses the absolute base.
  const recovering = netWorthChange(-50000, -100000)
  assert.equal(recovering.changeMinor, 50000)
  assert.equal(recovering.changePercent, 50)
  const fromZero = netWorthChange(5000, 0)
  assert.equal(fromZero.changeMinor, 5000)
  assert.equal(fromZero.changePercent, null)
})

test('assetValueTrend sorts history by date', () => {
  assert.deepEqual(assetValueTrend([]), { latestMinor: null, changeMinor: 0, changePercent: null })
  assert.deepEqual(assetValueTrend([{ recorded_date: '2025-01-01', value_minor: 1000 }]), {
    latestMinor: 1000, changeMinor: 0, changePercent: null
  })
  const history = [
    { recorded_date: '2025-03-01', value_minor: 1300 },
    { recorded_date: '2025-01-01', value_minor: 1000 },
    { recorded_date: '2025-02-01', value_minor: 1200 }
  ]
  const trend = assetValueTrend(history)
  assert.equal(trend.latestMinor, 1300)
  assert.equal(trend.changeMinor, 300)
  assert.equal(trend.changePercent, 30)
  // Original array is not mutated.
  assert.equal(history[0].recorded_date, '2025-03-01')

  const fromZero = assetValueTrend([
    { recorded_date: '2025-01-01', value_minor: 0 },
    { recorded_date: '2025-02-01', value_minor: 500 }
  ])
  assert.equal(fromZero.changeMinor, 500)
  assert.equal(fromZero.changePercent, null)
})

test('assetAllocation groups positive values by type and sorts by value', () => {
  const allocation = assetAllocation([
    { asset_type: 'real_estate', value_minor: 5000000 },
    { asset_type: 'vehicle', value_minor: 1000000 },
    { asset_type: 'real_estate', value_minor: 1000000 },
    { asset_type: 'other', value_minor: 0 },
    { asset_type: 'other', value_minor: -500 }
  ])
  assert.deepEqual(allocation, [
    { type: 'real_estate', value_minor: 6000000, percent: 6000000 / 7000000 * 100 },
    { type: 'vehicle', value_minor: 1000000, percent: 1000000 / 7000000 * 100 }
  ])
  assert.deepEqual(assetAllocation([]), [])
})

test('assetAllocation defaults missing types to other', () => {
  const allocation = assetAllocation([{ value_minor: 2500 }])
  assert.equal(allocation.length, 1)
  assert.equal(allocation[0].type, 'other')
  assert.equal(allocation[0].percent, 100)
})
