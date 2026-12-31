import { runExclusive, transaction } from 'src/database/connection'
import * as accountRepo from 'src/database/repositories/accountRepository'
import * as financeRepo from 'src/database/repositories/financeRepository'
import { piniaInstance } from 'src/stores'
import { useSettingsStore } from 'src/stores/settings'
import { useUiStore } from 'src/stores/ui'
import { isValidISO, todayISO } from 'src/utils/dates'
import { formatMoney, mulDivRound, normalizeCurrency, parseMoney } from 'src/utils/money'

export const ACCOUNT_TYPES = [
  { value: 'cash', label: 'Cash Wallet' },
  { value: 'savings', label: 'Savings Account' },
  { value: 'checking', label: 'Checking Account' },
  { value: 'ewallet', label: 'E-Wallet' },
  { value: 'bank', label: 'Bank Account' },
  { value: 'credit_card', label: 'Credit Card' },
  { value: 'investment', label: 'Investment Account' },
  { value: 'other', label: 'Other Account' }
]
const ACCOUNT_TYPE_VALUES = ACCOUNT_TYPES.map(item => item.value)

function uiRef() { return useUiStore(piniaInstance) }
function settingsRef() { return useSettingsStore(piniaInstance) }

export function reportingCurrency() {
  try {
    return normalizeCurrency(settingsRef().currency || 'PHP')
  } catch {
    return 'PHP'
  }
}

export async function listAccounts(options = {}) {
  return accountRepo.listAccounts(options)
}

export async function getAccount(id, asOf) {
  return accountRepo.getAccount(id, asOf)
}

export async function saveAccount(form = {}, { id = null } = {}) {
  return runExclusive(async () => {
    const name = String(form.name || '').trim()
    if (!name) throw new Error('Account name is required.')
    const accountType = ACCOUNT_TYPE_VALUES.includes(form.account_type) ? form.account_type : 'cash'
    const currency = normalizeCurrency(form.currency)
    const initial = parseMoney(form.initial_balance ?? '0', currency)
    if (!Number.isFinite(initial)) throw new Error('Enter a valid starting balance.')
    const payload = {
      name,
      account_type: accountType,
      institution: String(form.institution || '').trim(),
      currency,
      initial_balance_minor: initial,
      color: form.color || '#C9E1FA',
      icon: form.icon || 'wallet',
      is_active: form.is_active === false || Number(form.is_active) === 0 ? 0 : 1,
      include_in_net_worth: form.include_in_net_worth === false ? 0 : 1,
      overdraft_allowed: form.overdraft_allowed ? 1 : 0,
      notes: String(form.notes || '').trim(),
      archived_at: form.is_active === false ? new Date().toISOString() : null
    }
    let accountId = id
    if (id) {
      const existing = await accountRepo.getAccount(id)
      if (!existing) throw new Error('Account not found.')
      if (existing.currency !== currency && Number(existing.current_balance_minor || 0) !== 0) {
        throw new Error('Currency cannot be changed on an account with activity.')
      }
      await accountRepo.updateAccount(id, payload)
    } else {
      accountId = await accountRepo.createAccount(payload)
    }
    await accountRepo.writeAudit('account', accountId, id ? 'updated' : 'created', name, { currency })
    uiRef().notify(id ? 'Account updated' : 'Account added')
    uiRef().bump()
    return accountRepo.getAccount(accountId)
  })
}

export async function setAccountActive(id, active) {
  return runExclusive(async () => {
    const account = await accountRepo.getAccount(id)
    if (!account) throw new Error('Account not found.')
    await accountRepo.updateAccount(id, {
      is_active: active ? 1 : 0,
      archived_at: active ? null : new Date().toISOString()
    })
    await accountRepo.writeAudit('account', id, active ? 'restored' : 'archived', account.name)
    uiRef().notify(active ? 'Account restored' : 'Account archived', 'info')
    uiRef().bump()
    return accountRepo.getAccount(id)
  })
}

export async function deleteAccountById(id) {
  return runExclusive(async () => {
    const account = await accountRepo.getAccount(id)
    if (!account) throw new Error('Account not found.')
    const refs = await accountRepo.accountReferences(id)
    if (refs > 0) throw new Error('This account has financial history. Archive it instead of deleting.')
    await accountRepo.deleteAccount(id)
    await accountRepo.writeAudit('account', id, 'deleted', account.name)
    uiRef().notify('Account deleted', 'info')
    uiRef().bump()
  })
}

export async function convertMinor(amountMinor, fromCurrency, toCurrency, asOf = todayISO()) {
  const from = normalizeCurrency(fromCurrency)
  const to = normalizeCurrency(toCurrency)
  if (from === to) return { amount_minor: Math.round(Number(amountMinor) || 0), missingRate: false }
  const rate = await accountRepo.getLatestRate(from, to, asOf)
  if (!rate) return { amount_minor: null, missingRate: true }
  return {
    amount_minor: mulDivRound(amountMinor, Number(rate.rate_scaled), 100000000),
    missingRate: false
  }
}

export async function getAccountSummary() {
  const accounts = await accountRepo.listAccounts({ includeArchived: false })
  const base = reportingCurrency()
  const byCurrency = {}
  const unassignedRows = await financeRepo.listTransactions({ limit: 100000 })
  let unassignedConverted = 0
  let unassignedMissing = false
  let hasUnassigned = false
  for (const tx of unassignedRows) {
    if (tx.account_id || tx.type === 'transfer') continue
    hasUnassigned = true
    const txCurrency = normalizeCurrency(tx.currency || base)
    const converted = await convertMinor(tx.amount_minor, txCurrency, base)
    if (converted.missingRate) {
      unassignedMissing = true
      continue
    }
    unassignedConverted += tx.type === 'income' ? converted.amount_minor : -converted.amount_minor
  }
  let totalConverted = 0
  let missingRate = false
  for (const account of accounts) {
    const currency = normalizeCurrency(account.currency)
    const balance = Number(account.current_balance_minor || 0)
    byCurrency[currency] = (byCurrency[currency] || 0) + balance
    const converted = await convertMinor(balance, currency, base)
    if (converted.missingRate) missingRate = true
    else totalConverted += converted.amount_minor
  }
  return {
    currency: base,
    accounts,
    byCurrency,
    totalConvertedMinor: totalConverted,
    missingRate: missingRate || unassignedMissing,
    hasUnassigned,
    unassignedConvertedMinor: unassignedConverted
  }
}

export async function listAccountActivity(accountId, limit = 50) {
  return accountRepo.listAccountActivity(accountId, limit)
}

export async function listTransfers(limit = 50) {
  return accountRepo.listTransfers(limit)
}

export async function listCurrencyRates() {
  return accountRepo.listCurrencyRates()
}

// Stores an exchange rate. `rate` is how many quote units equal 1 base unit.
export async function saveCurrencyRate(form = {}) {
  return runExclusive(async () => {
    const base = normalizeCurrency(form.base_currency)
    const quote = normalizeCurrency(form.quote_currency)
    if (base === quote) throw new Error('Choose two different currencies.')
    const text = String(form.rate ?? '').trim().replace(/,/g, '')
    if (!/^\d+(\.\d{1,8})?$/.test(text)) throw new Error('Enter a valid positive exchange rate (up to 8 decimals).')
    const [whole, frac = ''] = text.split('.')
    const scaled = Number(`${whole}${frac.padEnd(8, '0')}`.replace(/^0+(?=\d)/, ''))
    if (!Number.isSafeInteger(scaled) || scaled <= 0) throw new Error('Exchange rate is out of range.')
    const effectiveDate = form.effective_date || todayISO()
    if (!isValidISO(effectiveDate)) throw new Error('Choose a valid effective date.')
    await accountRepo.upsertCurrencyRate({
      base_currency: base, quote_currency: quote, rate_scaled: scaled, effective_date: effectiveDate
    })
    await accountRepo.writeAudit('currency_rate', null, 'saved', `${base} → ${quote}`, {
      rate_scaled: scaled, effective_date: effectiveDate
    })
    uiRef().notify('Exchange rate saved')
    uiRef().bump()
    return accountRepo.getLatestRate(base, quote, effectiveDate)
  })
}

export async function createTransfer(form = {}, { idempotencyKey = null } = {}) {
  return runExclusive(async () => {
    if (idempotencyKey) {
      const existing = await accountRepo.getTransferByIdempotencyKey(idempotencyKey)
      if (existing) return existing
    }
    const sourceId = Number(form.source_account_id)
    const destinationId = Number(form.destination_account_id)
    if (!sourceId || !destinationId) throw new Error('Choose both accounts.')
    if (sourceId === destinationId) throw new Error('Choose two different accounts.')
    const date = form.transfer_date || todayISO()
    if (!isValidISO(date)) throw new Error('Choose a valid transfer date.')

    const source = await accountRepo.getAccount(sourceId, date)
    const destination = await accountRepo.getAccount(destinationId, date)
    if (!source || !destination) throw new Error('Account not found.')
    if (Number(source.is_active) !== 1 || Number(destination.is_active) !== 1) {
      throw new Error('Transfers need two active accounts.')
    }
    const amount = parseMoney(form.amount, source.currency)
    if (!Number.isFinite(amount) || amount <= 0) throw new Error('Enter an amount greater than zero.')
    let destAmount = amount
    if (source.currency !== destination.currency) {
      destAmount = parseMoney(form.dest_amount, destination.currency)
      if (!Number.isFinite(destAmount) || destAmount <= 0) {
        throw new Error(`Enter the amount received in ${destination.currency}.`)
      }
    }
    const available = Number(source.current_balance_minor || 0)
    if (!Number(source.overdraft_allowed) && available < amount) {
      throw new Error(`Insufficient balance in ${source.name} (${formatMoney(available, source.currency)} available).`)
    }

    const transfer = await transaction(async () => {
      const transferId = await accountRepo.createTransferRow({
        source_account_id: sourceId,
        destination_account_id: destinationId,
        amount_minor: amount,
        currency: source.currency,
        dest_amount_minor: destAmount,
        dest_currency: destination.currency,
        transfer_date: date,
        notes: String(form.notes || '').trim(),
        idempotency_key: idempotencyKey
      })
      const note = String(form.notes || '').trim() || `Transfer: ${source.name} → ${destination.name}`
      await financeRepo.createTransaction({
        type: 'transfer',
        amount_minor: amount,
        currency: source.currency,
        account_id: sourceId,
        transfer_id: transferId,
        transfer_direction: 'out',
        source_type: 'transfer',
        source_id: transferId,
        category: 'Transfer',
        note,
        transaction_date: date,
        idempotency_key: idempotencyKey ? `${idempotencyKey}:out` : null
      })
      await financeRepo.createTransaction({
        type: 'transfer',
        amount_minor: destAmount,
        currency: destination.currency,
        account_id: destinationId,
        transfer_id: transferId,
        transfer_direction: 'in',
        source_type: 'transfer',
        source_id: transferId,
        category: 'Transfer',
        note,
        transaction_date: date,
        idempotency_key: idempotencyKey ? `${idempotencyKey}:in` : null
      })
      await accountRepo.writeAudit('transfer', transferId, 'created', `${source.name} → ${destination.name}`, {
        amount_minor: amount, currency: source.currency, dest_amount_minor: destAmount, dest_currency: destination.currency
      })
      return accountRepo.getTransfer(transferId)
    })

    uiRef().notify('Transfer recorded')
    uiRef().bump()
    return transfer
  })
}

export async function voidTransfer(id) {
  return runExclusive(async () => {
    const transfer = await accountRepo.getTransfer(id)
    if (!transfer) throw new Error('Transfer not found.')
    if (transfer.voided_at) return transfer
    await transaction(async () => {
      const now = new Date().toISOString()
      await accountRepo.voidTransferRow(id)
      const legs = await accountRepo.getTransferLegs(id)
      for (const leg of legs) {
        await financeRepo.updateTransaction(leg.id, { voided_at: now })
      }
      await accountRepo.writeAudit('transfer', id, 'voided', 'Transfer reversed', {
        amount_minor: transfer.amount_minor, currency: transfer.currency
      })
    })
    uiRef().notify('Transfer reversed', 'info')
    uiRef().bump()
    return accountRepo.getTransfer(id)
  })
}

export const accountTypes = ACCOUNT_TYPES
