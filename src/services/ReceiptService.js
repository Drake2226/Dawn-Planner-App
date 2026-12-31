import { runExclusive, transaction } from 'src/database/connection'
import * as receiptRepo from 'src/database/repositories/receiptRepository'
import * as financeRepo from 'src/database/repositories/financeRepository'
import * as accountRepo from 'src/database/repositories/accountRepository'
import { piniaInstance } from 'src/stores'
import { useUiStore } from 'src/stores/ui'
import { isValidISO, todayISO } from 'src/utils/dates'
import { currencyFactor, normalizeCurrency, parseMoney } from 'src/utils/money'
import { EXPENSE_CATEGORIES } from 'src/utils/budgetCategories'
import { extractReceiptText, sha256HexFromBase64 } from 'src/utils/receiptExtraction'
import { reportingCurrency } from 'src/services/AccountService'
import { deleteReceiptFile, newReceiptFileRef, saveReceiptFile } from 'src/services/ReceiptStorage'

const MAX_FILE_BYTES = 15 * 1024 * 1024
const RECEIPT_MIME = /^(image\/(jpeg|jpg|png|webp|heic|heif)|application\/pdf)$/i

function uiRef() { return useUiStore(piniaInstance) }

function cleanBase64(input) {
  return String(input || '').replace(/^data:[^;]+;base64,/, '').trim()
}

function base64Bytes(base64) {
  const clean = cleanBase64(base64)
  if (!clean) return 0
  const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0
  return Math.floor((clean.length * 3) / 4) - padding
}

function parseOptionalMinor(value, currency) {
  if (value === undefined) return undefined
  if (value === null || value === '' || value === '') return null
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) return NaN
    return Math.round(value * currencyFactor(currency))
  }
  const text = String(value).trim()
  if (!text) return null
  const minor = parseMoney(text, currency)
  return Number.isFinite(minor) && minor >= 0 ? minor : NaN
}

export async function listReceipts(options = {}) {
  return receiptRepo.listReceipts(options)
}

export async function getReceipt(id) {
  const receipt = await receiptRepo.getReceipt(id)
  if (!receipt) return null
  const items = await receiptRepo.listReceiptItems(id)
  let confidence = {}
  try { confidence = JSON.parse(receipt.confidence || '{}') } catch { confidence = {} }
  return { ...receipt, confidence, items }
}

// Imports a receipt image/PDF supplied as base64 or a data URL. The file is
// stored locally and the receipt opens for manual review; no network call is made.
export async function importReceiptFile(form = {}) {
  return runExclusive(async () => {
    const idempotencyKey = form.idempotency_key || null
    if (idempotencyKey) {
      const duplicate = await receiptRepo.getReceiptByIdempotencyKey(idempotencyKey)
      if (duplicate) return { receipt: await getReceipt(duplicate.id), duplicate: true }
    }
    const base64 = cleanBase64(form.base64 || form.data_url || form.dataUrl)
    if (!base64) throw new Error('Choose a receipt photo or PDF first.')
    const mimeType = String(form.mime_type || form.mimeType || 'image/jpeg').toLowerCase()
    if (!RECEIPT_MIME.test(mimeType)) throw new Error('Receipt files must be an image (JPG, PNG, WEBP, HEIC) or PDF.')
    const size = base64Bytes(base64)
    if (size > MAX_FILE_BYTES) throw new Error('Receipt files must be 15 MB or smaller.')
    const sha256 = await sha256HexFromBase64(base64)
    const duplicateByContent = await receiptRepo.findReceiptBySha(sha256)
    if (duplicateByContent) {
      return { receipt: await getReceipt(duplicateByContent.id), duplicate: true }
    }
    const fileName = String(form.file_name || form.fileName || 'receipt').slice(0, 160)
    const fileRef = newReceiptFileRef((fileName.split('.').pop() || '').slice(0, 4))
    await saveReceiptFile({ base64, mimeType, fileName, fileRef })
    let id
    try {
      id = await receiptRepo.createReceipt({
        file_ref: fileRef,
        file_name: fileName,
        mime_type: mimeType,
        file_size: size,
        sha256,
        source: ['camera', 'upload', 'gallery', 'manual'].includes(form.source) ? form.source : 'upload',
        status: 'needs_review',
        currency: normalizeCurrency(form.currency || reportingCurrency()),
        idempotency_key: idempotencyKey
      })
    } catch (error) {
      await deleteReceiptFile(fileRef).catch(() => {})
      throw error
    }
    await accountRepo.writeAudit('receipt', id, 'imported', fileName, { sha256, file_size: size, mime_type: mimeType })
    uiRef().notify('Receipt saved locally — review the details')
    uiRef().bump()
    return { receipt: await getReceipt(id), duplicate: false }
  })
}

// Entry point for manually typing a receipt when no photo is available.
export async function createManualReceipt(form = {}) {
  return runExclusive(async () => {
    const currency = normalizeCurrency(form.currency || reportingCurrency())
    const total = parseOptionalMinor(form.total, currency)
    if (total === undefined || total === null || !Number.isFinite(total) || total <= 0) {
      throw new Error('Enter the receipt total greater than zero.')
    }
    const id = await receiptRepo.createReceipt({
      file_ref: '', file_name: '', mime_type: '', file_size: 0, sha256: '',
      source: 'manual', status: 'needs_review', currency,
      merchant: String(form.merchant || '').trim().slice(0, 120),
      transaction_date: isValidISO(form.transaction_date) ? form.transaction_date : null,
      subtotal_minor: finiteOrNull(parseOptionalMinor(form.subtotal, currency)),
      tax_minor: finiteOrNull(parseOptionalMinor(form.tax, currency)),
      discount_minor: finiteOrNull(parseOptionalMinor(form.discount, currency)),
      total_minor: total,
      category: EXPENSE_CATEGORIES.includes(form.category) ? form.category : '',
      raw_text: String(form.raw_text || ''),
      extraction_source: 'manual',
      confidence: JSON.stringify({ manual: 1 }),
      idempotency_key: form.idempotency_key || null
    })
    await accountRepo.writeAudit('receipt', id, 'created', 'Manual receipt', { total_minor: total, currency })
    uiRef().notify('Receipt draft created')
    uiRef().bump()
    return getReceipt(id)
  })
}

function finiteOrNull(value) {
  return value === undefined || value === null || !Number.isFinite(value) ? null : value
}

// Runs the offline text heuristics over pasted/OCR text and stores suggestions.
export async function processReceiptText(id, text = null, { extractionSource = 'manual' } = {}) {
  return runExclusive(async () => {
    const receipt = await receiptRepo.getReceipt(id)
    if (!receipt) throw new Error('Receipt not found.')
    if (receipt.status === 'confirmed' || receipt.status === 'discarded') {
      throw new Error('This receipt can no longer be edited.')
    }
    const rawText = text !== null && text !== undefined ? String(text) : String(receipt.raw_text || '')
    if (!rawText.trim()) {
      await receiptRepo.updateReceipt(id, { raw_text: '', status: 'needs_review', extraction_source: 'manual' })
      return getReceipt(id)
    }
    const extracted = extractReceiptText({ text: rawText, currency: receipt.currency })
    await receiptRepo.updateReceipt(id, {
      raw_text: rawText,
      status: 'needs_review',
      extraction_source: 'manual',
      merchant: extracted.merchant || receipt.merchant || '',
      transaction_date: extracted.transaction_date || receipt.transaction_date || null,
      subtotal_minor: extracted.subtotal_minor ?? receipt.subtotal_minor ?? null,
      tax_minor: extracted.tax_minor ?? receipt.tax_minor ?? null,
      discount_minor: extracted.discount_minor ?? receipt.discount_minor ?? null,
      total_minor: extracted.total_minor ?? receipt.total_minor ?? null,
      category: extracted.category || receipt.category || '',
      confidence: JSON.stringify(extracted.confidence || {})
    })
    let items = await receiptRepo.listReceiptItems(id)
    if (!items.length && extracted.items.length) {
      await receiptRepo.replaceReceiptItems(id, extracted.items)
      items = await receiptRepo.listReceiptItems(id)
    }
    await accountRepo.writeAudit('receipt', id, 'extracted', extracted.merchant || 'Receipt text parsed', {
      extraction_source: extractionSource, total_minor: extracted.total_minor
    })
    uiRef().notify('Receipt details extracted — please review')
    uiRef().bump()
    return getReceipt(id)
  })
}

// Saves user-reviewed fields. `items` replaces the line items when provided.
export async function updateReceipt(id, form = {}) {
  return runExclusive(async () => {
    const existing = await receiptRepo.getReceipt(id)
    if (!existing) throw new Error('Receipt not found.')
    if (existing.status === 'confirmed') throw new Error('Confirmed receipts cannot be edited.')
    if (existing.status === 'discarded') throw new Error('This receipt was discarded.')
    const currency = normalizeCurrency(form.currency || existing.currency)
    const factor = currencyFactor(currency)
    const major = minor => (minor === null || minor === undefined ? null : Number(minor) / factor)
    const total = parseOptionalMinor(form.total !== undefined ? form.total : major(existing.total_minor), currency)
    if (total !== undefined && (!Number.isFinite(total) || total < 0)) throw new Error('Enter a valid receipt total.')
    const subtotal = parseOptionalMinor(form.subtotal !== undefined ? form.subtotal : major(existing.subtotal_minor), currency)
    const tax = parseOptionalMinor(form.tax !== undefined ? form.tax : major(existing.tax_minor), currency)
    const discount = parseOptionalMinor(form.discount !== undefined ? form.discount : major(existing.discount_minor), currency)
    for (const value of [subtotal, tax, discount]) {
      if (value !== undefined && value !== null && (!Number.isFinite(value) || value < 0)) {
        throw new Error('Enter valid receipt amounts.')
      }
    }
    const date = form.transaction_date !== undefined ? form.transaction_date : existing.transaction_date
    if (date && !isValidISO(date)) throw new Error('Choose a valid receipt date.')
    let category = form.category !== undefined ? form.category : existing.category
    if (category && !EXPENSE_CATEGORIES.includes(category)) category = 'Other'
    const merchant = form.merchant !== undefined ? String(form.merchant || '').trim().slice(0, 120) : existing.merchant
    await receiptRepo.updateReceipt(id, {
      merchant,
      transaction_date: date || null,
      currency,
      subtotal_minor: finiteOrNull(subtotal),
      tax_minor: finiteOrNull(tax),
      discount_minor: finiteOrNull(discount),
      total_minor: finiteOrNull(total),
      payment_method: form.payment_method !== undefined ? String(form.payment_method || '').trim().slice(0, 60) : existing.payment_method,
      category: category || '',
      status: 'needs_review'
    })
    if (form.items !== undefined) {
      const items = []
      for (const item of form.items || []) {
        const description = String(item?.description || '').trim().slice(0, 160)
        if (!description) continue
        const unitMinor = item?.unit_price_minor !== undefined && item.unit_price_minor !== null && item.unit_price_minor !== ''
          ? Number(item.unit_price_minor)
          : parseOptionalMinor(item?.unit_price, currency)
        const totalMinor = item?.total_minor !== undefined && item.total_minor !== null && item.total_minor !== ''
          ? Number(item.total_minor)
          : parseOptionalMinor(item?.total, currency)
        const cleanUnit = Number.isFinite(unitMinor) && unitMinor >= 0 ? Math.round(unitMinor) : null
        const cleanTotal = Number.isFinite(totalMinor) && totalMinor >= 0 ? Math.round(totalMinor) : null
        items.push({
          description,
          quantity: String(item?.quantity ?? '1').trim() || '1',
          unit_price_minor: cleanUnit,
          total_minor: cleanTotal
        })
      }
      await receiptRepo.replaceReceiptItems(id, items)
    }
    await accountRepo.writeAudit('receipt', id, 'updated', merchant || 'Receipt draft', { total_minor: total ?? null, currency })
    uiRef().notify('Receipt details saved')
    uiRef().bump()
    return getReceipt(id)
  })
}

export async function confirmReceipt(id, options = {}) {
  return runExclusive(async () => {
    const receipt = await receiptRepo.getReceipt(id)
    if (!receipt) throw new Error('Receipt not found.')
    if (receipt.status === 'confirmed') return getReceipt(id)
    if (receipt.status === 'discarded') throw new Error('This receipt was discarded.')
    const currency = normalizeCurrency(receipt.currency)
    const total = Number(receipt.total_minor)
    if (!Number.isFinite(total) || total <= 0) throw new Error('Enter the receipt total before confirming.')
    const date = options.transaction_date || receipt.transaction_date || todayISO()
    if (!isValidISO(date)) throw new Error('Choose a valid transaction date.')
    const category = EXPENSE_CATEGORIES.includes(options.category)
      ? options.category
      : (EXPENSE_CATEGORIES.includes(receipt.category) ? receipt.category : 'Other')
    let account = null
    const accountId = options.account_id !== undefined ? options.account_id : receipt.account_id
    if (accountId) {
      account = await accountRepo.getAccount(Number(accountId), date)
      if (!account) throw new Error('Account not found.')
      if (Number(account.is_active) !== 1) throw new Error('Choose an active account.')
      if (account.currency !== currency) throw new Error('Choose an account in the receipt currency.')
      if (!Number(account.overdraft_allowed)) {
        const available = await accountRepo.getAccountBalance(account.id, date)
        if (available < total) throw new Error(`Insufficient balance in ${account.name}.`)
      }
    }

    const txId = await transaction(async () => {
      const key = `receipt:${id}`
      let existingTx = await accountRepo.findTransactionByIdempotencyKey(key)
      let newTxId = existingTx?.id ?? null
      if (!newTxId) {
        newTxId = await financeRepo.createTransaction({
          type: 'expense',
          amount_minor: total,
          currency,
          account_id: account?.id ?? null,
          source_type: 'receipt',
          source_id: id,
          category,
          note: `Receipt: ${receipt.merchant || receipt.file_name || 'Scanned receipt'}`.slice(0, 160),
          transaction_date: date,
          idempotency_key: key
        })
      }
      await receiptRepo.updateReceipt(id, {
        status: 'confirmed',
        transaction_id: newTxId,
        account_id: account?.id ?? null,
        category,
        transaction_date: date,
        confirmed_at: new Date().toISOString()
      })
      await accountRepo.writeAudit('receipt', id, 'confirmed', receipt.merchant || 'Receipt confirmed', {
        transaction_id: newTxId, total_minor: total, currency, account_id: account?.id ?? null
      })
      return newTxId
    })

    uiRef().notify('Receipt confirmed and expense recorded')
    uiRef().bump()
    const updated = await getReceipt(id)
    return { ...updated, transaction_id: txId }
  })
}

export async function discardReceipt(id) {
  return runExclusive(async () => {
    const receipt = await receiptRepo.getReceipt(id)
    if (!receipt) throw new Error('Receipt not found.')
    if (receipt.status === 'confirmed') throw new Error('Confirmed receipts cannot be discarded.')
    if (receipt.status === 'discarded') return getReceipt(id)
    await receiptRepo.updateReceipt(id, { status: 'discarded' })
    await accountRepo.writeAudit('receipt', id, 'discarded', receipt.merchant || receipt.file_name || 'Receipt')
    uiRef().notify('Receipt discarded', 'info')
    uiRef().bump()
    return getReceipt(id)
  })
}

export async function deleteReceipt(id) {
  return runExclusive(async () => {
    const receipt = await receiptRepo.getReceipt(id)
    if (!receipt) return
    if (receipt.status === 'confirmed') throw new Error('Confirmed receipts are kept for your records.')
    await deleteReceiptFile(receipt.file_ref).catch(() => {})
    await receiptRepo.deleteReceiptRow(id)
    await accountRepo.writeAudit('receipt', id, 'deleted', receipt.merchant || receipt.file_name || 'Receipt')
    uiRef().notify('Receipt deleted', 'info')
    uiRef().bump()
  })
}

export async function getReceiptSummary() {
  const rows = await receiptRepo.countReceiptsByStatus()
  const counts = { draft: 0, processing: 0, needs_review: 0, confirmed: 0, failed: 0, discarded: 0 }
  for (const row of rows) counts[row.status] = Number(row.total || 0)
  const receipts = await receiptRepo.listReceipts({ limit: 1000 })
  const confirmedByCurrency = {}
  for (const receipt of receipts) {
    if (receipt.status !== 'confirmed') continue
    const code = receipt.currency || 'PHP'
    confirmedByCurrency[code] = (confirmedByCurrency[code] || 0) + Number(receipt.total_minor || 0)
  }
  return {
    counts,
    pending: counts.needs_review + counts.draft + counts.processing,
    confirmedByCurrency
  }
}
