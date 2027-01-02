// Pure budget intelligence analytics and deterministic question answering.
// Every figure comes from recorded transactions, budgets or existing budget
// engine output. No database or network access here.
import { formatCurrency, roundMoney } from '../format.js'
import { addDays, monthKey, shiftMonth, todayISO } from '../dates.js'
import { analyzeSpending, categorySummaries, daysInMonth, forecastMonth, upcomingBills } from '../budgetEngine.js'

function num(value) {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

function money(value, currency = 'PHP', locale = 'en-PH') {
  return formatCurrency(num(value), currency, locale)
}

function transactionAmount(tx) {
  if (Number.isFinite(Number(tx?.amount_minor)) && Number(tx.amount_minor) !== 0 && tx.amount_minor !== null) {
    const currency = tx.currency || 'PHP'
    const zeroDecimal = ['JPY', 'KRW', 'VND'].includes(String(currency).toUpperCase())
    return num(tx.amount_minor) / (zeroDecimal ? 1 : 100)
  }
  return num(tx?.amount)
}

function mean(values = []) {
  if (!values.length) return 0
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

function stdDev(values = []) {
  if (values.length < 2) return 0
  const avg = mean(values)
  const variance = values.reduce((sum, value) => sum + (value - avg) ** 2, 0) / values.length
  return Math.sqrt(variance)
}

// Detects unusual activity for review. Findings are never fraud accusations.
export function detectBudgetAnomalies({
  transactions = [],
  budgets = [],
  bills = [],
  month,
  today = todayISO(),
  currency = 'PHP',
  locale = 'en-PH'
} = {}) {
  const activeMonth = month || monthKey(today)
  const expenses = transactions.filter(tx => tx.type === 'expense')
  const findings = []

  // 1. Category spikes compared with the previous month.
  const analysis = analyzeSpending({ transactions, month: activeMonth, today })
  for (const item of analysis.unusual || []) {
    findings.push({
      id: `category_spike:${activeMonth}:${item.category}`,
      type: 'category_spike',
      severity: item.changePercent !== null && item.changePercent >= 50 ? 'high' : 'medium',
      title: `${item.category} spending is higher than your recent average`,
      detail: `${money(item.amount, currency, locale)} spent in ${activeMonth}, versus a ${money(item.trailingAverage, currency, locale)} trailing average across earlier months (${item.changePercent === null ? 'no previous month' : `${item.changePercent > 0 ? '+' : ''}${item.changePercent}% vs last month`}).`,
      evidence: {
        category: item.category,
        month: activeMonth,
        amount: item.amount,
        trailingAverage: item.trailingAverage,
        previousAmount: item.previousAmount,
        changePercent: item.changePercent
      },
      transaction_ids: expenses
        .filter(tx => tx.category === item.category && monthKey(tx.transaction_date) === activeMonth)
        .map(tx => tx.id)
        .slice(0, 20)
    })
  }

  // 2. Individual expenses unusually large compared with recorded history.
  const lookbackStart = addDays(`${activeMonth}-01`, -90)
  const history = expenses.filter(tx => tx.transaction_date >= lookbackStart && tx.transaction_date <= today)
  const amounts = history.map(transactionAmount).filter(amount => amount > 0)
  if (amounts.length >= 5) {
    const avg = mean(amounts)
    const deviation = stdDev(amounts)
    const threshold = avg + 2 * deviation
    const monthExpenses = expenses.filter(tx => monthKey(tx.transaction_date) === activeMonth)
    for (const tx of monthExpenses) {
      const amount = transactionAmount(tx)
      if (amount > threshold && deviation > 0 && amount > avg * 1.8) {
        findings.push({
          id: `large_expense:${tx.id}`,
          type: 'large_expense',
          severity: 'medium',
          title: `Unusually large expense: ${tx.category || 'Other'}`,
          detail: `${money(amount, currency, locale)} on ${tx.transaction_date}${tx.note ? ` (${tx.note})` : ''} is above your recent typical expense of ${money(avg, currency, locale)} (threshold ${money(threshold, currency, locale)}). Please review whether it was expected.`,
          evidence: {
            transaction_id: tx.id,
            amount,
            category: tx.category || 'Other',
            date: tx.transaction_date,
            note: tx.note || '',
            averageExpense: roundMoney(avg),
            threshold: roundMoney(threshold),
            sampleSize: amounts.length
          },
          transaction_ids: [tx.id]
        })
      }
    }
  }

  // 3. Duplicate-looking transactions: same amount, category and note within 2 days.
  const recentExpenses = expenses.filter(tx => tx.transaction_date <= today)
  const duplicateGroups = new Map()
  for (const tx of recentExpenses) {
    const key = `${transactionAmount(tx).toFixed(2)}|${String(tx.category || '').toLowerCase()}|${String(tx.note || '').trim().toLowerCase()}`
    if (!duplicateGroups.has(key)) duplicateGroups.set(key, [])
    duplicateGroups.get(key).push(tx)
  }
  const flaggedDuplicateIds = new Set()
  for (const group of duplicateGroups.values()) {
    if (group.length < 2) continue
    const sorted = [...group].sort((a, b) => String(a.transaction_date).localeCompare(String(b.transaction_date)) || Number(a.id) - Number(b.id))
    for (let index = 1; index < sorted.length; index += 1) {
      const previous = sorted[index - 1]
      const current = sorted[index]
      const dayGap = Math.abs(new Date(`${current.transaction_date}T12:00:00`) - new Date(`${previous.transaction_date}T12:00:00`)) / 86400000
      if (dayGap > 2) continue
      const pairKey = `${previous.id}:${current.id}`
      if (flaggedDuplicateIds.has(pairKey)) continue
      flaggedDuplicateIds.add(pairKey)
      findings.push({
        id: `possible_duplicate:${previous.id}:${current.id}`,
        type: 'possible_duplicate',
        severity: 'low',
        title: 'Possible duplicate expense',
        detail: `${money(transactionAmount(current), currency, locale)} for ${current.category || 'Other'} appears on ${previous.transaction_date} and ${current.transaction_date} with the same note. This may be legitimate — please review.`,
        evidence: {
          transaction_ids: [previous.id, current.id],
          amount: transactionAmount(current),
          category: current.category || 'Other',
          dates: [previous.transaction_date, current.transaction_date],
          note: current.note || ''
        },
        transaction_ids: [previous.id, current.id]
      })
    }
  }

  // 4. Recurring-looking charge that is not marked as recurring.
  const recurringGroups = new Map()
  for (const tx of expenses) {
    if (Number(tx.is_recurring) === 1) continue
    const key = `${transactionAmount(tx).toFixed(2)}|${String(tx.category || '').toLowerCase()}|${String(tx.note || '').trim().toLowerCase()}`
    if (!recurringGroups.has(key)) recurringGroups.set(key, [])
    recurringGroups.get(key).push(tx)
  }
  for (const group of recurringGroups.values()) {
    const months = new Set(group.map(tx => monthKey(tx.transaction_date)).filter(Boolean))
    if (months.size >= 3) {
      const latest = [...group].sort((a, b) => String(b.transaction_date).localeCompare(String(a.transaction_date)))[0]
      findings.push({
        id: `recurring_pattern:${latest.category}:${transactionAmount(latest).toFixed(2)}`,
        type: 'possible_recurring',
        severity: 'low',
        title: 'Repeated charge across months',
        detail: `${latest.note || latest.category || 'This expense'} (${money(transactionAmount(latest), currency, locale)}) appears in ${months.size} different months but is not marked as recurring.`,
        evidence: {
          category: latest.category || 'Other',
          note: latest.note || '',
          amount: transactionAmount(latest),
          months: [...months].sort()
        },
        transaction_ids: group.map(tx => tx.id).slice(0, 12)
      })
    }
  }

  // 5. Categories approaching or over budget, with a simple projected month-end figure.
  const limits = new Map()
  for (const budget of budgets.filter(item => item.month === activeMonth)) {
    if (budget.category === 'Overall') continue
    limits.set(budget.category, num(budget.amount))
  }
  const daysElapsed = Math.max(1, Number(String(today).slice(8, 10)) || 1)
  const totalDays = daysInMonth(activeMonth)
  for (const [category, limit] of limits.entries()) {
    if (limit <= 0) continue
    const spent = expenses
      .filter(tx => tx.category === category && monthKey(tx.transaction_date) === activeMonth)
      .reduce((sum, tx) => sum + transactionAmount(tx), 0)
    if (spent <= 0) continue
    const utilization = (spent / limit) * 100
    const projected = activeMonth === monthKey(today) ? roundMoney(spent / daysElapsed * totalDays) : roundMoney(spent)
    if (utilization >= 80 || (utilization >= 60 && projected > limit)) {
      findings.push({
        id: `budget_risk:${activeMonth}:${category}`,
        type: 'budget_risk',
        severity: utilization >= 100 ? 'high' : utilization >= 85 ? 'medium' : 'low',
        title: utilization >= 100 ? `${category} budget exceeded` : `${category} budget is at ${Math.round(utilization)}%`,
        detail: `${money(spent, currency, locale)} of your ${money(limit, currency, locale)} ${category} budget is used.${activeMonth === monthKey(today) && utilization < 100 ? ` At the current pace, projected spending is about ${money(projected, currency, locale)} by month end (estimate).` : ''}`,
        evidence: {
          category, month: activeMonth, spent: roundMoney(spent), budget: limit,
          utilization: roundMoney(utilization), projectedSpend: projected, isEstimate: activeMonth === monthKey(today)
        },
        transaction_ids: expenses.filter(tx => tx.category === category && monthKey(tx.transaction_date) === activeMonth).map(tx => tx.id).slice(0, 20)
      })
    }
  }

  return findings.sort((a, b) => ['high', 'medium', 'low'].indexOf(b.severity) - ['high', 'medium', 'low'].indexOf(a.severity))
}

// Deterministic answers for common budget questions. Returns null when the
// question needs a general AI response using the grounded context.
export function answerBudgetQuestionLocally(question, data = {}) {
  const text = String(question || '').toLowerCase()
  const month = data.month || monthKey(todayISO())
  const currency = data.currency || 'PHP'
  const locale = data.locale || 'en-PH'
  const transactions = data.transactions || []
  const budgets = data.budgets || []
  const bills = data.bills || []
  const profile = data.profile || null
  const today = data.today || todayISO()
  const analysis = data.analysis || analyzeSpending({ transactions, month, today })
  const summary = data.budgetSummary || categorySummaries({ month, budgets, transactions })
  const forecast = data.forecast || forecastMonth({ transactions, month, today, budgets, bills, profile })
  const moneyFmt = value => money(value, currency, locale)

  const categoryMatch = summary.categories.find(item => text.includes(String(item.category).toLowerCase()))
  if (categoryMatch && /(how much|spent|spend|budget|remain|left|leftover)/.test(text)) {
    return {
      text: `${categoryMatch.category}: you spent ${moneyFmt(categoryMatch.spent)} of a ${moneyFmt(categoryMatch.budget)} budget for ${month}. ${categoryMatch.budget > 0 ? `${categoryMatch.remaining >= 0 ? `${moneyFmt(categoryMatch.remaining)} remains` : `You are ${moneyFmt(Math.abs(categoryMatch.remaining))} over budget`} (${categoryMatch.utilization}% used).` : 'No budget is set for this category.'}`,
      basis: 'recorded transactions and budgets',
      grounded: true
    }
  }

  if (/(how much|what).*(spend|spent|expenses?)|total spending|this month.*spend/.test(text)) {
    return {
      text: `You recorded ${moneyFmt(analysis.expenses)} in expenses for ${month} across ${analysis.transactionCount} transaction${analysis.transactionCount === 1 ? '' : 's'}. ${analysis.previousMonth.total > 0 ? `That is ${moneyFmt(Math.abs(analysis.previousMonth.changeAmount))} ${analysis.previousMonth.changeAmount >= 0 ? 'more' : 'less'} than ${analysis.previousMonth.month}.` : ''}`.trim(),
      basis: 'recorded transactions',
      grounded: true
    }
  }

  if (/(which|what).*(category).*(most|highest|biggest|consumes)|largest expense/.test(text)) {
    const top = analysis.topCategories?.[0]
    return {
      text: top
        ? `${top.category} is your highest spending category for ${month} at ${moneyFmt(top.amount)} (${top.share}% of recorded expenses).`
        : `There are no recorded expenses for ${month} yet, so there is no highest category.`,
      basis: 'recorded transactions',
      grounded: true
    }
  }

  if (/(money|budget).*(left|remain)|remaining budget|end of.*month/.test(text)) {
    const remaining = summary.remaining
    const riskPart = forecast.isProjection
      ? ` Projected month-end spending is about ${moneyFmt(forecast.projectedSpending)} (estimate; ${forecast.confidence?.label || 'confidence unavailable'}), leaving approximately ${moneyFmt(forecast.expectedRemaining)} of budget.`
      : ''
    return {
      text: `For ${month}, ${moneyFmt(summary.totalBudget)} is budgeted and ${moneyFmt(summary.totalSpent)} has been recorded as spent, leaving ${moneyFmt(remaining)}.${riskPart} Actual records and estimates are labeled separately.`,
      basis: 'recorded budgets, transactions and forecast',
      grounded: true
    }
  }

  if (/can i afford|savings target|savings goal/.test(text)) {
    const target = num(profile?.savings_target)
    const saved = num(profile?.existing_savings)
    const remaining = Math.max(0, target - saved)
    if (target <= 0) {
      return { text: 'No monthly savings target is set in your finance profile yet.', basis: 'finance profile', grounded: true }
    }
    const afterProjected = forecast.hasBudget
      ? forecast.budgetLimit - forecast.projectedSpending
      : analysis.income - forecast.projectedSpending
    return {
      text: `Your savings target is ${moneyFmt(target)} and ${moneyFmt(saved)} is recorded as existing savings (${moneyFmt(remaining)} remaining). For ${month}, ${forecast.hasBudget ? 'projected remaining budget' : 'projected income minus spending'} is about ${moneyFmt(afterProjected)} (estimate based on ${forecast.confidence?.label || 'limited data'}).`,
      basis: 'finance profile and forecast',
      grounded: true
    }
  }

  if (/why.*(exceed|over budget|overbudget)/.test(text)) {
    const over = summary.categories.filter(item => item.remaining < 0).sort((a, b) => a.remaining - b.remaining)
    return {
      text: over.length
        ? `You are over budget in: ${over.map(item => `${item.category} by ${moneyFmt(Math.abs(item.remaining))}`).join(', ')}. Recorded spending in those categories totals ${moneyFmt(over.reduce((sum, item) => sum + item.spent, 0))}.`
        : `No category is over budget for ${month} based on recorded transactions.`,
      basis: 'recorded budgets and transactions',
      grounded: true
    }
  }

  return null
}

export function buildBudgetFactsForAi(data = {}) {
  const month = data.month || monthKey(todayISO())
  const today = data.today || todayISO()
  const transactions = data.transactions || []
  const budgets = data.budgets || []
  const bills = data.bills || []
  const profile = data.profile || null
  const analysis = data.analysis || analyzeSpending({ transactions, month, today })
  const summary = data.budgetSummary || categorySummaries({ month, budgets, transactions })
  const forecast = data.forecast || forecastMonth({ transactions, month, today, budgets, bills, profile })
  const anomalies = detectBudgetAnomalies({ transactions, budgets, bills, month, today, currency: data.currency, locale: data.locale })
  return {
    month,
    today,
    currency: data.currency || 'PHP',
    actuals: {
      income: analysis.income,
      expenses: analysis.expenses,
      balance: analysis.balance,
      transactionCount: analysis.transactionCount,
      previousMonth: analysis.previousMonth,
      topCategories: (analysis.topCategories || []).slice(0, 8),
      budgets: summary.categories.map(item => ({
        category: item.category, budget: item.budget, spent: item.spent, remaining: item.remaining, utilization: item.utilization
      })),
      totalBudget: summary.totalBudget,
      remainingBudget: summary.remaining,
      upcomingBills: upcomingBills({ bills, today, days: 14 }).map(bill => ({
        title: bill.title || bill.name || bill.category, amount: bill.amount, dueDate: bill.dueDate
      }))
    },
    estimates: {
      projectedSpending: forecast.projectedSpending,
      expectedOverspend: forecast.expectedOverspend,
      expectedRemaining: forecast.expectedRemaining,
      confidence: forecast.confidence,
      assumptions: forecast.assumptions || forecast.confidence?.reasons || []
    },
    anomalies,
    savingsProgress: data.savingsProgress || null,
    previousMonths: [shiftMonth(month, -1), shiftMonth(month, -2), shiftMonth(month, -3)].map(prev => ({
      month: prev,
      total: roundMoney(transactions.filter(tx => tx.type === 'expense' && monthKey(tx.transaction_date) === prev).reduce((sum, tx) => sum + transactionAmount(tx), 0))
    })),
    note: 'actuals come from recorded transactions/budgets; estimates are forecasts and must be labeled as estimates.'
  }
}
