import { runExclusive, transaction } from 'src/database/connection'
import * as subRepo from 'src/database/repositories/subscriptionRepository'
import * as accountRepo from 'src/database/repositories/accountRepository'
import * as financeRepo from 'src/database/repositories/financeRepository'
import { piniaInstance } from 'src/stores'
import { useUiStore } from 'src/stores/ui'
import { addDays, addMonths, isValidISO, todayISO } from 'src/utils/dates'
import { EXPENSE_CATEGORIES } from 'src/utils/budgetCategories'
import { annualizeMinor, formatMoney, monthlyEquivalentMinor, normalizeCurrency, parseMoney } from 'src/utils/money'
import { FINANCE_FREQUENCIES, FINANCE_FREQUENCY_VALUES, generateOccurrences, nextOccurrence } from 'src/utils/financeRecurrence'
import { cancelRecord, scheduleNotification } from 'src/services/NotificationService'

export const SUBSCRIPTION_FREQUENCIES = FINANCE_FREQUENCIES
const HORIZON_MONTHS = 12

function uiRef() { return useUiStore(piniaInstance) }

export async function listSubscriptions(options = {}) {
  return subRepo.listSubscriptions(options)
}

export async function getSubscription(id) {
  return subRepo.getSubscription(id)
}

async function materializeOccurrences(sub) {
  if (!sub || sub.status !== 'active' || !isValidISO(sub.next_billing_date)) return 0
  const anchor = sub.next_billing_date
  const dates = generateOccurrences(anchor, sub.billing_frequency, anchor, addMonths(todayISO(), HORIZON_MONTHS), {
    intervalCount: sub.interval_count || 1,
    intervalUnit: sub.interval_unit || 'month',
    limit: 400
  })
  for (const date of dates) {
    await subRepo.upsertOccurrence(sub.id, date, Number(sub.amount_minor || 0), 'upcoming')
  }
  return dates.length
}

export async function generateSubscriptionOccurrences() {
  return runExclusive(async () => {
    const subs = await subRepo.listSubscriptions()
    let total = 0
    for (const sub of subs) total += await materializeOccurrences(sub)
    return total
  })
}

function validateSchedule(form) {
  const frequency = FINANCE_FREQUENCY_VALUES.includes(form.billing_frequency) ? form.billing_frequency : 'monthly'
  const intervalCount = Math.max(1, Number(form.interval_count) || 1)
  const intervalUnit = ['day', 'week', 'month', 'year'].includes(form.interval_unit) ? form.interval_unit : 'month'
  return { frequency, intervalCount, intervalUnit }
}

export async function saveSubscription(form = {}, { id = null } = {}) {
  return runExclusive(async () => {
    const name = String(form.name || '').trim()
    if (!name) throw new Error('Subscription name is required.')
    let account = null
    if (form.account_id) {
      account = await accountRepo.getAccount(Number(form.account_id))
      if (!account) throw new Error('Linked account not found.')
    }
    const currency = normalizeCurrency(form.currency || account?.currency || 'PHP')
    if (account && account.currency !== currency) throw new Error('Linked account must use the subscription currency.')
    const amount = parseMoney(form.amount, currency)
    if (!Number.isFinite(amount) || amount <= 0) throw new Error('Enter an amount greater than zero.')
    const { frequency, intervalCount, intervalUnit } = validateSchedule(form)
    const category = EXPENSE_CATEGORIES.includes(form.category) ? form.category : 'Bills'
    const trialStart = form.trial_start_date && isValidISO(form.trial_start_date) ? form.trial_start_date : null
    const trialEnd = form.trial_end_date && isValidISO(form.trial_end_date) ? form.trial_end_date : null
    if (trialStart && trialEnd && trialEnd < trialStart) throw new Error('Trial end must be after the trial start.')
    let nextBilling = form.next_billing_date || trialEnd || null
    if (!isValidISO(nextBilling)) throw new Error('Choose a valid next billing date.')
    if (trialEnd && trialEnd > nextBilling && !form.next_billing_date) nextBilling = trialEnd
    const existing = id ? await subRepo.getSubscription(id) : null
    if (id && !existing) throw new Error('Subscription not found.')

    const payload = {
      name,
      provider: String(form.provider || '').trim(),
      category,
      plan_name: String(form.plan_name || '').trim(),
      amount_minor: amount,
      currency,
      billing_frequency: frequency,
      interval_count: intervalCount,
      interval_unit: intervalUnit,
      next_billing_date: nextBilling,
      payment_method: String(form.payment_method || '').trim(),
      account_id: account?.id ?? null,
      trial_start_date: trialStart,
      trial_end_date: trialEnd,
      auto_renew: form.auto_renew === false || Number(form.auto_renew) === 0 ? 0 : 1,
      status: ['active', 'paused', 'cancelled'].includes(form.status) ? form.status : (existing?.status || 'active'),
      reminder_days: Math.max(0, Math.min(30, Number(form.reminder_days ?? 3) || 0)),
      notes: String(form.notes || '').trim()
    }

    let subId = id
    if (existing) {
      await subRepo.updateSubscription(id, payload)
      const scheduleChanged = existing.billing_frequency !== frequency || existing.interval_count !== intervalCount ||
        existing.interval_unit !== intervalUnit || existing.next_billing_date !== nextBilling
      if (scheduleChanged) await subRepo.deleteUpcomingOccurrences(id)
      if (Number(existing.amount_minor) !== amount || existing.currency !== currency) {
        const today = todayISO()
        if (trialEnd && trialEnd > nextBilling) nextBilling = trialEnd
        await subRepo.addPriceHistory({
          subscription_id: id,
          old_amount_minor: Number(existing.amount_minor),
          new_amount_minor: amount,
          currency,
          effective_date: today,
          reason: String(form.price_change_reason || 'Price update').trim()
        })
      }
    } else {
      subId = await subRepo.createSubscription({ ...payload, status: form.status || 'active' })
      await subRepo.addPriceHistory({
        subscription_id: subId,
        old_amount_minor: null,
        new_amount_minor: amount,
        currency,
        effective_date: nextBilling,
        reason: 'Initial price'
      })
    }
    await accountRepo.writeAudit('subscription', subId, existing ? 'updated' : 'created', name, {
      amount_minor: amount, currency, frequency
    })
    const sub = await subRepo.getSubscription(subId)
    if (sub.status === 'active') await materializeOccurrences(sub)
    try { await syncSubscriptionReminder(sub) } catch (error) {
      console.warn('[Dawn Planner] Subscription reminder could not be scheduled:', error?.message || error)
    }
    uiRef().notify(existing ? 'Subscription updated' : 'Subscription added')
    uiRef().bump()
    return subRepo.getSubscription(subId)
  })
}

export async function pauseSubscription(id) {
  return runExclusive(async () => {
    const sub = await subRepo.getSubscription(id)
    if (!sub) throw new Error('Subscription not found.')
    if (sub.status !== 'active') throw new Error('Only active subscriptions can be paused.')
    await subRepo.updateSubscription(id, { status: 'paused', paused_at: new Date().toISOString() })
    await subRepo.deleteUpcomingOccurrences(id)
    const updated = await subRepo.getSubscription(id)
    try { await cancelRecord('subscription', id) } catch { /* best effort */ }
    await accountRepo.writeAudit('subscription', id, 'paused', sub.name)
    uiRef().notify('Subscription paused', 'info')
    uiRef().bump()
    return updated
  })
}

export async function resumeSubscription(id) {
  return runExclusive(async () => {
    const sub = await subRepo.getSubscription(id)
    if (!sub) throw new Error('Subscription not found.')
    if (sub.status !== 'paused') throw new Error('Only paused subscriptions can be resumed.')
    const today = todayISO()
    let next = sub.next_billing_date
    if (!isValidISO(next) || next < today) {
      next = nextOccurrence(isValidISO(next) ? next : today, sub.billing_frequency, today, {
        intervalCount: sub.interval_count || 1, intervalUnit: sub.interval_unit || 'month', inclusive: true
      })
    }
    await subRepo.updateSubscription(id, { status: 'active', paused_at: null, next_billing_date: next })
    const updated = await subRepo.getSubscription(id)
    await materializeOccurrences(updated)
    try { await syncSubscriptionReminder(updated) } catch { /* best effort */ }
    await accountRepo.writeAudit('subscription', id, 'resumed', sub.name)
    uiRef().notify('Subscription resumed')
    uiRef().bump()
    return subRepo.getSubscription(id)
  })
}

// Cancels tracking in Dawn Planner only. Nothing is sent to the provider.
export async function cancelSubscription(id) {
  return runExclusive(async () => {
    const sub = await subRepo.getSubscription(id)
    if (!sub) throw new Error('Subscription not found.')
    if (sub.status === 'cancelled') return sub
    await subRepo.updateSubscription(id, { status: 'cancelled', cancelled_at: new Date().toISOString() })
    await subRepo.deleteUpcomingOccurrences(id)
    const updated = await subRepo.getSubscription(id)
    try { await cancelRecord('subscription', id) } catch { /* best effort */ }
    await accountRepo.writeAudit('subscription', id, 'cancelled', sub.name)
    uiRef().notify('Subscription cancelled in Dawn Planner only', 'info', 3600)
    uiRef().bump()
    return updated
  })
}

export async function reactivateSubscription(id) {
  return runExclusive(async () => {
    const sub = await subRepo.getSubscription(id)
    if (!sub) throw new Error('Subscription not found.')
    if (sub.status !== 'cancelled') throw new Error('Only cancelled subscriptions can be reactivated.')
    const today = todayISO()
    let next = sub.next_billing_date
    if (!isValidISO(next) || next < today) {
      next = nextOccurrence(isValidISO(next) ? next : today, sub.billing_frequency, today, {
        intervalCount: sub.interval_count || 1, intervalUnit: sub.interval_unit || 'month', inclusive: true
      })
    }
    await subRepo.updateSubscription(id, { status: 'active', cancelled_at: null, next_billing_date: next })
    const updated = await subRepo.getSubscription(id)
    await materializeOccurrences(updated)
    try { await syncSubscriptionReminder(updated) } catch { /* best effort */ }
    await accountRepo.writeAudit('subscription', id, 'reactivated', sub.name)
    uiRef().notify('Subscription reactivated')
    uiRef().bump()
    return subRepo.getSubscription(id)
  })
}

export async function deleteSubscriptionById(id) {
  return runExclusive(async () => {
    const sub = await subRepo.getSubscription(id)
    if (!sub) return
    const charges = await subRepo.countCharges(id)
    if (charges > 0) throw new Error('This subscription has payment history. Cancel it instead of deleting.')
    try { await cancelRecord('subscription', id) } catch { /* best effort */ }
    await subRepo.deleteSubscriptionRow(id)
    await accountRepo.writeAudit('subscription', id, 'deleted', sub.name)
    uiRef().notify('Subscription deleted', 'info')
    uiRef().bump()
  })
}

export async function listSubscriptionPriceHistory(subscriptionId) {
  return subRepo.listPriceHistory(subscriptionId)
}

export async function listSubscriptionOccurrences(options = {}) {
  return subRepo.listOccurrences(options)
}

export async function recordSubscriptionCharge(subscriptionId, options = {}) {
  return runExclusive(async () => {
    const sub = await subRepo.getSubscription(subscriptionId)
    if (!sub) throw new Error('Subscription not found.')
    if (sub.status !== 'active') throw new Error('Only active subscriptions can be charged.')
    const occurrenceDate = options.occurrence_date || sub.next_billing_date
    if (!isValidISO(occurrenceDate)) throw new Error('Choose a valid billing date.')
    const chargeDate = options.date || occurrenceDate
    if (!isValidISO(chargeDate)) throw new Error('Choose a valid charge date.')
    const currency = normalizeCurrency(sub.currency)
    const amount = options.amount === undefined || options.amount === null || options.amount === ''
      ? Number(sub.amount_minor)
      : parseMoney(options.amount, currency)
    if (!Number.isFinite(amount) || amount <= 0) throw new Error('Enter an amount greater than zero.')
    let account = null
    const accountId = options.account_id !== undefined ? options.account_id : sub.account_id
    if (accountId) {
      account = await accountRepo.getAccount(Number(accountId), chargeDate)
      if (!account) throw new Error('Account not found.')
      if (account.currency !== currency) throw new Error('Choose an account in the subscription currency.')
      if (!Number(account.overdraft_allowed)) {
        const available = await accountRepo.getAccountBalance(account.id, chargeDate)
        if (available < amount) throw new Error(`Insufficient balance in ${account.name}.`)
      }
    }
    const category = EXPENSE_CATEGORIES.includes(options.category) ? options.category : (sub.category || 'Bills')

    await transaction(async () => {
      const occurrence = await subRepo.upsertOccurrence(subscriptionId, occurrenceDate, amount, 'upcoming')
      if (occurrence.status === 'charged' || occurrence.transaction_id) {
        throw new Error('This subscription billing date is already recorded.')
      }
      let txId = null
      if (account) {
        txId = await financeRepo.createTransaction({
          type: 'expense',
          amount_minor: amount,
          currency,
          account_id: account.id,
          source_type: 'subscription_charge',
          source_id: occurrence.id,
          category,
          note: `Subscription: ${sub.name}${sub.plan_name ? ` · ${sub.plan_name}` : ''}`.slice(0, 160),
          transaction_date: chargeDate,
          idempotency_key: `subcharge:${occurrence.id}`
        })
      }
      await subRepo.updateOccurrence(occurrence.id, {
        status: 'charged', transaction_id: txId, charged_at: new Date().toISOString()
      })
      const anchor = occurrenceDate
      let next = nextOccurrence(anchor, sub.billing_frequency, occurrenceDate, {
        intervalCount: sub.interval_count || 1, intervalUnit: sub.interval_unit || 'month'
      })
      let guard = 0
      while (next && guard < 400) {
        const row = await subRepo.getOccurrenceByDate(subscriptionId, next)
        if (!row || row.status !== 'charged') break
        next = nextOccurrence(anchor, sub.billing_frequency, next, {
          intervalCount: sub.interval_count || 1, intervalUnit: sub.interval_unit || 'month'
        })
        guard += 1
      }
      if (next && next > sub.next_billing_date) {
        await subRepo.updateSubscription(subscriptionId, { next_billing_date: next })
      }
      await accountRepo.writeAudit('subscription_charge', occurrence.id, 'created', sub.name, {
        amount_minor: amount, currency, account_id: account?.id ?? null
      })
    })

    const updated = await subRepo.getSubscription(subscriptionId)
    await materializeOccurrences(updated)
    try { await syncSubscriptionReminder(updated) } catch { /* best effort */ }
    uiRef().notify(`${sub.name} charge recorded`)
    uiRef().bump()
    return updated
  })
}

export async function voidSubscriptionCharge(occurrenceId) {
  return runExclusive(async () => {
    const occurrence = await subRepo.getOccurrence(occurrenceId)
    if (!occurrence) throw new Error('Subscription charge not found.')
    if (occurrence.status !== 'charged') throw new Error('This charge is already reversed.')
    await transaction(async () => {
      const now = new Date().toISOString()
      if (occurrence.transaction_id) {
        await financeRepo.updateTransaction(occurrence.transaction_id, { voided_at: now })
      }
      await subRepo.updateOccurrence(occurrenceId, {
        status: 'upcoming', transaction_id: null, charged_at: null
      })
      const sub = await subRepo.getSubscription(occurrence.subscription_id)
      if (sub && occurrence.occurrence_date < sub.next_billing_date) {
        await subRepo.updateSubscription(sub.id, { next_billing_date: occurrence.occurrence_date })
      }
      await accountRepo.writeAudit('subscription_charge', occurrenceId, 'voided', `Subscription charge reversed`, {
        occurrence_date: occurrence.occurrence_date
      })
    })
    const updated = await subRepo.getOccurrence(occurrenceId)
    const sub = await subRepo.getSubscription(occurrence.subscription_id)
    if (sub) await materializeOccurrences(sub)
    uiRef().notify('Subscription charge reversed', 'info')
    uiRef().bump()
    return updated
  })
}

export async function syncSubscriptionReminder(sub) {
  if (!sub) return null
  if (sub.status !== 'active' || !isValidISO(sub.next_billing_date)) {
    await cancelRecord('subscription', sub.id)
    return null
  }
  const remind = addDays(sub.next_billing_date, -Math.max(0, Number(sub.reminder_days) || 0))
  if (remind < todayISO()) {
    await cancelRecord('subscription', sub.id)
    return null
  }
  const trialNotice = sub.trial_end_date && sub.trial_end_date >= todayISO() ? ' Free trial ends.' : ''
  return scheduleNotification({
    module: 'subscription',
    recordId: sub.id,
    title: `Subscription renewal: ${sub.name}`,
    body: `${formatMoney(sub.amount_minor, sub.currency)} renews ${sub.next_billing_date}.${trialNotice}${sub.auto_renew ? '' : ' Auto-renewal is off.'}`,
    at: `${remind}T09:00`,
    repeatRule: 'none',
    requestPermission: false
  })
}

export async function syncSubscriptionReminders() {
  const subs = await subRepo.listSubscriptions()
  let scheduled = 0
  for (const sub of subs) {
    try {
      const result = await syncSubscriptionReminder(sub)
      if (result) scheduled += 1
    } catch (error) {
      console.warn('[Dawn Planner] Subscription reminder sync failed:', error?.message || error)
    }
  }
  return scheduled
}

export async function getSubscriptionDashboard(today = todayISO()) {
  const subs = await subRepo.listAllSubscriptions()
  const active = subs.filter(sub => sub.status === 'active')
  let monthlyTotalMinor = 0
  let annualTotalMinor = 0
  const byProvider = new Map()
  const byCategory = new Map()
  let mostExpensive = null
  for (const sub of active) {
    const annual = annualizeMinor(sub.amount_minor, sub.billing_frequency, sub.interval_count, sub.interval_unit)
    const monthly = monthlyEquivalentMinor(sub.amount_minor, sub.billing_frequency, sub.interval_count, sub.interval_unit)
    annualTotalMinor += annual
    // Sum monthly equivalents for a consistent per-subscription view in the card.
    monthlyTotalMinor += monthly
    const providerKey = sub.provider || 'Other'
    byProvider.set(providerKey, (byProvider.get(providerKey) || 0) + annual)
    byCategory.set(sub.category || 'Other', (byCategory.get(sub.category || 'Other') || 0) + annual)
    if (!mostExpensive || monthly > mostExpensive.monthlyMinor) {
      mostExpensive = { id: sub.id, name: sub.name, monthlyMinor: monthly, annualMinor: annual }
    }
  }
  const horizonEnd = addMonths(today, 1)
  const occurrences = await subRepo.listOccurrences({ from: today, to: addMonths(today, 3), limit: 500 })
  const upcoming = occurrences.filter(item => item.status === 'upcoming' && item.occurrence_date >= today && item.occurrence_date <= addMonths(today, 2))
  const renewalsThisMonth = occurrences.filter(item => item.status === 'upcoming' && item.occurrence_date >= today && item.occurrence_date <= horizonEnd)
  const trialsEndingSoon = active.filter(sub => sub.trial_end_date && sub.trial_end_date >= today && sub.trial_end_date <= addDays(today, 14))
  const priceIncreases = []
  for (const sub of subs) {
    const history = await subRepo.listPriceHistory(sub.id)
    const increases = history.filter(row => row.old_amount_minor !== null && Number(row.new_amount_minor) > Number(row.old_amount_minor))
    if (increases.length) {
      priceIncreases.push({
        subscription_id: sub.id,
        name: sub.name,
        currency: sub.currency,
        latest_increase_minor: Number(increases[0].new_amount_minor) - Number(increases[0].old_amount_minor),
        history: increases
      })
    }
  }
  return {
    subscriptions: subs,
    active,
    paused: subs.filter(sub => sub.status === 'paused'),
    cancelled: subs.filter(sub => sub.status === 'cancelled'),
    monthlyTotalMinor: monthlyTotalMinor,
    annualTotalMinor,
    mostExpensive,
    byProvider: [...byProvider.entries()].map(([provider, annual_minor]) => ({ provider, annual_minor })).sort((a, b) => b.annual_minor - a.annual_minor),
    byCategory: [...byCategory.entries()].map(([category, annual_minor]) => ({ category, annual_minor })).sort((a, b) => b.annual_minor - a.annual_minor),
    upcoming,
    renewalsThisMonth,
    trialsEndingSoon,
    priceIncreases
  }
}
