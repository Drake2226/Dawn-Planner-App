// Shopping lists, cart, history and confirmed purchase service. Authoritative
// totals are recalculated from stored observations using integer minor units.
// Planned carts/lists are never recorded as expenses until the user explicitly
// confirms a purchase; confirmation writes one FinanceService transaction.
import * as shoppingRepo from 'src/database/repositories/shoppingRepository'
import { saveTransaction } from 'src/services/FinanceService'
import { parseMoney, toMajor } from 'src/utils/money'
import { isValidISO, todayISO } from 'src/utils/dates'
import { packagesNeeded, unitPriceMinor, normalizeUnit, displayUnit } from 'src/utils/shopping/units'
import { evaluatePriceStatus, isVerifiedPriceStatus, priceStatusLabel } from 'src/utils/shopping/priceFreshness'

function parsePriceMinor(value, currency = 'PHP') {
  const text = String(value ?? '').trim().replace(/[₱]/g, '').trim()
  if (!text) throw new Error('Enter a price.')
  const minor = parseMoney(text, currency)
  if (!Number.isFinite(minor) || minor < 0) throw new Error('Enter a valid price (for example 250 or 250.50).')
  return minor
}

function groupLabel(item) {
  if (item.preferred_branch_id) {
    return item.branch_name ? (item.branch_label ? `${item.branch_name} · ${item.branch_label}` : item.branch_name) : `Branch #${item.preferred_branch_id}`
  }
  if (item.preferred_store_id) return item.store_name || `Store #${item.preferred_store_id}`
  return 'Any store / unassigned'
}

function groupKey(item) {
  if (item.preferred_branch_id) return `branch:${item.preferred_branch_id}`
  if (item.preferred_store_id) return `store:${item.preferred_store_id}`
  return 'unassigned'
}

async function computeUnpurchasedListItem(item, { now = new Date() } = {}) {
  const base = { ...item, group_key: groupKey(item), group_label: groupLabel(item) }
  if (!item.variant_id) {
    return {
      ...base,
      line_total_minor: null,
      package_price_minor: null,
      unit_price_minor: null,
      packages: null,
      price_status: 'unavailable',
      price_status_label: 'Price unavailable',
      price_reason: 'No catalog variant is linked to this item. Add a product match to calculate prices.'
    }
  }
  const observations = await shoppingRepo.listObservations({
    variantId: item.variant_id,
    branchId: item.preferred_branch_id ?? null,
    limit: 30
  })
  const usable = observations.find(obs => {
    const status = evaluatePriceStatus(obs, now)
    return (status !== 'expired' && status !== 'unavailable' && status !== 'reference_estimate') && obs.availability_status !== 'out_of_stock'
  })
  const variant = await shoppingRepo.getVariant(item.variant_id)
  if (!usable || !variant) {
    const latest = observations[0] || null
    return {
      ...base,
      line_total_minor: null,
      package_price_minor: null,
      unit_price_minor: null,
      packages: null,
      price_status: latest ? evaluatePriceStatus(latest, now) : 'unavailable',
      price_status_label: latest ? priceStatusLabel(evaluatePriceStatus(latest, now)) : 'Price unavailable',
      latest_observation: latest,
      price_reason: latest ? 'The latest observation is not selectable for an accurate total.' : 'No price observation exists for this product at the selected store.'
    }
  }
  const reqQty = Number(item.quantity) || 1
  const reqUnit = normalizeUnit(item.unit)
  const packages = packagesNeeded(reqQty, reqUnit, variant.package_quantity, variant.unit)
  const status = evaluatePriceStatus(usable, now)
  if (packages === null) {
    return {
      ...base,
      line_total_minor: null,
      package_price_minor: usable.price_minor,
      unit_price_minor: usable.price_per_unit_minor ?? null,
      packages: null,
      price_status: status,
      price_status_label: priceStatusLabel(status),
      latest_observation: usable,
      price_reason: `Package unit (${variant.unit}) is not compatible with the requested unit (${reqUnit}).`
    }
  }
  const lineTotal = Number(usable.price_minor) * packages
  const unitInfo = unitPriceMinor(usable.price_minor, variant.package_quantity, variant.unit)
  return {
    ...base,
    line_total_minor: lineTotal,
    package_price_minor: Number(usable.price_minor),
    unit_price_minor: usable.price_per_unit_minor ?? unitInfo?.unitPriceMinor ?? null,
    normalized_unit: unitInfo?.normalizedUnit || normalizeUnit(variant.unit),
    packages,
    package_quantity: variant.package_quantity,
    package_unit: variant.unit,
    price_status: status,
    price_status_label: priceStatusLabel(status),
    source_key: usable.source_key,
    observation_timestamp: usable.observation_timestamp,
    latest_observation: usable
  }
}

export async function calculateListSummary(list, { now = new Date() } = {}) {
  const items = []
  for (const raw of list.items || []) {
    if (raw.is_purchased && raw.purchased_price_minor !== null && raw.purchased_price_minor !== undefined) {
      const status = 'historical'
      items.push({
        ...raw,
        group_key: groupKey(raw),
        group_label: groupLabel(raw),
        line_total_minor: Number(raw.purchased_price_minor),
        price_status: 'purchased',
        price_status_label: 'Actual purchase',
        is_purchased_actual: true
      })
    } else {
      items.push(await computeUnpurchasedListItem(raw, { now }))
    }
  }
  const groupsMap = new Map()
  let subtotal = 0
  let missingCount = 0
  let pricedCount = 0
  let estimatedCount = 0
  let purchasedCount = 0
  for (const item of items) {
    if (item.is_purchased) purchasedCount += 1
    if (item.line_total_minor !== null && item.line_total_minor !== undefined) {
      subtotal += Number(item.line_total_minor)
      pricedCount += 1
      if (!item.is_purchased && !isVerifiedPriceStatus(item.price_status)) estimatedCount += 1
    } else {
      missingCount += 1
    }
    if (!groupsMap.has(item.group_key)) groupsMap.set(item.group_key, { key: item.group_key, label: item.group_label, items: [], subtotalMinor: 0, missingCount: 0 })
    const group = groupsMap.get(item.group_key)
    group.items.push(item)
    if (item.line_total_minor !== null && item.line_total_minor !== undefined) group.subtotalMinor += Number(item.line_total_minor)
    else group.missingCount += 1
  }
  const budgetMinor = list.budget_minor === null || list.budget_minor === undefined ? null : Number(list.budget_minor)
  const remainingBudgetMinor = budgetMinor === null ? null : budgetMinor - subtotal
  const summary = {
    itemCount: items.length,
    pricedCount,
    missingCount,
    estimatedCount,
    purchasedCount,
    subtotalMinor: subtotal,
    budgetMinor,
    remainingBudgetMinor,
    withinBudget: budgetMinor === null ? null : missingCount > 0 ? null : subtotal <= budgetMinor,
    overBudgetMinor: budgetMinor === null ? 0 : Math.max(0, subtotal - budgetMinor),
    fullyPriced: items.length > 0 && missingCount === 0,
    groups: [...groupsMap.values()]
  }
  return { ...list, items, summary }
}

// ---------- Lists ----------

export async function listLists({ status = '', limit = 50 } = {}) {
  return shoppingRepo.listShoppingLists({ status, limit })
}

export async function getList(listId, { now = new Date() } = {}) {
  const list = await shoppingRepo.getShoppingList(listId)
  if (!list) return null
  return calculateListSummary(list, { now })
}

export async function createList({ name = 'Shopping list', categorySlug = 'food_groceries', sessionId = null, budgetMinor = null, currency = 'PHP', notes = '', items = [] } = {}) {
  const list = await shoppingRepo.createShoppingList({
    name: String(name || 'Shopping list').trim().slice(0, 160) || 'Shopping list',
    category_slug: categorySlug,
    session_id: sessionId,
    budget_minor: budgetMinor,
    currency,
    notes
  })
  for (const item of items || []) {
    await shoppingRepo.createShoppingListItem(list.id, {
      variant_id: item.variant_id ?? null,
      product_name: item.product_name || item.name || 'Item',
      brand: item.brand || '',
      quantity: item.quantity,
      unit: item.unit || 'pc',
      preferred_store_id: item.preferred_store_id ?? null,
      preferred_branch_id: item.preferred_branch_id ?? null,
      target_price_minor: item.target_price_minor ?? null,
      notes: item.notes || ''
    })
  }
  return getList(list.id)
}

export async function updateList(listId, data = {}) {
  const existing = await shoppingRepo.getShoppingList(listId)
  if (!existing) throw new Error('Shopping list not found.')
  const patch = {}
  if (data.name !== undefined) patch.name = String(data.name).trim().slice(0, 160) || existing.name
  if (data.category_slug !== undefined || data.categorySlug !== undefined) patch.category_slug = data.categorySlug ?? data.category_slug
  if (data.notes !== undefined) patch.notes = String(data.notes || '').slice(0, 1000)
  if (data.status !== undefined) patch.status = data.status
  if (data.budgetMinor !== undefined) {
    if (data.budgetMinor === null || data.budgetMinor === '') patch.budget_minor = null
    else if (Number.isFinite(Number(data.budgetMinor)) && Number(data.budgetMinor) >= 0) patch.budget_minor = Math.round(Number(data.budgetMinor))
    else throw new Error('Enter a valid list budget.')
  }
  await shoppingRepo.updateShoppingList(listId, patch)
  return getList(listId)
}

export async function deleteList(listId) {
  await shoppingRepo.deleteShoppingList(listId)
  return { deleted: true, id: listId }
}

export async function addListItem(listId, form = {}) {
  const list = await shoppingRepo.getShoppingList(listId)
  if (!list) throw new Error('Shopping list not found.')
  let productName = String(form.product_name || form.name || '').trim()
  const variantId = form.variant_id ? Number(form.variant_id) : null
  if (variantId) {
    const variant = await shoppingRepo.getVariant(variantId)
    if (!variant) throw new Error('Product variant not found.')
    productName = productName || variant.product_name || variant.name
  }
  if (!productName) throw new Error('Product name is required.')
  const quantity = Number(form.quantity)
  if (!Number.isFinite(quantity) || quantity <= 0) throw new Error('Quantity must be greater than zero.')
  await shoppingRepo.createShoppingListItem(listId, {
    variant_id: variantId,
    product_name: productName,
    brand: form.brand || '',
    quantity,
    unit: normalizeUnit(form.unit || 'pc'),
    preferred_store_id: form.preferred_store_id ?? null,
    preferred_branch_id: form.preferred_branch_id ?? null,
    target_price_minor: form.target_price_minor ?? null,
    notes: form.notes || ''
  })
  return getList(listId)
}

export async function updateListItem(listId, itemId, patch = {}) {
  const existing = await shoppingRepo.getShoppingListItem(itemId)
  if (!existing || Number(existing.list_id) !== Number(listId)) throw new Error('Shopping list item not found.')
  const clean = {}
  if (patch.quantity !== undefined) {
    const quantity = Number(patch.quantity)
    if (!Number.isFinite(quantity) || quantity <= 0) throw new Error('Quantity must be greater than zero.')
    clean.quantity = quantity
  }
  if (patch.unit !== undefined) clean.unit = normalizeUnit(patch.unit)
  if (patch.preferred_branch_id !== undefined) clean.preferred_branch_id = patch.preferred_branch_id ? Number(patch.preferred_branch_id) : null
  if (patch.preferred_store_id !== undefined) clean.preferred_store_id = patch.preferred_store_id ? Number(patch.preferred_store_id) : null
  if (patch.notes !== undefined) clean.notes = String(patch.notes || '').slice(0, 1000)
  if (patch.target_price_minor !== undefined) clean.target_price_minor = patch.target_price_minor === null ? null : Math.max(0, Math.round(Number(patch.target_price_minor) || 0))
  if (patch.product_name !== undefined) {
    const name = String(patch.product_name || '').trim()
    if (!name) throw new Error('Product name is required.')
    clean.product_name = name
  }
  await shoppingRepo.updateShoppingListItem(itemId, clean)
  return getList(listId)
}

export async function removeListItem(listId, itemId) {
  const existing = await shoppingRepo.getShoppingListItem(itemId)
  if (!existing || Number(existing.list_id) !== Number(listId)) throw new Error('Shopping list item not found.')
  await shoppingRepo.deleteShoppingListItem(itemId)
  return getList(listId)
}

export async function setListItemPurchased(listId, itemId, purchased, { purchasedPrice = null } = {}) {
  const existing = await shoppingRepo.getShoppingListItem(itemId)
  if (!existing || Number(existing.list_id) !== Number(listId)) throw new Error('Shopping list item not found.')
  if (purchased) {
    // Individual purchase check-off records status only (no expense). The
    // actual expense is recorded only on explicit list/cart confirmation.
    await shoppingRepo.updateShoppingListItem(itemId, {
      is_purchased: true,
      purchased_price_minor: purchasedPrice !== null && purchasedPrice !== '' ? parsePriceMinor(purchasedPrice) : existing.purchased_price_minor,
      purchased_at: new Date().toISOString()
    })
  } else {
    await shoppingRepo.updateShoppingListItem(itemId, { is_purchased: false, purchased_price_minor: null, purchased_at: null })
  }
  return getList(listId)
}

export async function duplicateList(listId, { name = null } = {}) {
  const source = await getList(listId)
  if (!source) throw new Error('Shopping list not found.')
  const items = source.items.map(item => ({
    variant_id: item.variant_id,
    product_name: item.product_name,
    brand: item.brand,
    quantity: item.quantity,
    unit: item.unit,
    preferred_store_id: item.preferred_store_id,
    preferred_branch_id: item.preferred_branch_id,
    target_price_minor: item.target_price_minor,
    notes: item.notes
  }))
  return createList({
    name: name || `${source.name} (copy)`,
    categorySlug: source.category_slug,
    sessionId: null,
    budgetMinor: source.budget_minor,
    currency: source.currency,
    notes: source.notes,
    items
  })
}

export async function createListFromPlan(planId, { name = '', budgetMinor = undefined } = {}) {
  const plan = await shoppingRepo.getShoppingPlan(planId)
  if (!plan) throw new Error('Shopping plan not found.')
  const session = await shoppingRepo.getShoppingSession(plan.session_id)
  const items = (plan.items || []).map(item => ({
    variant_id: item.variant_id,
    product_name: item.product_name,
    brand: item.brand,
    quantity: item.quantity,
    unit: item.unit,
    preferred_store_id: item.store_id,
    preferred_branch_id: item.branch_id,
    notes: `From plan: ${item.price_status}${item.is_estimated ? ' (estimated price)' : ''}`
  }))
  return createList({
    name: name || `Shopping list · ${session?.title || plan.strategy}`.slice(0, 160),
    categorySlug: session?.category_slug || 'food_groceries',
    sessionId: plan.session_id,
    budgetMinor: budgetMinor !== undefined ? budgetMinor : plan.budget_minor,
    currency: session?.currency || 'PHP',
    notes: plan.summary,
    items
  })
}

// ---------- Cart ----------

export function calculateCartSummary(items = []) {
  const groupsMap = new Map()
  let subtotal = 0
  let missingCount = 0
  let estimatedCount = 0
  const enriched = []
  for (const raw of items) {
    const packagePrice = raw.package_price_minor ?? raw.line_total_minor ?? null
    const packages = Number(raw.packages) || 1
    const lineTotal = raw.line_total_minor !== null && raw.line_total_minor !== undefined
      ? Number(raw.line_total_minor)
      : packagePrice !== null && packagePrice !== undefined ? Number(packagePrice) * packages : null
    const item = {
      ...raw,
      packages,
      line_total_minor: lineTotal,
      package_price_minor: raw.package_price_minor ?? null,
      normalized_unit: displayUnit(raw.unit || 'pc'),
      price_status_label: priceStatusLabel(raw.price_status || 'unavailable'),
      is_estimated: Boolean(raw.price_status && !isVerifiedPriceStatus(raw.price_status)),
      group_key: groupKey({ ...raw, preferred_store_id: raw.preferred_store_id, preferred_branch_id: raw.preferred_branch_id }),
      group_label: groupLabel({ ...raw, preferred_store_id: raw.preferred_store_id, preferred_branch_id: raw.preferred_branch_id, store_name: raw.store_name, branch_name: raw.branch_name })
    }
    enriched.push(item)
    if (lineTotal === null || lineTotal === undefined) missingCount += 1
    else {
      subtotal += lineTotal
      if (item.is_estimated) estimatedCount += 1
    }
    if (!groupsMap.has(item.group_key)) groupsMap.set(item.group_key, { key: item.group_key, label: item.group_label, items: [], subtotalMinor: 0, missingCount: 0 })
    const group = groupsMap.get(item.group_key)
    group.items.push(item)
    if (lineTotal === null || lineTotal === undefined) group.missingCount += 1
    else group.subtotalMinor += lineTotal
  }
  return {
    items: enriched,
    summary: {
      itemCount: enriched.length,
      subtotalMinor: subtotal,
      missingCount,
      estimatedCount,
      fullyPriced: enriched.length > 0 && missingCount === 0,
      groups: [...groupsMap.values()]
    }
  }
}

export async function getCart(sessionId) {
  const items = await shoppingRepo.listCartItems(sessionId)
  return calculateCartSummary(items)
}

export async function addPlanToCart(sessionId, planId) {
  const plan = await shoppingRepo.getShoppingPlan(planId)
  if (!plan) throw new Error('Shopping plan not found.')
  if (Number(plan.session_id) !== Number(sessionId)) throw new Error('This plan belongs to a different shopping session.')
  await shoppingRepo.clearCart(sessionId)
  for (const item of plan.items || []) {
    await shoppingRepo.addCartItem(sessionId, {
      variant_id: item.variant_id,
      product_name: item.product_name,
      brand: item.brand,
      quantity: item.quantity,
      unit: item.unit,
      packages: item.packages,
      preferred_store_id: item.store_id,
      preferred_branch_id: item.branch_id,
      package_price_minor: item.package_price_minor,
      unit_price_minor: item.unit_price_minor,
      line_total_minor: item.line_total_minor,
      price_observation_id: item.price_observation_id,
      price_status: item.price_status,
      source_key: item.source_key,
      notes: ''
    })
  }
  return getCart(sessionId)
}

export async function updateCartItemQuantity(itemId, quantity) {
  const item = await shoppingRepo.getCartItem(itemId)
  if (!item) throw new Error('Cart item not found.')
  const qty = Number(quantity)
  if (!Number.isFinite(qty) || qty <= 0) throw new Error('Quantity must be greater than zero.')
  const patch = { quantity: qty }
  if (item.variant_id) {
    const variant = await shoppingRepo.getVariant(item.variant_id)
    if (variant) {
      const packages = packagesNeeded(qty, item.unit, variant.package_quantity, variant.unit)
      if (packages !== null) {
        patch.packages = packages
        if (item.package_price_minor !== null && item.package_price_minor !== undefined) patch.line_total_minor = Number(item.package_price_minor) * packages
      }
    }
  }
  await shoppingRepo.updateCartItem(itemId, patch)
  return shoppingRepo.getCartItem(itemId)
}

export async function removeCartItem(itemId) {
  const item = await shoppingRepo.getCartItem(itemId)
  if (!item) return { deleted: false }
  await shoppingRepo.deleteCartItem(itemId)
  return { deleted: true, id: Number(itemId), session_id: item.session_id }
}

export async function clearCart(sessionId) {
  await shoppingRepo.clearCart(sessionId)
  return getCart(sessionId)
}

// ---------- Confirmed purchase -> FinanceService ----------

async function createHistoryFromItems({ sessionId = null, listId = null, shoppingDate, planJson = {}, selectedStores = [], purchasedItems = [], totalMinor, budgetMinor = null, currency = 'PHP', transactionId = null, notes = '' }) {
  return shoppingRepo.createShoppingHistory({
    session_id: sessionId,
    list_id: listId,
    shopping_date: shoppingDate,
    plan_json: planJson,
    selected_stores: selectedStores,
    purchased_items: purchasedItems,
    total_minor: totalMinor,
    is_actual: true,
    budget_minor: budgetMinor,
    currency,
    transaction_id: transactionId,
    notes
  })
}

// Explicitly confirms purchase of a shopping list. Records ONE actual expense
// through FinanceService.saveTransaction and stores a history snapshot.
export async function confirmListPurchase(listId, {
  purchaseDate = todayISO(),
  category = 'Shopping',
  accountId = null,
  notes = '',
  actualPrices = {},
  transactionIdempotencyKey = null,
  now = new Date()
} = {}) {
  const existingHistory = (await shoppingRepo.listShoppingHistory(50)).find(item => Number(item.list_id) === Number(listId) && item.is_actual)
  if (existingHistory && existingHistory.transaction_id) {
    return { alreadyConfirmed: true, history: existingHistory, transactionId: existingHistory.transaction_id, list: await getList(listId, { now }) }
  }
  const list = await getList(listId, { now })
  if (!list) throw new Error('Shopping list not found.')
  if (!list.items.length) throw new Error('Add at least one item before confirming a purchase.')
  const date = isValidISO(purchaseDate) ? purchaseDate : todayISO()
  const purchased = []
  let totalMinor = 0
  const updates = []
  for (const item of list.items) {
    const override = actualPrices[item.id] ?? actualPrices[String(item.id)]
    let lineMinor = null
    if (override !== undefined && override !== null && override !== '') {
      lineMinor = parsePriceMinor(override, list.currency || 'PHP')
    } else if (item.line_total_minor !== null && item.line_total_minor !== undefined && item.price_reason === undefined) {
      lineMinor = Number(item.line_total_minor) + (item.is_purchased_actual ? 0 : 0)
      // For already purchased items with stored purchased_price_minor, line_total_minor is the actual paid amount.
    } else {
      throw new Error(`Enter the actual price paid for "${item.product_name}" before confirming.`)
    }
    if (!Number.isFinite(lineMinor) || lineMinor < 0) throw new Error(`Enter a valid actual price for "${item.product_name}".`)
    totalMinor += lineMinor
    purchased.push({
      item_id: item.id,
      variant_id: item.variant_id,
      product_name: item.product_name,
      brand: item.brand,
      quantity: item.quantity,
      unit: item.unit,
      preferred_branch_id: item.preferred_branch_id,
      preferred_store_id: item.preferred_store_id,
      branch_name: item.branch_name || '',
      store_name: item.store_name || '',
      actual_price_minor: lineMinor,
      price_status: item.price_status,
      source_key: item.source_key || '',
      notes: item.notes || ''
    })
    updates.push({ id: item.id, lineMinor })
  }
  if (totalMinor <= 0) throw new Error('The confirmed purchase total must be greater than zero.')
  const idempotencyKey = transactionIdempotencyKey || `shopping-list-confirm:${list.id}:${date}`
  const transactionId = await saveTransaction({
    type: 'expense',
    amount: toMajor(totalMinor, list.currency || 'PHP'),
    category: category || 'Shopping',
    note: `Shopping: ${list.name}${notes ? ` · ${notes}` : ''}`.slice(0, 240),
    transaction_date: date,
    account_id: accountId || null
  }, { idempotencyKey })
  for (const update of updates) {
    await shoppingRepo.updateShoppingListItem(update.id, {
      is_purchased: true,
      purchased_price_minor: update.lineMinor,
      purchased_at: new Date().toISOString()
    })
  }
  await shoppingRepo.updateShoppingList(list.id, { status: 'completed' })
  const history = await createHistoryFromItems({
    sessionId: list.session_id || null,
    listId: list.id,
    shoppingDate: date,
    planJson: { list_name: list.name, category: list.category_slug, summary: list.summary },
    purchasedItems: purchased,
    totalMinor,
    budgetMinor: list.budget_minor,
    currency: list.currency || 'PHP',
    transactionId,
    notes
  })
  if (list.session_id) {
    await shoppingRepo.updateShoppingSession(list.session_id, {
      status: 'completed', completed_at: new Date().toISOString(), transaction_id: transactionId
    }).catch(() => {})
  }
  return { alreadyConfirmed: false, history, transactionId, list: await getList(list.id, { now }), totalMinor }
}

// Explicitly confirms purchase of the current cart for a session. Requires
// every cart line to have a usable price (or actualPrices override). Records
// one actual expense and a history snapshot; planned cart was never an expense.
export async function confirmCartPurchase(sessionId, {
  purchaseDate = todayISO(),
  category = 'Shopping',
  accountId = null,
  notes = '',
  actualPrices = {},
  transactionIdempotencyKey = null
} = {}) {
  const existingHistory = (await shoppingRepo.listShoppingHistory(50)).find(item => Number(item.session_id) === Number(sessionId) && item.is_actual)
  if (existingHistory && existingHistory.transaction_id) {
    return { alreadyConfirmed: true, history: existingHistory, transactionId: existingHistory.transaction_id, cart: await getCart(sessionId) }
  }
  const session = await shoppingRepo.getShoppingSession(sessionId)
  if (!session) throw new Error('Shopping session not found.')
  const cart = await getCart(sessionId)
  if (!cart.items.length) throw new Error('Your cart is empty.')
  const date = isValidISO(purchaseDate) ? purchaseDate : todayISO()
  const purchased = []
  let totalMinor = 0
  for (const item of cart.items) {
    const override = actualPrices[item.id] ?? actualPrices[String(item.id)]
    let lineMinor = null
    if (override !== undefined && override !== null && override !== '') lineMinor = parsePriceMinor(override, session.currency || 'PHP')
    else if (item.line_total_minor !== null && item.line_total_minor !== undefined) lineMinor = Number(item.line_total_minor)
    else throw new Error(`Enter the actual price paid for "${item.product_name}" before confirming.`)
    totalMinor += lineMinor
    purchased.push({
      cart_item_id: item.id,
      variant_id: item.variant_id,
      product_name: item.product_name,
      brand: item.brand,
      quantity: item.quantity,
      unit: item.unit,
      packages: item.packages,
      preferred_branch_id: item.preferred_branch_id,
      preferred_store_id: item.preferred_store_id,
      branch_name: item.branch_name || '',
      store_name: item.store_name || '',
      actual_price_minor: lineMinor,
      price_status: item.price_status,
      source_key: item.source_key || '',
      notes: item.notes || ''
    })
  }
  if (totalMinor <= 0) throw new Error('The confirmed purchase total must be greater than zero.')
  const idempotencyKey = transactionIdempotencyKey || `shopping-cart-confirm:${session.id}:${date}`
  const transactionId = await saveTransaction({
    type: 'expense',
    amount: toMajor(totalMinor, session.currency || 'PHP'),
    category: category || 'Shopping',
    note: `Shopping: ${session.title}${notes ? ` · ${notes}` : ''}`.slice(0, 240),
    transaction_date: date,
    account_id: accountId || null
  }, { idempotencyKey })
  const selectedStores = await shoppingRepo.listSelectedStores(sessionId)
  const history = await createHistoryFromItems({
    sessionId: session.id,
    listId: null,
    shoppingDate: date,
    planJson: { request_text: session.request_text, category: session.category_slug, requirements: session.requirements, summary: cart.summary, budget_mode: session.budget_mode },
    selectedStores: selectedStores.map(branch => ({
      id: branch.id, name: branch.name, branch_name: branch.branch_name, category_key: branch.category_key, address: branch.address, latitude: branch.latitude, longitude: branch.longitude
    })),
    purchasedItems: purchased,
    totalMinor,
    budgetMinor: session.budget_minor,
    currency: session.currency || 'PHP',
    transactionId,
    notes
  })
  await shoppingRepo.clearCart(sessionId)
  await shoppingRepo.updateShoppingSession(sessionId, { status: 'completed', completed_at: new Date().toISOString(), transaction_id: transactionId })
  return { alreadyConfirmed: false, history, transactionId, totalMinor, cart: await getCart(sessionId) }
}

// ---------- History ----------

export async function listHistory(limit = 50) {
  return shoppingRepo.listShoppingHistory(limit)
}

export async function getHistory(id) {
  return shoppingRepo.getShoppingHistory(id)
}

export async function deleteHistory(id) {
  await shoppingRepo.deleteShoppingHistory(id)
  return { deleted: true, id }
}

export async function reuseHistoryAsList(historyId, { name = '' } = {}) {
  const history = await shoppingRepo.getShoppingHistory(historyId)
  if (!history) throw new Error('Shopping history entry not found.')
  const items = (history.purchased_items || []).map(item => ({
    variant_id: item.variant_id ?? null,
    product_name: item.product_name || 'Item',
    brand: item.brand || '',
    quantity: Number(item.quantity) > 0 ? Number(item.quantity) : 1,
    unit: item.unit || 'pc',
    preferred_store_id: item.preferred_store_id ?? null,
    preferred_branch_id: item.preferred_branch_id ?? null,
    notes: ''
  }))
  return createList({
    name: name || `Repeat shopping · ${history.shopping_date}`,
    categorySlug: history.plan_json?.category || 'food_groceries',
    budgetMinor: history.budget_minor ?? null,
    currency: history.currency || 'PHP',
    notes: `Reused from history #${history.id}.`,
    items
  })
}

export async function getHistoryStats(limit = 200) {
  const rows = await shoppingRepo.listShoppingHistory(limit)
  const actual = rows.filter(row => row.is_actual)
  const totalSpentMinor = actual.reduce((sum, row) => sum + Number(row.total_minor || 0), 0)
  const byMonth = {}
  for (const row of actual) {
    const month = String(row.shopping_date || '').slice(0, 7)
    if (!month) continue
    byMonth[month] = (byMonth[month] || 0) + Number(row.total_minor || 0)
  }
  return {
    entries: rows.length,
    actualCount: actual.length,
    totalSpentMinor,
    averageSpentMinor: actual.length ? Math.round(totalSpentMinor / actual.length) : 0,
    byMonth: Object.entries(byMonth).map(([month, totalMinor]) => ({ month, totalMinor })).sort((a, b) => b.month.localeCompare(a.month))
  }
}
