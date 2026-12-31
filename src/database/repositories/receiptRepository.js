import { insert, query, run } from 'src/database/connection'
import { nowISO, updateById } from './helpers'

const RECEIPT_COLUMNS = [
  'file_ref', 'file_name', 'mime_type', 'file_size', 'sha256', 'source', 'status', 'merchant',
  'transaction_date', 'currency', 'subtotal_minor', 'tax_minor', 'discount_minor', 'total_minor',
  'payment_method', 'category', 'account_id', 'transaction_id', 'bill_payment_id', 'raw_text',
  'extraction_source', 'confidence', 'idempotency_key', 'confirmed_at'
]

export async function listReceipts({ status = null, limit = 200 } = {}) {
  if (status) {
    return query('SELECT * FROM receipts WHERE status = ? ORDER BY id DESC LIMIT ?', [status, limit])
  }
  return query('SELECT * FROM receipts ORDER BY id DESC LIMIT ?', [limit])
}

export async function getReceipt(id) {
  const rows = await query('SELECT * FROM receipts WHERE id = ?', [id])
  return rows[0] || null
}

export async function getReceiptByIdempotencyKey(key) {
  if (!key) return null
  const rows = await query('SELECT * FROM receipts WHERE idempotency_key = ?', [key])
  return rows[0] || null
}

export async function findReceiptBySha(sha256, excludeId = null) {
  if (!sha256) return null
  const rows = excludeId
    ? await query("SELECT * FROM receipts WHERE sha256 = ? AND id <> ? AND status <> 'discarded' ORDER BY id ASC LIMIT 1", [sha256, excludeId])
    : await query("SELECT * FROM receipts WHERE sha256 = ? AND status <> 'discarded' ORDER BY id ASC LIMIT 1", [sha256])
  return rows[0] || null
}

export async function createReceipt(data) {
  const now = nowISO()
  return insert(
    `INSERT INTO receipts (
      file_ref, file_name, mime_type, file_size, sha256, source, status, merchant,
      transaction_date, currency, subtotal_minor, tax_minor, discount_minor, total_minor,
      payment_method, category, account_id, transaction_id, bill_payment_id, raw_text,
      extraction_source, confidence, idempotency_key, confirmed_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.file_ref ?? '', data.file_name ?? '', data.mime_type ?? '', data.file_size ?? 0,
      data.sha256 ?? '', data.source ?? 'manual', data.status ?? 'draft', data.merchant ?? '',
      data.transaction_date ?? null, data.currency ?? 'PHP', data.subtotal_minor ?? null,
      data.tax_minor ?? null, data.discount_minor ?? null, data.total_minor ?? null,
      data.payment_method ?? '', data.category ?? '', data.account_id ?? null,
      data.transaction_id ?? null, data.bill_payment_id ?? null, data.raw_text ?? '',
      data.extraction_source ?? 'manual', data.confidence ?? '{}', data.idempotency_key ?? null,
      data.confirmed_at ?? null, now, now
    ]
  )
}

export async function updateReceipt(id, data) {
  const copy = { ...data }
  if (copy.confidence && typeof copy.confidence !== 'string') copy.confidence = JSON.stringify(copy.confidence)
  await updateById('receipts', RECEIPT_COLUMNS, id, copy)
}

export async function deleteReceiptRow(id) {
  await run('DELETE FROM receipts WHERE id = ?', [id])
}

export async function listReceiptItems(receiptId) {
  return query('SELECT * FROM receipt_items WHERE receipt_id = ? ORDER BY sort_order ASC, id ASC', [receiptId])
}

export async function replaceReceiptItems(receiptId, items = []) {
  await run('DELETE FROM receipt_items WHERE receipt_id = ?', [receiptId])
  let order = 0
  for (const item of items) {
    await insert(
      `INSERT INTO receipt_items (receipt_id, description, quantity, unit_price_minor, total_minor, sort_order)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        receiptId, String(item.description || '').trim().slice(0, 160), String(item.quantity ?? '1'),
        item.unit_price_minor ?? null, item.total_minor ?? null, order
      ]
    )
    order += 1
  }
}

export async function countReceiptsByStatus() {
  return query('SELECT status, COUNT(*) AS total FROM receipts GROUP BY status')
}
