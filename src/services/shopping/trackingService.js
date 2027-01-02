// Price tracking and alert service. Alerts only fire for reliable verified
// observations (live/recently verified/community verified) that meet the user's
// target; expired or unverified observations never trigger an alert.
import * as shoppingRepo from 'src/database/repositories/shoppingRepository'
import { parseMoney, formatMoney } from 'src/utils/money'
import { todayISO } from 'src/utils/dates'
import { evaluatePriceStatus, isVerifiedPriceStatus, priceStatusLabel } from 'src/utils/shopping/priceFreshness'
import { scheduleNotification } from 'src/services/NotificationService'

function parseTargetMinor(value, currency = 'PHP') {
  if (value === null || value === undefined || value === '') return null
  // `target_price` is always a major-unit amount as typed by a user. Explicit
  // integer minor units are passed through `target_price_minor`.
  const minor = parseMoney(String(value), currency)
  if (!Number.isFinite(minor) || minor < 0) throw new Error('Enter a valid target price (0 or more).')
  return minor
}

function latestObservationStatus(observations = [], now = new Date()) {
  if (!observations.length) return null
  const latest = observations[0]
  const status = evaluatePriceStatus(latest, now)
  return { observation: latest, status, label: priceStatusLabel(status), verified: isVerifiedPriceStatus(status) }
}

export async function listTrackedProductsWithPrices({ now = new Date() } = {}) {
  const tracked = await shoppingRepo.listTrackedProducts()
  const result = []
  for (const item of tracked) {
    const observations = await shoppingRepo.listObservations({ variantId: item.variant_id, branchId: item.preferred_branch_id ?? null, limit: 20 })
    const latest = latestObservationStatus(observations, now)
    result.push({
      ...item,
      latest_observation: latest?.observation || null,
      latest_price_status: latest?.status || 'unavailable',
      latest_price_status_label: latest?.label || 'Unavailable',
      target_met: Boolean(latest && latest.verified && item.target_price_minor !== null && Number(latest.observation.price_minor) <= Number(item.target_price_minor))
    })
  }
  return result
}

export async function trackProduct({ variant_id, target_price = null, target_price_minor = null, currency = 'PHP', preferred_branch_id = null } = {}) {
  const variant = await shoppingRepo.getVariant(variant_id)
  if (!variant) throw new Error('Product variant not found in the catalog.')
  let targetMinor = null
  if (target_price_minor !== null && target_price_minor !== undefined && target_price_minor !== '') {
    targetMinor = Math.max(0, Math.round(Number(target_price_minor) || 0))
  } else if (target_price !== null && target_price !== undefined && target_price !== '') {
    targetMinor = parseTargetMinor(target_price, currency)
  }
  const existing = (await shoppingRepo.listTrackedProducts({ includeInactive: true })).find(item =>
    Number(item.variant_id) === Number(variant.id) &&
    Number(item.preferred_branch_id || 0) === Number(preferred_branch_id || 0) &&
    Number(item.active)
  )
  let tracked
  if (existing) {
    tracked = await shoppingRepo.updateTrackedProduct(existing.id, { target_price_minor: targetMinor, preferred_branch_id: preferred_branch_id ?? null })
  } else {
    tracked = await shoppingRepo.createTrackedProduct({
      variant_id: variant.id,
      product_id: variant.product_id,
      target_price_minor: targetMinor,
      currency,
      preferred_branch_id: preferred_branch_id || null
    })
  }
  const alerts = (await shoppingRepo.listPriceAlerts({ status: 'active', limit: 200 })).filter(alert => Number(alert.tracked_product_id) === Number(tracked.id))
  if (targetMinor !== null) {
    if (alerts[0]) {
      await shoppingRepo.updatePriceAlert(alerts[0].id, { threshold_price_minor: targetMinor, branch_id: preferred_branch_id || null })
    } else {
      await shoppingRepo.createPriceAlert({
        tracked_product_id: tracked.id,
        variant_id: tracked.variant_id,
        branch_id: preferred_branch_id || null,
        threshold_price_minor: targetMinor
      })
    }
  } else {
    for (const alert of alerts) await shoppingRepo.updatePriceAlert(alert.id, { status: 'dismissed' })
  }
  return shoppingRepo.getTrackedProduct(tracked.id)
}

export async function updateTrackedProductTarget(id, { target_price = null, target_price_minor = null, currency = 'PHP', preferred_branch_id = undefined, active = undefined } = {}) {
  const existing = await shoppingRepo.getTrackedProduct(id)
  if (!existing) throw new Error('Tracked product not found.')
  let targetMinor = existing.target_price_minor
  if (target_price_minor !== null && target_price_minor !== undefined && target_price_minor !== '') targetMinor = Math.max(0, Math.round(Number(target_price_minor) || 0))
  else if (target_price !== null && target_price !== undefined && target_price !== '') targetMinor = parseTargetMinor(target_price, currency)
  else if (target_price === '' || target_price === null) targetMinor = null
  const patch = { target_price_minor: targetMinor }
  if (preferred_branch_id !== undefined) patch.preferred_branch_id = preferred_branch_id || null
  if (active !== undefined) patch.active = Boolean(active)
  const updated = await shoppingRepo.updateTrackedProduct(id, patch)
  const alerts = (await shoppingRepo.listPriceAlerts({ status: 'active', limit: 200 })).filter(alert => Number(alert.tracked_product_id) === Number(id))
  if (targetMinor !== null && updated.active) {
    if (alerts[0]) await shoppingRepo.updatePriceAlert(alerts[0].id, { threshold_price_minor: targetMinor, branch_id: updated.preferred_branch_id || null })
    else await shoppingRepo.createPriceAlert({ tracked_product_id: id, variant_id: updated.variant_id, branch_id: updated.preferred_branch_id || null, threshold_price_minor: targetMinor })
  } else if (targetMinor === null) {
    for (const alert of alerts) await shoppingRepo.updatePriceAlert(alert.id, { status: 'dismissed' })
  }
  return shoppingRepo.getTrackedProduct(id)
}

export async function removeTrackedProduct(id) {
  await shoppingRepo.deleteTrackedProduct(id)
  return { deleted: true, id }
}

export async function listAlertsWithNotifications() {
  const [alerts, notifications] = await Promise.all([
    shoppingRepo.listPriceAlerts({ limit: 100 }),
    shoppingRepo.listPriceNotifications({ limit: 80 })
  ])
  return { alerts, notifications }
}

// Checks active alerts after a new observation is stored. Only verified,
// selectable observations can trigger alerts. Returns notifications created.
export async function evaluatePriceAlertsForVariant(variantId, observation, { now = new Date() } = {}) {
  if (!observation) return []
  const status = evaluatePriceStatus(observation, now)
  if (!isVerifiedPriceStatus(status)) return []
  if (Number(observation.availability_status) === 0 && observation.availability_status === 'out_of_stock') return []
  const priceMinor = Number(observation.price_minor)
  if (!Number.isFinite(priceMinor)) return []
  const trackedList = (await shoppingRepo.listTrackedProducts()).filter(item => Number(item.variant_id) === Number(variantId) && Number(item.active))
  const created = []
  for (const tracked of trackedList) {
    const target = tracked.target_price_minor
    if (target === null || target === undefined || priceMinor > Number(target)) continue
    const branchId = observation.branch_id ?? null
    if (tracked.preferred_branch_id && Number(tracked.preferred_branch_id) !== Number(branchId)) continue
    if (branchId === null && tracked.preferred_branch_id) continue
    const alerts = await shoppingRepo.listPriceAlerts({ status: 'active', limit: 200 })
    let alert = alerts.find(item => Number(item.tracked_product_id) === Number(tracked.id))
    if (!alert) {
      alert = await shoppingRepo.createPriceAlert({
        tracked_product_id: tracked.id,
        variant_id: tracked.variant_id,
        branch_id: tracked.preferred_branch_id || null,
        threshold_price_minor: target
      })
    }
    const existingNotifications = await shoppingRepo.listPriceNotifications({ limit: 200 })
    if (existingNotifications.some(item => Number(item.alert_id) === Number(alert.id) && Number(item.observation_id) === Number(observation.id))) continue
    const title = `Price alert: ${tracked.product_name}${tracked.variant_label ? ` (${tracked.variant_label})` : ''}`
    const body = `${formatMoney(priceMinor, observation.currency || tracked.currency || 'PHP')} at ${observation.branch_name || observation.branch_label || 'your tracked store'} (${priceStatusLabel(status)}). Target was ${formatMoney(Number(target), observation.currency || tracked.currency || 'PHP')}. Observed ${String(observation.observation_timestamp || '').slice(0, 10)}.`
    const notification = await shoppingRepo.createPriceNotification({
      alert_id: alert.id,
      tracked_product_id: tracked.id,
      variant_id: tracked.variant_id,
      observation_id: observation.id,
      title,
      body,
      status: 'pending'
    })
    await shoppingRepo.updatePriceAlert(alert.id, {
      status: 'triggered',
      triggered_observation_id: observation.id,
      triggered_at: now.toISOString()
    })
    await shoppingRepo.updateTrackedProduct(tracked.id, { last_notified_at: now.toISOString() })
    try {
      const at = new Date(Date.now() + 3000)
      const local = `${todayISO(at)}T${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`
      const record = await scheduleNotification({
        module: 'shopping',
        recordId: alert.id,
        title,
        body,
        at: local,
        repeatRule: 'none',
        requestPermission: false
      })
      if (record) await shoppingRepo.updatePriceNotification(notification.id, { status: 'sent' }).catch(() => {})
    } catch {
      // Local notification permission may be unavailable; the in-app alert log remains.
    }
    created.push(notification)
  }
  return created
}

export async function markNotificationRead(id) {
  return shoppingRepo.updatePriceNotification(id, { status: 'read', read_at: new Date().toISOString() })
}
