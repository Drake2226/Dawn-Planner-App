// Heuristic, fully offline receipt text extraction. OCR itself is intentionally
// not bundled: text can be pasted or supplied by an optional on-device OCR
// provider the user explicitly enables. Every extracted field is a suggestion
// that the user reviews before confirmation.
import { parseMoney, normalizeCurrency } from './money.js'

const NUMBER_RE = /-?\d[\d,]*(?:\.\d{1,2})?/g

function amountsInLine(line) {
  const matches = String(line).match(NUMBER_RE)
  if (!matches) return []
  return matches.map(text => text.replace(/,/g, '')).filter(text => /^\d+(\.\d{1,2})?$/.test(text))
}

function lastAmount(line, currency) {
  const values = amountsInLine(line)
  if (!values.length) return null
  const minor = parseMoney(values[values.length - 1], currency)
  return Number.isFinite(minor) && minor >= 0 ? minor : null
}

export function parseReceiptDate(text) {
  const value = String(text || '')
  let match = value.match(/\b(20\d{2}|19\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/)
  if (match) {
    const [, y, m, d] = match
    return validDate(Number(y), Number(m), Number(d))
  }
  match = value.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.]((?:20|19)\d{2})\b/)
  if (match) {
    const [, a, b, y] = match
    // Prefer MM/DD/YYYY (Philippine receipts commonly use both; day > 12 disambiguates).
    let month = Number(a)
    let day = Number(b)
    if (month > 12) { month = Number(b); day = Number(a) }
    return validDate(Number(y), month, day)
  }
  const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
  match = value.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2}),?\s+((?:20|19)\d{2})\b/i)
  if (match) {
    const month = months.indexOf(match[1].toLowerCase().slice(0, 3)) + 1
    return validDate(Number(match[3]), month, Number(match[2]))
  }
  return null
}

function validDate(year, month, day) {
  if (!year || month < 1 || month > 12 || day < 1 || day > 31) return null
  const d = new Date(year, month - 1, day, 12)
  if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) return null
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

const SKIP_ITEM_RE = /(sub\s*total|total|tax|vat|discount|change|cash|card|payment|tender|balance|invoice|receipt|date|time|thank|vatable|zero[- ]rated|senior|pwd)/i

function parseItems(lines, currency) {
  const items = []
  for (const raw of lines) {
    const line = raw.trim()
    if (!line || line.length < 3) continue
    if (SKIP_ITEM_RE.test(line)) continue
    if (parseReceiptDate(line) && /\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|\d{4}[-/.]\d{1,2}[-/.]\d{1,2}/.test(line)) continue
    const values = amountsInLine(line)
    if (!values.length) continue
    const last = values[values.length - 1]
    const totalMinor = parseMoney(last, currency)
    if (!Number.isFinite(totalMinor) || totalMinor <= 0) continue
    // Require the amount to sit at the end of the line with optional peso sign.
    if (!new RegExp(`${last.replace(/\./g, '\\.')}\\s*$`).test(line)) continue
    let description = line.replace(new RegExp(`${last.replace(/\./g, '\\.')}\\s*$`), '').replace(/[â‚±$â‚¬Â£]\s*$/, '').trim()
    let quantity = '1'
    const qty = description.match(/^(\d+(?:\.\d+)?)\s*[xXÃ—]\s*(.+)$/)
    if (qty) {
      quantity = qty[1]
      description = qty[2].trim()
    } else {
      const trailingQty = description.match(/^(.*?)\s+(\d+(?:\.\d+)?)\s*[xXÃ—]$/)
      if (trailingQty) {
        description = trailingQty[1].trim()
        quantity = trailingQty[2]
      }
    }
    description = description.replace(/^[-â€¢*]\s*/, '').replace(/\s{2,}/g, ' ').trim()
    if (!description || description.length < 2) continue
    if (!/[a-zA-Z]/.test(description)) continue
    let unitPriceMinor = null
    const qtyNumber = Number(quantity)
    if (qtyNumber > 1) {
      const divided = Math.round(totalMinor / qtyNumber)
      if (Number.isFinite(divided)) unitPriceMinor = divided
    }
    items.push({
      description: description.slice(0, 120),
      quantity: String(quantity),
      unit_price_minor: unitPriceMinor,
      total_minor: totalMinor
    })
    if (items.length >= 50) break
  }
  return items
}

function suggestCategory(text) {
  const value = String(text || '').toLowerCase()
  if (/(restaurant|grill|cafe|coffee|bakery|food|pizza|burger|kitchen|eatery|milk tea)/.test(value)) return 'Food'
  if (/(grocery|supermarket|mart|market|sari)/.test(value)) return 'Food'
  if (/(pharmacy|clinic|hospital|medical|dental|medicine|drug)/.test(value)) return 'Health'
  if (/(grab|taxi|uber|fare|bus|train|fuel|gas|petrol|toll|parking|transport)/.test(value)) return 'Transport'
  if (/(electric|water|meralco|internet|wifi|phone|mobile|bill|utility)/.test(value)) return 'Bills'
  if (/(school|tuition|book|course|training|education)/.test(value)) return 'Education'
  if (/(cinema|movie|game|shopee|lazada|mall|store|retail)/.test(value)) return 'Shopping'
  return ''
}

export function extractReceiptText({ text = '', currency = 'PHP' } = {}) {
  const code = normalizeCurrency(currency)
  const rawLines = String(text || '').replace(/\r/g, '').split('\n').map(line => line.trim()).filter(Boolean)
  const lines = rawLines.slice(0, 200)
  const joined = lines.join('\n')

  let total = null
  let subtotal = null
  let tax = null
  let discount = null
  for (const line of lines) {
    const lower = line.toLowerCase()
    // Check subtotal first: "Subtotal" contains "total" without a word boundary,
    // and "Sub Total" must not be treated as the grand total either.
    if (/\bsub\s*-?\s*total\b/.test(lower)) {
      const value = lastAmount(line, code)
      if (value !== null) subtotal = value
    } else if (/\b(grand\s*total|total|amount\s*due|balance\s*due)\b|\btotal\s*(due|amount)\b/.test(lower)) {
      const value = lastAmount(line, code)
      if (value !== null) total = value
    }
    if (/(\btax\b|\bvat\b)/.test(lower) && !/(tax\s*id|tin\b|vat\s*reg)/.test(lower)) {
      const value = lastAmount(line, code)
      if (value !== null) tax = value
    }
    if (/discount/.test(lower)) {
      const value = lastAmount(line, code)
      if (value !== null) discount = value
    }
  }
  if (total === null) {
    // Fall back to the largest amount found when no total label exists.
    let largest = null
    for (const line of lines) {
      for (const value of amountsInLine(line)) {
        const minor = parseMoney(value, code)
        if (Number.isFinite(minor) && minor > 0 && (largest === null || minor > largest)) largest = minor
      }
    }
    if (largest !== null) total = largest
  }

  const dateMatch = parseReceiptDate(joined)
  const merchantCandidates = lines.filter(line =>
    line.length >= 2 && line.length <= 80 && /[a-zA-Z]/.test(line) &&
    !/^(receipt|invoice|official receipt|sales receipt|order|date|time|cashier|thank)/i.test(line) &&
    !/^[\d\s.,:/-]+$/.test(line) &&
    !/\b(subtotal|sub\s*total|total|tax|vat|cash|change)\b/i.test(line)
  )
  const merchant = merchantCandidates[0] || ''
  const items = parseItems(lines, code)
  const category = suggestCategory(`${merchant}\n${joined}`)

  // Internal consistency: if total is missing but items exist, sum items.
  let derivedTotal = total
  if (derivedTotal === null && items.length) {
    derivedTotal = items.reduce((sum, item) => sum + (Number(item.total_minor) || 0), 0)
  }
  const consistencyWarnings = []
  if (derivedTotal !== null && subtotal !== null && tax !== null && discount === null) {
    if (Math.abs(subtotal + tax - derivedTotal) > 100) {
      consistencyWarnings.push('Subtotal and tax do not add up to the total. Please double-check.')
    }
  }
  if (derivedTotal !== null && items.length) {
    const itemSum = items.reduce((sum, item) => sum + (Number(item.total_minor) || 0), 0)
    if (Math.abs(itemSum - (subtotal ?? derivedTotal)) > Math.max(100, Math.round((subtotal ?? derivedTotal) * 0.02))) {
      consistencyWarnings.push('Item prices do not match the receipt total. Please review the items.')
    }
  }

  const confidence = {
    merchant: merchant ? 0.7 : 0,
    date: dateMatch ? 0.8 : 0,
    total: total !== null ? (/total/i.test(joined) ? 0.9 : 0.5) : (derivedTotal !== null ? 0.4 : 0),
    items: items.length ? 0.6 : 0
  }
  return {
    merchant,
    transaction_date: dateMatch,
    currency: code,
    subtotal_minor: subtotal,
    tax_minor: tax,
    discount_minor: discount,
    total_minor: derivedTotal,
    category,
    items,
    confidence,
    warnings: consistencyWarnings
  }
}

// Lightweight client-side SHA-256 for deduplicating the same receipt file.
export async function sha256HexFromBase64(base64) {
  const clean = String(base64 || '').trim().replace(/^data:[^;]+;base64,/, '').trim()
  if (!clean) return ''
  if (typeof globalThis.crypto?.subtle?.digest === 'function' && typeof atob === 'function') {
    const binary = atob(clean)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
    const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes)
    return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')
  }
  let hash = 2166136261
  for (let i = 0; i < clean.length; i += 1) {
    hash ^= clean.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return `fallback-${(hash >>> 0).toString(16).padStart(8, '0')}`
}
