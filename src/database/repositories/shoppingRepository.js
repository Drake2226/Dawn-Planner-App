// Repository for AI Shopping Intelligence. All money values are integer minor
// units. Provider secrets are intentionally never persisted here.
import { insert, query, run } from 'src/database/connection'
import { classifyRetailerSlug } from 'src/utils/shopping/retailers'
import { nowISO, placeholders, updateById } from './helpers'

function parseJson(value, fallback = {}) {
  if (value && typeof value === 'object') return value
  try {
    const parsed = JSON.parse(value || '')
    return parsed && typeof parsed === 'object' ? parsed : fallback
  } catch {
    return fallback
  }
}

function bool(value) {
  return Boolean(Number(value))
}

function hydrateJson(row, fields = []) {
  if (!row) return null
  const out = { ...row }
  for (const field of fields) out[field] = parseJson(row[field], field === 'requirements' ? [] : {})
  return out
}

function placeholdersFor(values) {
  return placeholders(values.length)
}

// ---------- Categories ----------

export async function listShoppingCategories() {
  return query('SELECT * FROM shopping_categories ORDER BY CASE WHEN parent_slug = \'\' THEN 0 ELSE 1 END, parent_slug, sort_order, name')
}

export async function getShoppingCategoryBySlug(slug) {
  const rows = await query('SELECT * FROM shopping_categories WHERE slug = ?', [slug])
  return rows[0] || null
}

export async function listEstablishmentCategories() {
  return query('SELECT * FROM grocery_establishment_categories ORDER BY sort_order, id')
}

// ---------- Canonical retailers, providers, mappings and sync logs ----------

function hydrateRetailer(row) {
  if (!row) return null
  return {
    ...row,
    is_active: bool(row.is_active),
    api_available: bool(row.api_available),
    source_providers: parseJson(row.source_providers, []),
    supported_price_types: parseJson(row.supported_price_types, ['regular'])
  }
}

export async function listGroceryRetailers({ activeOnly = false } = {}) {
  const rows = await query(
    `SELECT r.*, (SELECT COUNT(*) FROM grocery_store_branches b WHERE b.retailer_id = r.id) AS branch_count
     FROM grocery_retailers r
     ${activeOnly ? 'WHERE r.is_active = 1' : ''}
     ORDER BY r.id`
  )
  return rows.map(row => ({ ...hydrateRetailer(row), branch_count: Number(row.branch_count) || 0 }))
}

export async function getGroceryRetailer(id) {
  const rows = await query('SELECT * FROM grocery_retailers WHERE id = ?', [id])
  return hydrateRetailer(rows[0] || null)
}

export async function getGroceryRetailerBySlug(slug) {
  const rows = await query('SELECT * FROM grocery_retailers WHERE slug = ?', [String(slug || '')])
  return hydrateRetailer(rows[0] || null)
}

export async function updateGroceryRetailer(id, data = {}) {
  const allowed = ['integration_status', 'source_provider', 'source_providers', 'is_active', 'supported_price_types', 'api_available', 'auth_status', 'branch_coverage', 'pricing_scope', 'last_successful_retrieval', 'verification_status', 'notes']
  const clean = {}
  for (const key of allowed) {
    if (data[key] === undefined) continue
    if (['source_providers', 'supported_price_types'].includes(key)) clean[key] = JSON.stringify(data[key] || [])
    else if (['is_active', 'api_available'].includes(key)) clean[key] = data[key] ? 1 : 0
    else clean[key] = data[key]
  }
  if (Object.keys(clean).length) {
    await run(
      `UPDATE grocery_retailers SET ${Object.keys(clean).map(key => `${key} = ?`).join(', ')}, updated_at = ? WHERE id = ?`,
      [...Object.values(clean), nowISO(), id]
    )
  }
  return getGroceryRetailer(id)
}

function hydrateProviderIntegration(row) {
  if (!row) return null
  return {
    ...row,
    enabled: bool(row.enabled),
    config: parseJson(row.config_json, {})
  }
}

export async function listProviderIntegrations() {
  const rows = await query('SELECT * FROM provider_integrations ORDER BY provider_name')
  return rows.map(hydrateProviderIntegration)
}

export async function getProviderIntegration(providerName) {
  const rows = await query('SELECT * FROM provider_integrations WHERE provider_name = ?', [String(providerName || '')])
  return hydrateProviderIntegration(rows[0] || null)
}

export async function upsertProviderIntegration(providerName, data = {}) {
  const existing = await getProviderIntegration(providerName)
  const now = nowISO()
  if (!existing) {
    await run(
      `INSERT OR IGNORE INTO provider_integrations
        (provider_name, provider_type, integration_status, credential_location, monthly_quota, daily_quota,
         requests_used_month, requests_used_day, usage_month, usage_day, last_successful_sync, last_error, enabled, config_json, created_at, updated_at)
       VALUES (?, ?, ?, 'server_env', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        providerName, data.provider_type || 'price_api', data.integration_status || 'disabled',
        data.monthly_quota ?? null, data.daily_quota ?? null,
        data.requests_used_month ?? 0, data.requests_used_day ?? 0,
        data.usage_month || '', data.usage_day || '', data.last_successful_sync || null,
        data.last_error || '', data.enabled ? 1 : 0,
        JSON.stringify(data.config || {}), now, now
      ]
    )
    return getProviderIntegration(providerName)
  }
  const allowed = ['provider_type', 'integration_status', 'monthly_quota', 'daily_quota', 'requests_used_month', 'requests_used_day', 'usage_month', 'usage_day', 'last_successful_sync', 'last_error', 'enabled']
  const clean = {}
  for (const key of allowed) {
    if (data[key] !== undefined) clean[key] = key === 'enabled' ? (data[key] ? 1 : 0) : data[key]
  }
  if (data.config !== undefined) clean.config_json = JSON.stringify(data.config || {})
  if (Object.keys(clean).length) {
    await run(
      `UPDATE provider_integrations SET ${Object.keys(clean).map(key => `${key} = ?`).join(', ')}, updated_at = ? WHERE provider_name = ?`,
      [...Object.values(clean), now, providerName]
    )
  }
  return getProviderIntegration(providerName)
}

export async function createProviderSyncLog(data = {}) {
  const id = await insert(
    `INSERT INTO provider_sync_logs (provider_name, action, status, http_status, credits_charged, duration_ms, message, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      String(data.provider_name || '').slice(0, 80), String(data.action || 'request').slice(0, 80),
      String(data.status || 'ok').slice(0, 40), data.http_status ?? null,
      Math.max(0, Math.round(Number(data.credits_charged) || 0)), Math.max(0, Math.round(Number(data.duration_ms) || 0)),
      String(data.message || '').slice(0, 400), data.created_at || nowISO()
    ]
  )
  return id
}

export async function listProviderSyncLogs({ providerName = '', limit = 50 } = {}) {
  const clauses = ['1 = 1']
  const values = []
  if (providerName) { clauses.push('provider_name = ?'); values.push(providerName) }
  return query(
    `SELECT * FROM provider_sync_logs WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC, id DESC LIMIT ?`,
    [...values, Math.max(1, Number(limit) || 50)]
  )
}

function hydrateMapping(row) {
  if (!row) return null
  return { ...row, match_confidence: Number(row.match_confidence) || 0 }
}

export async function listRetailerProductMappings({ retailerId = null, variantId = null, limit = 200 } = {}) {
  const clauses = ['1 = 1']
  const values = []
  if (retailerId) { clauses.push('m.retailer_id = ?'); values.push(Number(retailerId)) }
  if (variantId) { clauses.push('m.variant_id = ?'); values.push(Number(variantId)) }
  const rows = await query(
    `SELECT m.*, r.name AS retailer_name, r.slug AS retailer_slug, v.name AS variant_name, p.name AS product_name
     FROM retailer_product_mappings m
     JOIN grocery_retailers r ON r.id = m.retailer_id
     LEFT JOIN product_variants v ON v.id = m.variant_id
     LEFT JOIN products p ON p.id = m.product_id
     WHERE ${clauses.join(' AND ')} ORDER BY m.updated_at DESC, m.id DESC LIMIT ?`,
    [...values, Math.max(1, Number(limit) || 200)]
  )
  return rows.map(hydrateMapping)
}

export async function upsertRetailerProductMapping(data = {}) {
  const now = nowISO()
  const retailerId = Number(data.retailer_id)
  const externalId = String(data.external_product_id || '').trim().slice(0, 200)
  if (!retailerId || !externalId) throw new Error('Retailer and external product ID are required.')
  const existing = (await query(
    'SELECT * FROM retailer_product_mappings WHERE retailer_id = ? AND external_product_id = ? LIMIT 1',
    [retailerId, externalId]
  ))[0]
  const payload = {
    product_id: data.product_id ?? null,
    variant_id: data.variant_id ?? null,
    external_product_name: String(data.external_product_name || '').slice(0, 240),
    external_product_url: String(data.external_product_url || '').slice(0, 700),
    match_method: ['barcode', 'brand_name', 'normalized_name', 'manual'].includes(data.match_method) ? data.match_method : 'manual',
    match_confidence: Math.max(0, Math.min(1, Number(data.match_confidence) || 0)),
    updated_at: now
  }
  if (existing) {
    const keys = Object.keys(payload)
    await run(
      `UPDATE retailer_product_mappings SET ${keys.map(key => `${key} = ?`).join(', ')} WHERE id = ?`,
      [...keys.map(key => payload[key]), existing.id]
    )
    const rows = await query('SELECT * FROM retailer_product_mappings WHERE id = ?', [existing.id])
    return hydrateMapping(rows[0])
  }
  const id = await insert(
    `INSERT INTO retailer_product_mappings
      (retailer_id, product_id, variant_id, external_product_id, external_product_name, external_product_url, match_method, match_confidence, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [retailerId, payload.product_id, payload.variant_id, externalId, payload.external_product_name, payload.external_product_url, payload.match_method, payload.match_confidence, now, now]
  )
  const rows = await query('SELECT * FROM retailer_product_mappings WHERE id = ?', [id])
  return hydrateMapping(rows[0])
}

export async function deleteRetailerProductMapping(id) {
  await run('DELETE FROM retailer_product_mappings WHERE id = ?', [id])
}

// ---------- Stores and branches ----------

function hydrateBranch(row) {
  if (!row) return null
  return {
    ...row,
    latitude: row.latitude === null || row.latitude === undefined ? null : Number(row.latitude),
    longitude: row.longitude === null || row.longitude === undefined ? null : Number(row.longitude),
    metadata: parseJson(row.metadata, {}),
    store_name: row.store_name || row.name || ''
  }
}

export async function listGroceryStores() {
  return query('SELECT * FROM grocery_stores ORDER BY name COLLATE NOCASE')
}

export async function getGroceryStore(id) {
  const rows = await query('SELECT * FROM grocery_stores WHERE id = ?', [id])
  return rows[0] ? { ...rows[0], metadata: parseJson(rows[0].metadata, {}) } : null
}

export async function getOrCreateGroceryStore({ name, brand_key = 'other_grocery', website = '', contact = '' } = {}) {
  const cleanName = String(name || '').trim() || 'Grocery store'
  const existing = await query('SELECT * FROM grocery_stores WHERE LOWER(name) = LOWER(?) ORDER BY id LIMIT 1', [cleanName])
  if (existing[0]) {
    const updates = []
    const values = []
    if (website && !existing[0].website) { updates.push('website = ?'); values.push(String(website).slice(0, 300)) }
    if (contact && !existing[0].contact) { updates.push('contact = ?'); values.push(String(contact).slice(0, 120)) }
    if (updates.length) {
      updates.push('updated_at = ?')
      values.push(nowISO(), existing[0].id)
      await run(`UPDATE grocery_stores SET ${updates.join(', ')} WHERE id = ?`, values)
    }
    return getGroceryStore(existing[0].id)
  }
  const now = nowISO()
  const id = await insert(
    `INSERT INTO grocery_stores (brand_key, name, website, contact, notes, metadata, created_at, updated_at)
     VALUES (?, ?, ?, ?, '', '{}', ?, ?)`,
    [brand_key, cleanName.slice(0, 160), String(website || '').slice(0, 300), String(contact || '').slice(0, 120), now, now]
  )
  return getGroceryStore(id)
}

export async function getBranch(id) {
  const rows = await query(
    `SELECT b.*, s.name AS store_name, s.website AS store_website, s.brand_key AS store_brand_key,
            r.name AS retailer_name, r.slug AS retailer_slug
     FROM grocery_store_branches b
     LEFT JOIN grocery_stores s ON s.id = b.store_id
     LEFT JOIN grocery_retailers r ON r.id = b.retailer_id
     WHERE b.id = ?`,
    [id]
  )
  return hydrateBranch(rows[0] || null)
}

export async function getBranchByExternalId(source, externalId) {
  if (!source || !externalId) return null
  const rows = await query(
    `SELECT b.*, s.name AS store_name, s.website AS store_website, s.brand_key AS store_brand_key
     FROM grocery_store_branches b LEFT JOIN grocery_stores s ON s.id = b.store_id
     WHERE b.source = ? AND b.external_id = ? LIMIT 1`,
    [source, externalId]
  )
  return hydrateBranch(rows[0] || null)
}

export async function upsertGroceryBranch(candidate = {}) {
  const source = String(candidate.source || 'openstreetmap').slice(0, 40)
  const externalId = String(candidate.external_id || '').slice(0, 160)
  const categoryKey = ['puregold', 'robinsons_supermarket', 'sm_supermarket', 'other_grocery'].includes(candidate.category_key)
    ? candidate.category_key : 'other_grocery'
  const brandStoreName = categoryKey === 'puregold' ? 'Puregold'
    : categoryKey === 'robinsons_supermarket' ? 'Robinsons Supermarket'
      : categoryKey === 'sm_supermarket' ? 'SM Supermarket'
        : (candidate.store_name || candidate.name || 'Grocery store')
  const store = candidate.store_id
    ? await getGroceryStore(candidate.store_id)
    : await getOrCreateGroceryStore({
        name: brandStoreName,
        brand_key: categoryKey,
        website: candidate.website || ''
      })
  const existing = externalId ? await getBranchByExternalId(source, externalId) : null
  const now = nowISO()
  const retailerSlug = candidate.retailer_slug || classifyRetailerSlug(
    [candidate.name, candidate.store_name, candidate.branch_name, brandStoreName].filter(Boolean).join(' '),
    categoryKey
  )
  const retailer = candidate.retailer_id ? null : await getGroceryRetailerBySlug(retailerSlug)
  const payload = {
    store_id: store?.id || null,
    retailer_id: candidate.retailer_id ?? retailer?.id ?? null,
    category_key: categoryKey,
    name: String(candidate.name || store?.name || 'Grocery store').slice(0, 180),
    branch_name: String(candidate.branch_name || '').slice(0, 160),
    address: String(candidate.address || '').slice(0, 400),
    latitude: candidate.latitude === null || candidate.latitude === undefined || candidate.latitude === '' ? null : Number(candidate.latitude),
    longitude: candidate.longitude === null || candidate.longitude === undefined || candidate.longitude === '' ? null : Number(candidate.longitude),
    phone: String(candidate.phone || '').slice(0, 120),
    website: String(candidate.website || '').slice(0, 300),
    opening_hours: String(candidate.opening_hours || '').slice(0, 240),
    opening_hours_source: String(candidate.opening_hours_source || '').slice(0, 160),
    business_status: String(candidate.business_status || '').slice(0, 60),
    source,
    source_url: String(candidate.source_url || '').slice(0, 400),
    external_id: externalId,
    metadata: JSON.stringify(candidate.metadata || {}),
    updated_at: now
  }
  if (payload.latitude !== null && !Number.isFinite(payload.latitude)) payload.latitude = null
  if (payload.longitude !== null && !Number.isFinite(payload.longitude)) payload.longitude = null
  if (existing) {
    const keys = Object.keys(payload)
    await run(
      `UPDATE grocery_store_branches SET ${keys.map(key => `${key} = ?`).join(', ')} WHERE id = ?`,
      [...keys.map(key => payload[key]), existing.id]
    )
    return getBranch(existing.id)
  }
  const id = await insert(
    `INSERT INTO grocery_store_branches
      (store_id, retailer_id, category_key, name, branch_name, address, latitude, longitude, phone, website, opening_hours,
       opening_hours_source, business_status, source, source_url, external_id, price_sync_status, metadata, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unavailable', ?, ?, ?)`,
    [
      payload.store_id, payload.retailer_id, payload.category_key, payload.name, payload.branch_name, payload.address, payload.latitude, payload.longitude,
      payload.phone, payload.website, payload.opening_hours, payload.opening_hours_source, payload.business_status, payload.source,
      payload.source_url, payload.external_id, payload.metadata, now, now
    ]
  )
  return getBranch(id)
}

export async function listGroceryBranches({ categoryKey = '', search = '', limit = 300 } = {}) {
  const clauses = ['1 = 1']
  const values = []
  if (categoryKey) {
    clauses.push('b.category_key = ?')
    values.push(categoryKey)
  }
  if (String(search || '').trim()) {
    const like = `%${String(search).trim().toLowerCase()}%`
    clauses.push('(LOWER(b.name) LIKE ? OR LOWER(b.branch_name) LIKE ? OR LOWER(b.address) LIKE ?)')
    values.push(like, like, like)
  }
  const rows = await query(
    `SELECT b.*, s.name AS store_name, s.website AS store_website, s.brand_key AS store_brand_key,
            r.name AS retailer_name, r.slug AS retailer_slug
     FROM grocery_store_branches b
     LEFT JOIN grocery_stores s ON s.id = b.store_id
     LEFT JOIN grocery_retailers r ON r.id = b.retailer_id
     WHERE ${clauses.join(' AND ')}
     ORDER BY COALESCE(r.id, 99), b.name COLLATE NOCASE LIMIT ?`,
    [...values, Math.max(1, Number(limit) || 300)]
  )
  return rows.map(hydrateBranch)
}

// Simple bounding-box query; callers compute exact Haversine distance/sort.
export async function listBranchesInBoundingBox({ minLat, maxLat, minLng, maxLng, limit = 400 }) {
  const rows = await query(
    `SELECT b.*, s.name AS store_name, s.website AS store_website, s.brand_key AS store_brand_key,
            r.name AS retailer_name, r.slug AS retailer_slug
     FROM grocery_store_branches b
     LEFT JOIN grocery_stores s ON s.id = b.store_id
     LEFT JOIN grocery_retailers r ON r.id = b.retailer_id
     WHERE b.latitude IS NOT NULL AND b.longitude IS NOT NULL
       AND b.latitude BETWEEN ? AND ? AND b.longitude BETWEEN ? AND ?
     ORDER BY b.id LIMIT ?`,
    [Number(minLat), Number(maxLat), Number(minLng), Number(maxLng), Math.max(1, Math.min(2000, Number(limit) || 1000))]
  )
  return rows.map(hydrateBranch)
}

export async function updateBranchPriceSync(id, status, timestamp = null) {
  await run(
    `UPDATE grocery_store_branches SET price_sync_status = ?, last_price_sync_at = ?, updated_at = ? WHERE id = ?`,
    [status, timestamp, nowISO(), id]
  )
  return getBranch(id)
}

export async function countBranchesByCategory() {
  const rows = await query('SELECT category_key, COUNT(*) AS total FROM grocery_store_branches GROUP BY category_key')
  return Object.fromEntries(rows.map(row => [row.category_key, Number(row.total) || 0]))
}

// ---------- Products and variants ----------

export async function createProduct(data = {}) {
  const now = nowISO()
  const id = await insert(
    `INSERT INTO products (name, brand, category_slug, description, image_url, unit, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      String(data.name || '').trim().slice(0, 200),
      String(data.brand || '').trim().slice(0, 120),
      String(data.category_slug || 'other').trim().slice(0, 80),
      String(data.description || '').slice(0, 2000),
      String(data.image_url || '').slice(0, 500),
      String(data.unit || 'pc').trim().slice(0, 20),
      now, now
    ]
  )
  return getProduct(id)
}

export async function updateProduct(id, data = {}) {
  const allowed = ['name', 'brand', 'category_slug', 'description', 'image_url', 'unit']
  const clean = {}
  for (const key of allowed) if (data[key] !== undefined) clean[key] = data[key]
  await updateById('products', allowed, id, clean)
  return getProduct(id)
}

export async function getProduct(id) {
  const rows = await query('SELECT * FROM products WHERE id = ?', [id])
  return rows[0] || null
}

export async function listProducts({ categorySlug = '', search = '', limit = 200 } = {}) {
  const clauses = ['1 = 1']
  const values = []
  if (categorySlug) {
    clauses.push('(p.category_slug = ? OR p.category_slug LIKE ?)')
    values.push(categorySlug, `${categorySlug}%`)
  }
  if (String(search || '').trim()) {
    const like = `%${String(search).trim().toLowerCase()}%`
    clauses.push('(LOWER(p.name) LIKE ? OR LOWER(p.brand) LIKE ? OR EXISTS (SELECT 1 FROM product_variants v WHERE v.product_id = p.id AND (LOWER(v.barcode) LIKE ? OR LOWER(v.sku) LIKE ?)))')
    values.push(like, like, like, like)
  }
  return query(
    `SELECT p.* FROM products p WHERE ${clauses.join(' AND ')} ORDER BY p.name COLLATE NOCASE LIMIT ?`,
    [...values, Math.max(1, Number(limit) || 200)]
  )
}

function hydrateVariant(row) {
  if (!row) return null
  return {
    ...row,
    package_quantity: Number(row.package_quantity) || 1,
    weight_grams: row.weight_grams === null || row.weight_grams === undefined ? null : Number(row.weight_grams),
    volume_ml: row.volume_ml === null || row.volume_ml === undefined ? null : Number(row.volume_ml),
    specifications: parseJson(row.specifications, {}),
    is_active: bool(row.is_active),
    product_name: row.product_name || row.name || '',
    brand: row.brand || '',
    category_slug: row.category_slug || 'other'
  }
}

const VARIANT_SELECT = `
  SELECT v.*, p.name AS product_name, p.brand AS brand, p.category_slug AS category_slug,
         p.description AS product_description, p.image_url AS product_image_url
  FROM product_variants v JOIN products p ON p.id = v.product_id`

export async function createVariant(productId, data = {}) {
  const now = nowISO()
  const id = await insert(
    `INSERT INTO product_variants
      (product_id, name, variant_label, package_quantity, unit, weight_grams, volume_ml, barcode, sku,
       retailer_product_id, specifications, image_url, is_active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      productId,
      String(data.name || '').slice(0, 200),
      String(data.variant_label || '').slice(0, 120),
      Math.max(0.0001, Number(data.package_quantity) || 1),
      String(data.unit || 'pc').slice(0, 20),
      data.weight_grams === null || data.weight_grams === undefined ? null : Number(data.weight_grams),
      data.volume_ml === null || data.volume_ml === undefined ? null : Number(data.volume_ml),
      String(data.barcode || '').trim().slice(0, 80),
      String(data.sku || '').trim().slice(0, 100),
      String(data.retailer_product_id || '').trim().slice(0, 100),
      JSON.stringify(data.specifications || {}),
      String(data.image_url || '').slice(0, 500),
      data.is_active === false ? 0 : 1,
      now, now
    ]
  )
  return getVariant(id)
}

export async function updateVariant(id, data = {}) {
  const allowed = ['name', 'variant_label', 'package_quantity', 'unit', 'weight_grams', 'volume_ml', 'barcode', 'sku', 'retailer_product_id', 'specifications', 'image_url', 'is_active']
  const clean = {}
  for (const key of allowed) {
    if (data[key] === undefined) continue
    if (key === 'specifications') clean[key] = JSON.stringify(data[key] || {})
    else if (key === 'is_active') clean[key] = data[key] ? 1 : 0
    else clean[key] = data[key]
  }
  await updateById('product_variants', allowed, id, clean)
  return getVariant(id)
}

export async function getVariant(id) {
  const rows = await query(`${VARIANT_SELECT} WHERE v.id = ?`, [id])
  return hydrateVariant(rows[0] || null)
}

export async function listVariants({ productId = null, categorySlug = '', queryText = '', limit = 300 } = {}) {
  const clauses = ['v.is_active = 1']
  const values = []
  if (productId) {
    clauses.push('v.product_id = ?')
    values.push(productId)
  }
  if (categorySlug) {
    clauses.push('(p.category_slug = ? OR p.category_slug LIKE ?)')
    values.push(categorySlug, `${categorySlug}%`)
  }
  if (String(queryText || '').trim()) {
    const like = `%${String(queryText).trim().toLowerCase()}%`
    clauses.push('(LOWER(p.name) LIKE ? OR LOWER(p.brand) LIKE ? OR LOWER(v.name) LIKE ? OR LOWER(v.variant_label) LIKE ? OR LOWER(v.barcode) LIKE ? OR LOWER(v.sku) LIKE ?)')
    values.push(like, like, like, like, like, like)
  }
  const rows = await query(`${VARIANT_SELECT} WHERE ${clauses.join(' AND ')} ORDER BY p.name COLLATE NOCASE, v.id LIMIT ?`, [...values, Math.max(1, Number(limit) || 300)])
  return rows.map(hydrateVariant)
}

export async function createProductIdentifier({ variant_id, type, value, normalized_value, source = '' }) {
  const id = await insert(
    `INSERT OR IGNORE INTO product_identifiers (variant_id, type, value, normalized_value, source, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [variant_id, type, String(value || ''), String(normalized_value || value || ''), String(source || ''), nowISO()]
  )
  return id
}

export async function findVariantByIdentifier(type, normalizedValue) {
  const rows = await query(
    `SELECT i.variant_id FROM product_identifiers i WHERE i.type = ? AND i.normalized_value = ? LIMIT 1`,
    [type, String(normalizedValue || '')]
  )
  if (!rows[0]) return null
  return getVariant(rows[0].variant_id)
}

export async function getVariantIdentifiers(variantId) {
  return query('SELECT * FROM product_identifiers WHERE variant_id = ? ORDER BY id', [variantId])
}

// ---------- Price observations ----------

function hydrateObservation(row) {
  if (!row) return null
  return {
    ...row,
    price_minor: Number(row.price_minor) || 0,
    price_per_unit_minor: row.price_per_unit_minor === null || row.price_per_unit_minor === undefined ? null : Number(row.price_per_unit_minor),
    quantity: Number(row.quantity) || 1,
    is_branch_specific: bool(row.is_branch_specific)
  }
}

function optionalMinor(value) {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) && number >= 0 ? Math.round(number) : null
}

export async function createPriceObservation(data = {}) {
  const now = nowISO()
  const id = await insert(
    `INSERT INTO price_observations
      (product_id, variant_id, store_id, branch_id, retailer_id, establishment_category_key, price_minor, currency, price_per_unit_minor,
       regular_price_minor, promotional_price_minor, member_price_minor, unit, quantity, observation_timestamp, published_at,
       retrieved_at, verified_at, verification_status, verification_state, availability_status, source_key, source_record_id,
       source_url, retailer_url, is_branch_specific, pricing_scope, price_location, price_channel, valid_until, cache_expires_at,
       source_attribution, retention_policy, notes, submitted_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.product_id, data.variant_id, data.store_id ?? null, data.branch_id ?? null, data.retailer_id ?? null,
      data.establishment_category_key || 'other_grocery', Math.max(0, Math.round(Number(data.price_minor) || 0)),
      String(data.currency || 'PHP').toUpperCase().slice(0, 8),
      optionalMinor(data.price_per_unit_minor),
      optionalMinor(data.regular_price_minor), optionalMinor(data.promotional_price_minor), optionalMinor(data.member_price_minor),
      String(data.unit || 'pc').slice(0, 20), Math.max(0.0001, Number(data.quantity) || 1),
      data.observation_timestamp || now, data.published_at || null, data.retrieved_at || now, data.verified_at || null,
      data.verification_status || 'unverified', String(data.verification_state || '').slice(0, 60), data.availability_status || 'unknown',
      String(data.source_key || 'manual').slice(0, 60), String(data.source_record_id || '').slice(0, 160),
      String(data.source_url || '').slice(0, 500), String(data.retailer_url || '').slice(0, 700),
      data.branch_id && data.is_branch_specific !== false ? 1 : 0,
      String(data.pricing_scope || 'unknown').slice(0, 40), String(data.price_location || '').slice(0, 240),
      String(data.price_channel || '').slice(0, 40), data.valid_until || null, data.cache_expires_at || null,
      String(data.source_attribution || '').slice(0, 500), String(data.retention_policy || 'durable').slice(0, 40),
      String(data.notes || '').slice(0, 1000), String(data.submitted_by || '').slice(0, 120), now
    ]
  )
  return getPriceObservation(id)
}

export async function getPriceObservation(id) {
  const rows = await query(
    `SELECT o.*, v.name AS variant_name, p.name AS product_name, p.brand AS brand,
            b.name AS branch_name, b.address AS branch_address, b.latitude AS branch_latitude, b.longitude AS branch_longitude,
            b.category_key AS branch_category_key
     FROM price_observations o
     JOIN product_variants v ON v.id = o.variant_id
     JOIN products p ON p.id = o.product_id
     LEFT JOIN grocery_store_branches b ON b.id = o.branch_id
     WHERE o.id = ?`,
    [id]
  )
  return hydrateObservation(rows[0] || null)
}

export async function findObservationBySourceRecord(sourceKey, sourceRecordId, variantId = null, branchId = null) {
  if (!sourceRecordId) return null
  const clauses = ['source_key = ?', 'source_record_id = ?']
  const values = [sourceKey, sourceRecordId]
  if (variantId !== null && variantId !== undefined) { clauses.push('variant_id = ?'); values.push(variantId) }
  if (branchId !== null && branchId !== undefined) { clauses.push('branch_id = ?'); values.push(branchId) }
  const rows = await query(`SELECT id FROM price_observations WHERE ${clauses.join(' AND ')} ORDER BY id DESC LIMIT 1`, values)
  return rows[0] ? getPriceObservation(rows[0].id) : null
}

export async function listObservations({ variantIds = [], variantId = null, branchId = null, retailerId = null, categoryKey = '', sourceKey = '', limit = 300 } = {}) {
  const clauses = ['1 = 1']
  const values = []
  const ids = Array.isArray(variantIds) ? variantIds.map(Number).filter(Number.isFinite) : []
  if (variantId !== null && variantId !== undefined) {
    clauses.push('o.variant_id = ?')
    values.push(Number(variantId))
  } else if (ids.length) {
    clauses.push(`o.variant_id IN (${placeholdersFor(ids)})`)
    values.push(...ids)
  }
  if (branchId !== null && branchId !== undefined) {
    clauses.push('o.branch_id = ?')
    values.push(Number(branchId))
  }
  if (retailerId !== null && retailerId !== undefined) {
    clauses.push('o.retailer_id = ?')
    values.push(Number(retailerId))
  }
  if (categoryKey) {
    clauses.push('o.establishment_category_key = ?')
    values.push(categoryKey)
  }
  if (sourceKey) {
    clauses.push('o.source_key = ?')
    values.push(sourceKey)
  }
  const rows = await query(
    `SELECT o.*, v.name AS variant_name, v.package_quantity AS package_quantity, v.variant_label AS variant_label,
            p.name AS product_name, p.brand AS brand, p.category_slug AS category_slug, p.image_url AS product_image_url,
            b.name AS branch_name, b.branch_name AS branch_label, b.address AS branch_address,
            b.latitude AS branch_latitude, b.longitude AS branch_longitude, b.category_key AS branch_category_key,
            b.store_id AS branch_store_id
     FROM price_observations o
     JOIN product_variants v ON v.id = o.variant_id
     JOIN products p ON p.id = o.product_id
     LEFT JOIN grocery_store_branches b ON b.id = o.branch_id
     WHERE ${clauses.join(' AND ')}
     ORDER BY o.observation_timestamp DESC, o.id DESC LIMIT ?`,
    [...values, Math.max(1, Number(limit) || 300)]
  )
  return rows.map(hydrateObservation)
}

export async function listObservationHistory(variantId, { branchId = null, limit = 100 } = {}) {
  const clauses = ['o.variant_id = ?']
  const values = [Number(variantId)]
  if (branchId !== null && branchId !== undefined && branchId !== '') {
    clauses.push('o.branch_id = ?')
    values.push(Number(branchId))
  }
  const rows = await query(
    `SELECT o.*, b.name AS branch_name, b.branch_name AS branch_label
     FROM price_observations o LEFT JOIN grocery_store_branches b ON b.id = o.branch_id
     WHERE ${clauses.join(' AND ')}
     ORDER BY o.observation_timestamp ASC, o.id ASC LIMIT ?`,
    [...values, Math.max(1, Number(limit) || 100)]
  )
  return rows.map(hydrateObservation)
}

export async function listAllObservationsForBranchSync(branchId) {
  return query('SELECT DISTINCT variant_id FROM price_observations WHERE branch_id = ?', [branchId])
}

// ---------- Community submissions ----------

export async function createCommunitySubmission(data = {}) {
  const id = await insert(
    `INSERT INTO community_price_submissions
      (product_name, brand, variant_label, category_slug, barcode, store_id, branch_id, establishment_category_key,
       price_minor, promotional_price_minor, currency, quantity, unit, observation_date, receipt_image_ref, shelf_image_ref,
       notes, status, verification_note, submitted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', '', ?)`,
    [
      String(data.product_name || '').trim().slice(0, 160), String(data.brand || '').trim().slice(0, 120),
      String(data.variant_label || '').trim().slice(0, 120), String(data.category_slug || 'food_groceries').slice(0, 80),
      String(data.barcode || '').trim().slice(0, 80), data.store_id ?? null, data.branch_id ?? null,
      data.establishment_category_key || 'other_grocery', Math.max(0, Math.round(Number(data.price_minor) || 0)),
      optionalMinor(data.promotional_price_minor),
      String(data.currency || 'PHP').toUpperCase().slice(0, 8), Math.max(0.0001, Number(data.quantity) || 1),
      String(data.unit || 'pc').slice(0, 20), String(data.observation_date || nowISO().slice(0, 10)).slice(0, 10),
      String(data.receipt_image_ref || '').slice(0, 500), String(data.shelf_image_ref || '').slice(0, 500),
      String(data.notes || '').slice(0, 1000), nowISO()
    ]
  )
  return getCommunitySubmission(id)
}

export async function getCommunitySubmission(id) {
  const rows = await query(
    `SELECT c.*, b.name AS branch_name, s.name AS store_name
     FROM community_price_submissions c
     LEFT JOIN grocery_store_branches b ON b.id = c.branch_id
     LEFT JOIN grocery_stores s ON s.id = c.store_id
     WHERE c.id = ?`,
    [id]
  )
  return rows[0] || null
}

export async function listCommunitySubmissions({ status = '', limit = 100 } = {}) {
  const clauses = ['1 = 1']
  const values = []
  if (status) { clauses.push('c.status = ?'); values.push(status) }
  const rows = await query(
    `SELECT c.*, b.name AS branch_name, s.name AS store_name
     FROM community_price_submissions c
     LEFT JOIN grocery_store_branches b ON b.id = c.branch_id
     LEFT JOIN grocery_stores s ON s.id = c.store_id
     WHERE ${clauses.join(' AND ')} ORDER BY c.submitted_at DESC, c.id DESC LIMIT ?`,
    [...values, Math.max(1, Number(limit) || 100)]
  )
  return rows
}

export async function updateCommunitySubmission(id, data = {}) {
  const allowed = ['status', 'verification_note', 'reviewed_at', 'resulting_observation_id', 'evidence_request_note', 'verified_by', 'verified_at']
  const clean = {}
  for (const key of allowed) if (data[key] !== undefined) clean[key] = data[key]
  if (!Object.keys(clean).length) return getCommunitySubmission(id)
  await run(
    `UPDATE community_price_submissions SET ${Object.keys(clean).map(key => `${key} = ?`).join(', ')} WHERE id = ?`,
    [...Object.values(clean), id]
  )
  return getCommunitySubmission(id)
}

// ---------- Shopping sessions ----------

function hydrateSession(row) {
  if (!row) return null
  return {
    ...row,
    budget_minor: row.budget_minor === null || row.budget_minor === undefined ? null : Number(row.budget_minor),
    requirements: parseJson(row.requirements, []),
    location: parseJson(row.location, {}),
    context: parseJson(row.context, {}),
    selected_store_ids: parseJson(row.selected_store_ids, [])
  }
}

export async function createShoppingSession(data = {}) {
  const now = nowISO()
  const id = await insert(
    `INSERT INTO shopping_sessions
      (title, category_slug, status, budget_minor, currency, budget_mode, request_text, requirements, location, context, selected_store_ids, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      String(data.title || 'Shopping session').slice(0, 160), String(data.category_slug || 'food_groceries').slice(0, 80),
      ['draft', 'planned', 'saved', 'completed', 'cancelled'].includes(data.status) ? data.status : 'draft',
      data.budget_minor === null || data.budget_minor === undefined ? null : Math.max(0, Math.round(Number(data.budget_minor) || 0)),
      String(data.currency || 'PHP').toUpperCase().slice(0, 8),
      data.budget_mode === 'flexible' ? 'flexible' : 'strict', String(data.request_text || '').slice(0, 2000),
      JSON.stringify(data.requirements || []), JSON.stringify(data.location || {}), JSON.stringify(data.context || {}),
      JSON.stringify(data.selected_store_ids || []), now, now
    ]
  )
  return getShoppingSession(id)
}

export async function getShoppingSession(id) {
  const rows = await query('SELECT * FROM shopping_sessions WHERE id = ?', [id])
  return hydrateSession(rows[0] || null)
}

export async function listShoppingSessions(limit = 30) {
  const rows = await query('SELECT * FROM shopping_sessions ORDER BY updated_at DESC, id DESC LIMIT ?', [Math.max(1, Number(limit) || 30)])
  return rows.map(hydrateSession)
}

export async function updateShoppingSession(id, data = {}) {
  const allowed = ['title', 'category_slug', 'status', 'budget_minor', 'currency', 'budget_mode', 'request_text', 'requirements', 'location', 'context', 'selected_store_ids', 'completed_at', 'transaction_id']
  const clean = {}
  for (const key of allowed) {
    if (data[key] === undefined) continue
    if (['requirements', 'location', 'context', 'selected_store_ids'].includes(key)) clean[key] = JSON.stringify(data[key] || (key === 'requirements' || key === 'selected_store_ids' ? [] : {}))
    else clean[key] = data[key]
  }
  if (Object.keys(clean).length) {
    await run(
      `UPDATE shopping_sessions SET ${Object.keys(clean).map(key => `${key} = ?`).join(', ')}, updated_at = ? WHERE id = ?`,
      [...Object.values(clean), nowISO(), id]
    )
  }
  return getShoppingSession(id)
}

export async function deleteShoppingSession(id) {
  await run('DELETE FROM shopping_sessions WHERE id = ?', [id])
}

// ---------- Selected stores ----------

export async function addSelectedStore(sessionId, branchId) {
  await run('INSERT OR IGNORE INTO user_selected_stores (session_id, branch_id, created_at) VALUES (?, ?, ?)', [sessionId, branchId, nowISO()])
}

export async function removeSelectedStore(sessionId, branchId) {
  await run('DELETE FROM user_selected_stores WHERE session_id = ? AND branch_id = ?', [sessionId, branchId])
}

export async function clearSelectedStores(sessionId) {
  await run('DELETE FROM user_selected_stores WHERE session_id = ?', [sessionId])
}

export async function listSelectedStores(sessionId) {
  const rows = await query(
    `SELECT b.*, s.name AS store_name, s.website AS store_website, s.brand_key AS store_brand_key
     FROM user_selected_stores u JOIN grocery_store_branches b ON b.id = u.branch_id
     LEFT JOIN grocery_stores s ON s.id = b.store_id
     WHERE u.session_id = ?
     ORDER BY CASE b.category_key WHEN 'puregold' THEN 1 WHEN 'robinsons_supermarket' THEN 2 WHEN 'sm_supermarket' THEN 3 ELSE 4 END,
              b.name COLLATE NOCASE`,
    [sessionId]
  )
  return rows.map(hydrateBranch)
}

// ---------- Plans ----------

function hydratePlan(row) {
  if (!row) return null
  return {
    ...row,
    plan_json: parseJson(row.plan_json, {}),
    is_fully_priced: bool(row.is_fully_priced)
  }
}

export async function createShoppingPlan(data = {}, items = []) {
  const now = nowISO()
  const id = await insert(
    `INSERT INTO shopping_plans
      (session_id, strategy, summary, budget_minor, estimated_total_minor, transport_estimate_minor, remaining_budget_minor,
       is_fully_priced, missing_price_count, provider_name, model, source, plan_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.session_id, String(data.strategy || 'single_store').slice(0, 60), String(data.summary || '').slice(0, 4000),
      data.budget_minor ?? null, data.estimated_total_minor ?? null, Math.max(0, Math.round(Number(data.transport_estimate_minor) || 0)),
      data.remaining_budget_minor ?? null, data.is_fully_priced ? 1 : 0, Math.max(0, Number(data.missing_price_count) || 0),
      String(data.provider_name || '').slice(0, 120), String(data.model || '').slice(0, 120),
      data.source === 'ai' ? 'ai' : 'local', JSON.stringify(data.plan_json || {}), now, now
    ]
  )
  let sortOrder = 0
  for (const item of items || []) {
    await insert(
      `INSERT INTO shopping_plan_items
        (plan_id, variant_id, product_name, brand, store_id, branch_id, quantity, unit, packages, package_price_minor, unit_price_minor,
         line_total_minor, price_observation_id, price_status, source_key, is_estimated, sort_order, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id, item.variant_id ?? null, String(item.product_name || 'Item').slice(0, 240), String(item.brand || '').slice(0, 120),
        item.store_id ?? null, item.branch_id ?? null, Number(item.quantity) || 1, String(item.unit || 'pc').slice(0, 20),
        Number(item.packages) || 1, item.package_price_minor ?? null, item.unit_price_minor ?? null, item.line_total_minor ?? null,
        item.price_observation_id ?? null, String(item.price_status || 'unavailable').slice(0, 40), String(item.source_key || '').slice(0, 60),
        item.is_estimated ? 1 : 0, sortOrder++, now
      ]
    )
  }
  return getShoppingPlan(id)
}

export async function getShoppingPlan(id) {
  const rows = await query('SELECT * FROM shopping_plans WHERE id = ?', [id])
  if (!rows[0]) return null
  const plan = hydratePlan(rows[0])
  const items = await query('SELECT * FROM shopping_plan_items WHERE plan_id = ? ORDER BY sort_order ASC, id ASC', [id])
  plan.items = items.map(item => ({ ...item, is_estimated: bool(item.is_estimated) }))
  return plan
}

export async function listShoppingPlans(sessionId, limit = 20) {
  const rows = await query('SELECT * FROM shopping_plans WHERE session_id = ? ORDER BY created_at DESC, id DESC LIMIT ?', [sessionId, Math.max(1, Number(limit) || 20)])
  return rows.map(hydratePlan)
}

export async function deleteShoppingPlan(id) {
  await run('DELETE FROM shopping_plans WHERE id = ?', [id])
}

// ---------- Shopping lists ----------

export async function createShoppingList(data = {}) {
  const now = nowISO()
  const id = await insert(
    `INSERT INTO shopping_lists (name, category_slug, session_id, budget_minor, currency, notes, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      String(data.name || 'Shopping list').slice(0, 160), String(data.category_slug || 'food_groceries').slice(0, 80),
      data.session_id ?? null, data.budget_minor === null || data.budget_minor === undefined ? null : Math.max(0, Math.round(Number(data.budget_minor) || 0)),
      String(data.currency || 'PHP').toUpperCase().slice(0, 8), String(data.notes || '').slice(0, 1000),
      ['active', 'archived', 'completed'].includes(data.status) ? data.status : 'active', now, now
    ]
  )
  return getShoppingList(id)
}

export async function getShoppingList(id) {
  const rows = await query('SELECT * FROM shopping_lists WHERE id = ?', [id])
  if (!rows[0]) return null
  const list = rows[0]
  const items = await listShoppingListItems(id)
  return { ...list, items }
}

export async function listShoppingLists({ status = '', limit = 50 } = {}) {
  const clauses = ['1 = 1']
  const values = []
  if (status) { clauses.push('status = ?'); values.push(status) }
  const rows = await query(`SELECT l.*, (SELECT COUNT(*) FROM shopping_list_items i WHERE i.list_id = l.id) AS item_count FROM shopping_lists l WHERE ${clauses.join(' AND ')} ORDER BY l.updated_at DESC, l.id DESC LIMIT ?`, [...values, Math.max(1, Number(limit) || 50)])
  return rows.map(row => ({ ...row, item_count: Number(row.item_count) || 0 }))
}

export async function updateShoppingList(id, data = {}) {
  const allowed = ['name', 'category_slug', 'budget_minor', 'currency', 'notes', 'status']
  const clean = {}
  for (const key of allowed) if (data[key] !== undefined) clean[key] = data[key]
  if (Object.keys(clean).length) {
    await run(`UPDATE shopping_lists SET ${Object.keys(clean).map(key => `${key} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, [...Object.values(clean), nowISO(), id])
  }
  return getShoppingList(id)
}

export async function deleteShoppingList(id) {
  await run('DELETE FROM shopping_lists WHERE id = ?', [id])
}

function hydrateListItem(row) {
  if (!row) return null
  return {
    ...row,
    quantity: Number(row.quantity) || 1,
    is_purchased: bool(row.is_purchased),
    target_price_minor: row.target_price_minor === null || row.target_price_minor === undefined ? null : Number(row.target_price_minor),
    purchased_price_minor: row.purchased_price_minor === null || row.purchased_price_minor === undefined ? null : Number(row.purchased_price_minor)
  }
}

export async function listShoppingListItems(listId) {
  const rows = await query(
    `SELECT i.*, b.name AS branch_name, b.branch_name AS branch_label, s.name AS store_name
     FROM shopping_list_items i
     LEFT JOIN grocery_store_branches b ON b.id = i.preferred_branch_id
     LEFT JOIN grocery_stores s ON s.id = i.preferred_store_id
     WHERE i.list_id = ? ORDER BY i.sort_order ASC, i.id ASC`,
    [listId]
  )
  return rows.map(hydrateListItem)
}

export async function getShoppingListItem(id) {
  const rows = await query(
    `SELECT i.*, b.name AS branch_name, b.branch_name AS branch_label, s.name AS store_name
     FROM shopping_list_items i
     LEFT JOIN grocery_store_branches b ON b.id = i.preferred_branch_id
     LEFT JOIN grocery_stores s ON s.id = i.preferred_store_id
     WHERE i.id = ?`,
    [id]
  )
  return hydrateListItem(rows[0] || null)
}

export async function createShoppingListItem(listId, data = {}) {
  const maxRows = await query('SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM shopping_list_items WHERE list_id = ?', [listId])
  const sortOrder = Number(maxRows[0]?.max_order ?? -1) + 1
  const now = nowISO()
  const id = await insert(
    `INSERT INTO shopping_list_items
      (list_id, variant_id, product_name, brand, quantity, unit, preferred_store_id, preferred_branch_id, target_price_minor,
       is_purchased, purchased_price_minor, purchased_at, notes, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      listId, data.variant_id ?? null, String(data.product_name || 'Item').slice(0, 240), String(data.brand || '').slice(0, 120),
      Math.max(0.0001, Number(data.quantity) || 1), String(data.unit || 'pc').slice(0, 20), data.preferred_store_id ?? null,
      data.preferred_branch_id ?? null, data.target_price_minor ?? null, data.is_purchased ? 1 : 0,
      data.purchased_price_minor ?? null, data.purchased_at || null, String(data.notes || '').slice(0, 1000), sortOrder, now, now
    ]
  )
  return getShoppingListItem(id)
}

export async function updateShoppingListItem(id, data = {}) {
  const allowed = ['variant_id', 'product_name', 'brand', 'quantity', 'unit', 'preferred_store_id', 'preferred_branch_id', 'target_price_minor', 'is_purchased', 'purchased_price_minor', 'purchased_at', 'notes', 'sort_order']
  const clean = {}
  for (const key of allowed) {
    if (data[key] === undefined) continue
    clean[key] = key === 'is_purchased' ? (data[key] ? 1 : 0) : data[key]
  }
  if (Object.keys(clean).length) {
    await run(`UPDATE shopping_list_items SET ${Object.keys(clean).map(key => `${key} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, [...Object.values(clean), nowISO(), id])
  }
  return getShoppingListItem(id)
}

export async function deleteShoppingListItem(id) {
  await run('DELETE FROM shopping_list_items WHERE id = ?', [id])
}

// ---------- Cart items ----------

export async function addCartItem(sessionId, data = {}) {
  const now = nowISO()
  const id = await insert(
    `INSERT INTO shopping_cart_items
      (session_id, variant_id, product_name, brand, quantity, unit, packages, preferred_store_id, preferred_branch_id,
       package_price_minor, unit_price_minor, line_total_minor, price_observation_id, price_status, source_key, notes, added_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      sessionId, data.variant_id ?? null, String(data.product_name || 'Item').slice(0, 240), String(data.brand || '').slice(0, 120),
      Math.max(0.0001, Number(data.quantity) || 1), String(data.unit || 'pc').slice(0, 20), Math.max(0.0001, Number(data.packages) || 1),
      data.preferred_store_id ?? null, data.preferred_branch_id ?? null, data.package_price_minor ?? null,
      data.unit_price_minor ?? null, data.line_total_minor ?? null, data.price_observation_id ?? null,
      String(data.price_status || 'unavailable').slice(0, 40), String(data.source_key || '').slice(0, 60),
      String(data.notes || '').slice(0, 1000), now, now
    ]
  )
  return getCartItem(id)
}

export async function getCartItem(id) {
  const rows = await query(
    `SELECT c.*, b.name AS branch_name, s.name AS store_name
     FROM shopping_cart_items c
     LEFT JOIN grocery_store_branches b ON b.id = c.preferred_branch_id
     LEFT JOIN grocery_stores s ON s.id = c.preferred_store_id WHERE c.id = ?`,
    [id]
  )
  return rows[0] ? { ...rows[0], quantity: Number(rows[0].quantity) || 1, packages: Number(rows[0].packages) || 1 } : null
}

export async function listCartItems(sessionId) {
  const rows = await query(
    `SELECT c.*, b.name AS branch_name, s.name AS store_name
     FROM shopping_cart_items c
     LEFT JOIN grocery_store_branches b ON b.id = c.preferred_branch_id
     LEFT JOIN grocery_stores s ON s.id = c.preferred_store_id
     WHERE c.session_id = ? ORDER BY c.id ASC`,
    [sessionId]
  )
  return rows.map(row => ({ ...row, quantity: Number(row.quantity) || 1, packages: Number(row.packages) || 1 }))
}

export async function updateCartItem(id, data = {}) {
  const allowed = ['variant_id', 'product_name', 'brand', 'quantity', 'unit', 'packages', 'preferred_store_id', 'preferred_branch_id', 'package_price_minor', 'unit_price_minor', 'line_total_minor', 'price_observation_id', 'price_status', 'source_key', 'notes']
  const clean = {}
  for (const key of allowed) if (data[key] !== undefined) clean[key] = data[key]
  if (Object.keys(clean).length) {
    await run(`UPDATE shopping_cart_items SET ${Object.keys(clean).map(key => `${key} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, [...Object.values(clean), nowISO(), id])
  }
  return getCartItem(id)
}

export async function deleteCartItem(id) {
  await run('DELETE FROM shopping_cart_items WHERE id = ?', [id])
}

export async function clearCart(sessionId) {
  await run('DELETE FROM shopping_cart_items WHERE session_id = ?', [sessionId])
}

// ---------- History ----------

function hydrateHistory(row) {
  if (!row) return null
  return {
    ...row,
    plan_json: parseJson(row.plan_json, {}),
    selected_stores: parseJson(row.selected_stores, []),
    purchased_items: parseJson(row.purchased_items, []),
    total_minor: Number(row.total_minor) || 0,
    is_actual: bool(row.is_actual)
  }
}

export async function createShoppingHistory(data = {}) {
  const id = await insert(
    `INSERT INTO shopping_history
      (session_id, list_id, shopping_date, plan_json, selected_stores, purchased_items, total_minor, is_actual, budget_minor, currency, transaction_id, notes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.session_id ?? null, data.list_id ?? null, String(data.shopping_date || nowISO().slice(0, 10)).slice(0, 10),
      JSON.stringify(data.plan_json || {}), JSON.stringify(data.selected_stores || []), JSON.stringify(data.purchased_items || []),
      Math.max(0, Math.round(Number(data.total_minor) || 0)), data.is_actual ? 1 : 0,
      data.budget_minor ?? null, String(data.currency || 'PHP').toUpperCase().slice(0, 8), data.transaction_id ?? null,
      String(data.notes || '').slice(0, 1000), nowISO()
    ]
  )
  return getShoppingHistory(id)
}

export async function getShoppingHistory(id) {
  const rows = await query('SELECT * FROM shopping_history WHERE id = ?', [id])
  return hydrateHistory(rows[0] || null)
}

export async function listShoppingHistory(limit = 50) {
  const rows = await query('SELECT * FROM shopping_history ORDER BY shopping_date DESC, created_at DESC, id DESC LIMIT ?', [Math.max(1, Number(limit) || 50)])
  return rows.map(hydrateHistory)
}

export async function deleteShoppingHistory(id) {
  await run('DELETE FROM shopping_history WHERE id = ?', [id])
}

// ---------- Price tracking and alerts ----------

export async function createTrackedProduct(data = {}) {
  const now = nowISO()
  const id = await insert(
    `INSERT INTO tracked_products (variant_id, product_id, target_price_minor, currency, preferred_branch_id, active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
    [
      data.variant_id, data.product_id ?? null,
      data.target_price_minor === null || data.target_price_minor === undefined ? null : Math.max(0, Math.round(Number(data.target_price_minor) || 0)),
      String(data.currency || 'PHP').toUpperCase().slice(0, 8), data.preferred_branch_id ?? null, now, now
    ]
  )
  return getTrackedProduct(id)
}

export async function getTrackedProduct(id) {
  const rows = await query(
    `SELECT t.*, v.name AS variant_name, v.variant_label, v.package_quantity, v.unit, v.image_url AS variant_image,
            p.name AS product_name, p.brand, p.category_slug, p.image_url AS product_image,
            b.name AS branch_name, b.branch_name AS branch_label
     FROM tracked_products t
     JOIN product_variants v ON v.id = t.variant_id
     JOIN products p ON p.id = v.product_id
     LEFT JOIN grocery_store_branches b ON b.id = t.preferred_branch_id
     WHERE t.id = ?`,
    [id]
  )
  return rows[0] ? { ...rows[0], active: bool(rows[0].active), target_price_minor: rows[0].target_price_minor === null ? null : Number(rows[0].target_price_minor) } : null
}

export async function listTrackedProducts({ includeInactive = false, limit = 100 } = {}) {
  const rows = await query(
    `SELECT t.*, v.name AS variant_name, v.variant_label, v.package_quantity, v.unit, v.image_url AS variant_image,
            p.name AS product_name, p.brand, p.category_slug, p.image_url AS product_image,
            b.name AS branch_name, b.branch_name AS branch_label
     FROM tracked_products t
     JOIN product_variants v ON v.id = t.variant_id
     JOIN products p ON p.id = v.product_id
     LEFT JOIN grocery_store_branches b ON b.id = t.preferred_branch_id
     ${includeInactive ? '' : 'WHERE t.active = 1'}
     ORDER BY t.created_at DESC, t.id DESC LIMIT ?`,
    [Math.max(1, Number(limit) || 100)]
  )
  return rows.map(row => ({ ...row, active: bool(row.active), target_price_minor: row.target_price_minor === null ? null : Number(row.target_price_minor) }))
}

export async function updateTrackedProduct(id, data = {}) {
  const allowed = ['target_price_minor', 'currency', 'preferred_branch_id', 'active', 'last_notified_at']
  const clean = {}
  for (const key of allowed) if (data[key] !== undefined) clean[key] = key === 'active' ? (data[key] ? 1 : 0) : data[key]
  await updateById('tracked_products', allowed, id, clean)
  return getTrackedProduct(id)
}

export async function deleteTrackedProduct(id) {
  await run('DELETE FROM tracked_products WHERE id = ?', [id])
}

export async function createPriceAlert(data = {}) {
  const now = nowISO()
  const id = await insert(
    `INSERT INTO price_alerts (tracked_product_id, variant_id, branch_id, threshold_price_minor, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'active', ?, ?)`,
    [data.tracked_product_id, data.variant_id, data.branch_id ?? null, Math.max(0, Math.round(Number(data.threshold_price_minor) || 0)), now, now]
  )
  return getPriceAlert(id)
}

export async function getPriceAlert(id) {
  const rows = await query(
    `SELECT a.*, v.name AS variant_name, p.name AS product_name, p.brand, v.package_quantity, v.unit, b.name AS branch_name
     FROM price_alerts a JOIN product_variants v ON v.id = a.variant_id JOIN products p ON p.id = v.product_id
     LEFT JOIN grocery_store_branches b ON b.id = a.branch_id WHERE a.id = ?`,
    [id]
  )
  return rows[0] || null
}

export async function listPriceAlerts({ status = '', limit = 100 } = {}) {
  const clauses = ['1 = 1']
  const values = []
  if (status) { clauses.push('a.status = ?'); values.push(status) }
  const rows = await query(
    `SELECT a.*, v.name AS variant_name, p.name AS product_name, p.brand, v.package_quantity, v.unit, b.name AS branch_name
     FROM price_alerts a JOIN product_variants v ON v.id = a.variant_id JOIN products p ON p.id = v.product_id
     LEFT JOIN grocery_store_branches b ON b.id = a.branch_id
     WHERE ${clauses.join(' AND ')} ORDER BY a.created_at DESC, a.id DESC LIMIT ?`,
    [...values, Math.max(1, Number(limit) || 100)]
  )
  return rows
}

export async function updatePriceAlert(id, data = {}) {
  const allowed = ['threshold_price_minor', 'status', 'triggered_observation_id', 'triggered_at']
  const clean = {}
  for (const key of allowed) if (data[key] !== undefined) clean[key] = data[key]
  await updateById('price_alerts', allowed, id, clean)
  return getPriceAlert(id)
}

export async function createPriceNotification(data = {}) {
  const id = await insert(
    `INSERT INTO price_notifications (alert_id, tracked_product_id, variant_id, observation_id, title, body, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [data.alert_id ?? null, data.tracked_product_id ?? null, data.variant_id ?? null, data.observation_id ?? null, String(data.title || '').slice(0, 240), String(data.body || '').slice(0, 1000), data.status || 'pending', nowISO()]
  )
  const rows = await query('SELECT * FROM price_notifications WHERE id = ?', [id])
  return rows[0] || null
}

export async function listPriceNotifications({ status = '', limit = 50 } = {}) {
  const clauses = ['1 = 1']
  const values = []
  if (status) { clauses.push('n.status = ?'); values.push(status) }
  const rows = await query(
    `SELECT n.*, p.name AS product_name, p.brand, v.package_quantity, v.unit
     FROM price_notifications n
     LEFT JOIN product_variants v ON v.id = n.variant_id
     LEFT JOIN products p ON p.id = v.product_id
     WHERE ${clauses.join(' AND ')} ORDER BY n.created_at DESC, n.id DESC LIMIT ?`,
    [...values, Math.max(1, Number(limit) || 50)]
  )
  return rows
}

export async function updatePriceNotification(id, data = {}) {
  const allowed = ['status', 'read_at']
  const clean = {}
  for (const key of allowed) if (data[key] !== undefined) clean[key] = data[key]
  if (Object.keys(clean).length) {
    await run(`UPDATE price_notifications SET ${Object.keys(clean).map(key => `${key} = ?`).join(', ')} WHERE id = ?`, [...Object.values(clean), id])
  }
  const rows = await query('SELECT * FROM price_notifications WHERE id = ?', [id])
  return rows[0] || null
}

// ---------- AI metadata ----------

export async function createShoppingAiRequest(data = {}) {
  const id = await insert(
    `INSERT INTO shopping_ai_requests (feature, session_id, prompt_text, response_text, source, provider_name, model, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      String(data.feature || 'shopping').slice(0, 80), data.session_id ?? null, String(data.prompt_text || '').slice(0, 8000),
      String(data.response_text || '').slice(0, 20000), data.source === 'ai' ? 'ai' : 'local', String(data.provider_name || '').slice(0, 120),
      String(data.model || '').slice(0, 120), String(data.status || 'success').slice(0, 60), nowISO()
    ]
  )
  return id
}

export async function createShoppingAiRecommendation(data = {}) {
  const id = await insert(
    `INSERT INTO shopping_ai_recommendations (session_id, plan_id, kind, title, explanation, payload, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [data.session_id ?? null, data.plan_id ?? null, String(data.kind || 'recommendation').slice(0, 60), String(data.title || '').slice(0, 240), String(data.explanation || '').slice(0, 4000), JSON.stringify(data.payload || {}), nowISO()]
  )
  const rows = await query('SELECT * FROM shopping_ai_recommendations WHERE id = ?', [id])
  return rows[0] ? { ...rows[0], payload: parseJson(rows[0].payload, {}) } : null
}

export async function listShoppingAiRecommendations(sessionId, limit = 30) {
  const rows = await query('SELECT * FROM shopping_ai_recommendations WHERE session_id = ? ORDER BY created_at DESC, id DESC LIMIT ?', [sessionId, Math.max(1, Number(limit) || 30)])
  return rows.map(row => ({ ...row, payload: parseJson(row.payload, {}) }))
}

export async function createOptimizationResult(data = {}) {
  const id = await insert(
    `INSERT INTO shopping_optimization_results (session_id, budget_mode, strategies, recommended_strategy, created_at)
     VALUES (?, ?, ?, ?, ?)`,
    [data.session_id ?? null, data.budgetMode === 'flexible' ? 'flexible' : 'strict', JSON.stringify(data.strategies || {}), String(data.recommendedStrategy || '').slice(0, 80), nowISO()]
  )
  return id
}
