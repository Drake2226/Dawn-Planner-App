import { runExclusive, transaction } from 'src/database/connection'
import * as rolloverRepo from 'src/database/repositories/rolloverRepository'
import * as financeRepo from 'src/database/repositories/financeRepository'
import * as accountRepo from 'src/database/repositories/accountRepository'
import { piniaInstance } from 'src/stores'
import { useUiStore } from 'src/stores/ui'
import { todayISO } from 'src/utils/dates'
import { currencyFactor, normalizeCurrency, parseMoney, toMajor } from 'src/utils/money'
import { reportingCurrency } from 'src/services/AccountService'
import {
  ROLLOVER_MODES,
  ROLLOVER_MODE_VALUES,
  computeRollover,
  consumeLotsForSpending,
  expiryPeriodFor,
  nextPeriodKey,
  periodBounds,
  periodLabel,
  rolloverAvailability
} from 'src/utils/rolloverEngine'

function uiRef() { return useUiStore(piniaInstance) }

function normalizeRule(row) {
  if (!row) return null
  return {
    ...row,
    active: Number(row.active) === 1,
    max_carry_minor: row.max_carry_minor === null || row.max_carry_minor === undefined ? null : Number(row.max_carry_minor),
    max_overspend_minor: row.max_overspend_minor === null || row.max_overspend_minor === undefined ? null : Number(row.max_overspend_minor),
    expiry_periods: row.expiry_periods === null || row.expiry_periods === undefined ? null : Number(row.expiry_periods)
  }
}

export async function listRolloverRules() {
  const rows = await rolloverRepo.listRules()
  return rows.map(normalizeRule)
}

function parseOptionalLimit(value, currency, label) {
  if (value === undefined || value === null || value === '') return null
  const factor = currencyFactor(currency)
  const minor = typeof value === 'number' ? Math.round(value * factor) : parseMoney(value, currency)
  if (!Number.isFinite(minor) || minor < 0) throw new Error(`Enter a valid ${label}.`)
  return minor
}

export async function saveRolloverRule(form = {}) {
  return runExclusive(async () => {
    const category = String(form.category || '').trim()
    if (!category) throw new Error('Choose a budget category for this rollover rule.')
    const mode = ROLLOVER_MODE_VALUES.includes(form.mode) ? form.mode : 'none'
    const currency = reportingCurrency()
    const maxCarry = parseOptionalLimit(form.max_carry, currency, 'maximum carry amount')
    const maxOverspend = parseOptionalLimit(form.max_overspend, currency, 'maximum overspend carry')
    let expiry = null
    if (form.expiry_periods !== undefined && form.expiry_periods !== null && form.expiry_periods !== '') {
      expiry = Number(form.expiry_periods)
      if (!Number.isInteger(expiry) || expiry < 1) throw new Error('Expiry must be at least 1 period.')
    }
    const row = await rolloverRepo.upsertRule({
      category,
      mode,
      max_carry_minor: maxCarry,
      max_overspend_minor: maxOverspend,
      expiry_periods: expiry,
      active: form.active === false || Number(form.active) === 0 ? 0 : 1
    })
    await accountRepo.writeAudit('rollover_rule', row.id, 'saved', category, {
      mode, max_carry_minor: maxCarry, max_overspend_minor: maxOverspend, expiry_periods: expiry
    })
    uiRef().notify('Rollover rule saved')
    uiRef().bump()
    return normalizeRule(row)
  })
}

export async function deleteRolloverRule(id) {
  return runExclusive(async () => {
    const row = await rolloverRepo.getRule(id)
    if (!row) return
    await rolloverRepo.deleteRuleRow(id)
    await accountRepo.writeAudit('rollover_rule', id, 'deleted', row.category)
    uiRef().notify('Rollover rule removed', 'info')
    uiRef().bump()
  })
}

// Returns budgets for a month with rollover lots, carried overspend and manual
// adjustments folded into the available amount.
export async function getEffectiveBudgets(month) {
  const budgets = await financeRepo.getBudgetsForMonth(month)
  if (!budgets.length) return []
  const [allLots, incoming, adjustments] = await Promise.all([
    rolloverRepo.listLots(),
    rolloverRepo.listRollovers({ destinationPeriod: month, status: 'applied', limit: 2000 }),
    rolloverRepo.listAdjustments({ periodKey: month, limit: 1000 })
  ])
  const carryByCategory = new Map()
  for (const row of incoming) {
    const amount = Number(row.rollover_amount_minor) || 0
    if (amount < 0) carryByCategory.set(row.category, (carryByCategory.get(row.category) || 0) + amount)
  }
  const adjustmentByCategory = new Map()
  for (const row of adjustments) {
    adjustmentByCategory.set(row.category, (adjustmentByCategory.get(row.category) || 0) + (Number(row.amount_minor) || 0))
  }
  return budgets.map(budget => {
    const currency = normalizeCurrency(budget.currency || reportingCurrency())
    const baseMinor = budget.base_amount_minor !== null && budget.base_amount_minor !== undefined
      ? Number(budget.base_amount_minor)
      : Math.round((Number(budget.amount) || 0) * currencyFactor(currency))
    const availability = rolloverAvailability({
      baseBudgetMinor: baseMinor,
      lots: allLots.filter(lot => lot.category === budget.category),
      overspendCarryMinor: carryByCategory.get(budget.category) || 0,
      adjustmentsMinor: adjustmentByCategory.get(budget.category) || 0,
      period: month
    })
    return {
      ...budget,
      currency,
      base_amount_minor: baseMinor,
      base_amount: toMajor(baseMinor, currency),
      rollover_lots_minor: availability.lotsMinor,
      rollover_carry_minor: availability.overspendCarryMinor,
      rollover_adjustments_minor: availability.adjustmentsMinor,
      available_amount_minor: availability.availableMinor,
      amount_minor: availability.availableMinor,
      amount: toMajor(availability.availableMinor, currency)
    }
  })
}

export async function getRolloverSummary(month = todayISO().slice(0, 7)) {
  if (!/^\d{4}-\d{2}$/.test(String(month || ''))) throw new Error('Choose a valid budget month.')
  const [effectiveBudgets, rules, rollovers, incomingRollovers, lots, adjustments, period] = await Promise.all([
    getEffectiveBudgets(month),
    listRolloverRules(),
    rolloverRepo.listRollovers({ sourcePeriod: month }),
    rolloverRepo.listRollovers({ destinationPeriod: month, status: 'applied' }),
    rolloverRepo.listLots({ includeDepleted: true }),
    rolloverRepo.listAdjustments({ periodKey: month, limit: 500 }),
    rolloverRepo.getPeriod(month)
  ])
  const positiveCarry = incomingRollovers.filter(row => Number(row.rollover_amount_minor) > 0)
    .reduce((sum, row) => sum + Number(row.rollover_amount_minor), 0)
  const negativeCarry = incomingRollovers.filter(row => Number(row.rollover_amount_minor) < 0)
    .reduce((sum, row) => sum + Number(row.rollover_amount_minor), 0)
  return {
    month,
    label: periodLabel(month),
    destination: nextPeriodKey(month),
    destinationLabel: periodLabel(nextPeriodKey(month)),
    isClosed: Boolean(period?.closed_at),
    closedAt: period?.closed_at || null,
    effectiveBudgets,
    rules,
    rollovers,
    incomingRollovers,
    lots: lots.filter(lot => lot.available_period === month || lot.origin_period === month ||
      (lot.remaining_minor > 0 && lot.available_period <= month && (!lot.expires_period || lot.expires_period >= month))),
    adjustments,
    totals: {
      baseMinor: effectiveBudgets.reduce((sum, row) => sum + Number(row.base_amount_minor || 0), 0),
      lotsMinor: effectiveBudgets.reduce((sum, row) => sum + Number(row.rollover_lots_minor || 0), 0),
      carryMinor: negativeCarry,
      incomingPositiveMinor: positiveCarry,
      adjustmentsMinor: effectiveBudgets.reduce((sum, row) => sum + Number(row.rollover_adjustments_minor || 0), 0),
      availableMinor: effectiveBudgets.reduce((sum, row) => sum + Number(row.available_amount_minor || 0), 0)
    }
  }
}

// Closes a budget month exactly once. Each category gets one rollover row keyed
// by (category, source_period) and an idempotency key; repeated closes skip
// categories that were already processed.
export async function closePeriod(month = todayISO().slice(0, 7)) {
  return runExclusive(async () => {
    if (!/^\d{4}-\d{2}$/.test(String(month || ''))) throw new Error('Choose a valid budget month to close.')
    const destination = nextPeriodKey(month)
    const { start, end } = periodBounds(month)
    return transaction(async () => {
      const budgets = await financeRepo.getBudgetsForMonth(month)
      if (!budgets.length) throw new Error(`No budgets are set for ${periodLabel(month)}. Add budgets before closing the month.`)
      const [transactions, rules, allLots, adjustments, incoming] = await Promise.all([
        financeRepo.getTransactionsInRange(start, end),
        rolloverRepo.listRules(),
        rolloverRepo.listLots({ includeDepleted: true }),
        rolloverRepo.listAdjustments({ periodKey: month, limit: 1000 }),
        rolloverRepo.listRollovers({ destinationPeriod: month, status: 'applied', limit: 2000 })
      ])
      const ruleByCategory = new Map(rules.map(rule => [rule.category, rule]))
      const createdRows = []
      const skipped = []
      let totalExpenses = 0
      const spentByCategory = new Map()
      for (const tx of transactions) {
        if (tx.type !== 'expense' || tx.voided_at) continue
        const amount = Number(tx.amount_minor) || 0
        totalExpenses += amount
        spentByCategory.set(tx.category, (spentByCategory.get(tx.category) || 0) + amount)
      }
      const lotRemaining = new Map(allLots.map(lot => [lot.id, Number(lot.remaining_minor) || 0]))

      for (const budget of budgets) {
        const category = budget.category
        const existing = await rolloverRepo.getRollover(category, month)
        if (existing) {
          skipped.push(existing)
          continue
        }
        const currency = normalizeCurrency(budget.currency || reportingCurrency())
        const baseMinor = budget.base_amount_minor !== null && budget.base_amount_minor !== undefined
          ? Number(budget.base_amount_minor)
          : Math.round((Number(budget.amount) || 0) * currencyFactor(currency))
        const rule = ruleByCategory.get(category) || null
        const adjustmentsMinor = adjustments
          .filter(row => row.category === category)
          .reduce((sum, row) => sum + (Number(row.amount_minor) || 0), 0)
        const overspendCarry = incoming
          .filter(row => row.category === category && Number(row.rollover_amount_minor) < 0)
          .reduce((sum, row) => sum + (Number(row.rollover_amount_minor) || 0), 0)
        const categoryLots = allLots
          .filter(lot => lot.category === category && (lotRemaining.get(lot.id) || 0) > 0)
          .map(lot => ({ ...lot, remaining_minor: lotRemaining.get(lot.id) }))
        const availability = rolloverAvailability({
          baseBudgetMinor: baseMinor,
          lots: categoryLots,
          overspendCarryMinor: overspendCarry,
          adjustmentsMinor,
          period: month
        })
        const spent = category === 'Overall' ? totalExpenses : (spentByCategory.get(category) || 0)
        const activeRule = rule && Number(rule.active) === 1 ? rule : null
        const calculation = computeRollover({
          budgetMinor: availability.availableMinor,
          spentMinor: spent,
          mode: activeRule?.mode || 'none',
          maxCarryMinor: activeRule?.max_carry_minor ?? null,
          maxOverspendMinor: activeRule?.max_overspend_minor ?? null
        })

        const consumed = consumeLotsForSpending({
          lots: categoryLots,
          baseBudgetMinor: baseMinor,
          adjustmentsMinor,
          spentMinor: spent,
          period: month
        })
        for (const update of consumed) {
          await rolloverRepo.updateLotRemaining(update.id, update.remaining_minor)
          lotRemaining.set(update.id, update.remaining_minor)
        }

        const idempotencyKey = `rollover:${month}:${category}`
        const rolloverId = await rolloverRepo.createRolloverRow({
          category,
          source_period: month,
          destination_period: destination,
          source_budget_id: budget.id,
          rule_id: activeRule?.id ?? null,
          rule_mode: calculation.mode,
          original_budget_minor: baseMinor,
          actual_spending_minor: spent,
          unused_minor: calculation.unusedMinor,
          overspend_minor: calculation.overspendMinor,
          rollover_amount_minor: calculation.rolloverMinor,
          capped: calculation.capped,
          idempotency_key: idempotencyKey
        })
        if (calculation.rolloverMinor > 0) {
          // Unused budget becomes a spendable lot in the next period; any older
          // lots for this category are folded into the new lot so nothing is
          // counted twice.
          const expiry = expiryPeriodFor(destination, activeRule?.expiry_periods ?? null)
          await rolloverRepo.createLot({
            category,
            origin_period: month,
            available_period: destination,
            rollover_id: rolloverId,
            amount_minor: calculation.rolloverMinor,
            remaining_minor: calculation.rolloverMinor,
            expires_period: expiry
          })
          for (const lot of categoryLots) {
            if (lot.available_period <= month && (lotRemaining.get(lot.id) || 0) > 0) {
              await rolloverRepo.updateLotRemaining(lot.id, 0)
              lotRemaining.set(lot.id, 0)
            }
          }
        }
        const row = await rolloverRepo.getRollover(category, month)
        createdRows.push(row)
      }

      const closedPeriod = await rolloverRepo.upsertClosedPeriod(month, periodLabel(month))
      await accountRepo.writeAudit('budget_period', closedPeriod.id, 'closed', periodLabel(month), {
        month, destination, created: createdRows.length, skipped: skipped.length
      })
      return {
        month,
        label: periodLabel(month),
        destination,
        destinationLabel: periodLabel(destination),
        closedAt: closedPeriod.closed_at,
        rows: createdRows,
        skipped,
        alreadyClosed: createdRows.length === 0 && skipped.length > 0
      }
    }).then(result => {
      uiRef().notify(result.alreadyClosed ? `${result.label} was already closed` : `${result.label} closed`, 'info')
      uiRef().bump()
      return result
    })
  })
}

export async function applyRolloverAdjustment(form = {}) {
  return runExclusive(async () => {
    const category = String(form.category || '').trim()
    if (!category) throw new Error('Choose a budget category.')
    const periodKey = String(form.period_key || '').trim()
    if (!/^\d{4}-\d{2}$/.test(periodKey)) throw new Error('Choose a valid budget month.')
    const currency = reportingCurrency()
    const factor = currencyFactor(currency)
    const raw = String(form.amount ?? '').trim()
    const amount = typeof form.amount === 'number' ? Math.round(form.amount * factor) : parseMoney(raw, currency)
    if (!Number.isFinite(amount) || amount === 0) throw new Error('Enter a non-zero adjustment amount.')
    const id = await rolloverRepo.createAdjustment({
      category,
      period_key: periodKey,
      amount_minor: amount,
      reason: String(form.reason || '').trim().slice(0, 160)
    })
    await accountRepo.writeAudit('rollover_adjustment', id, 'created', category, {
      period_key: periodKey, amount_minor: amount, currency, reason: form.reason || ''
    })
    uiRef().notify('Budget adjustment added')
    uiRef().bump()
    return { id, category, period_key: periodKey, amount_minor: amount, reason: String(form.reason || '').trim() }
  })
}

export async function deleteRolloverAdjustment(id) {
  return runExclusive(async () => {
    await rolloverRepo.deleteAdjustmentRow(id)
    await accountRepo.writeAudit('rollover_adjustment', id, 'deleted', 'Budget adjustment removed')
    uiRef().notify('Budget adjustment removed', 'info')
    uiRef().bump()
  })
}

export { ROLLOVER_MODES }
