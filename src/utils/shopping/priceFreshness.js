// Price freshness and verification status evaluation. Pure module. Never
// upgrades an unverified or reference observation into a verified/live price.
import { PRICE_STATUS_META } from './constants.js'

const DAY_MS = 86400000

// Application freshness policy (not a guarantee about the upstream source).
// Retailer listings are current for 24 hours by default and then downgrade.
export const DEFAULT_FRESHNESS_POLICY = {
  retailerListingMaxDays: 1,
  recentlyCheckedMaxDays: 14,
  adminVerifiedMaxDays: 60,
  historicalMaxDays: 180,
  userReportMaxDays: 90
}

function ageInDays(timestamp, now) {
  const observed = new Date(timestamp || '').getTime()
  const current = now instanceof Date ? now.getTime() : new Date(now || Date.now()).getTime()
  if (!Number.isFinite(observed) || !Number.isFinite(current)) return Infinity
  return Math.max(0, (current - observed) / DAY_MS)
}

// Requested canonical verification statuses, mapped from the stored legacy
// status keys so existing databases remain compatible.
export function canonicalVerificationState(status) {
  return {
    live: 'verified_retailer_listing',
    recently_verified: 'recently_checked',
    community_verified: 'admin_verified',
    unverified: 'user_reported',
    reference_estimate: 'government_reference',
    historical: 'stale',
    expired: 'stale',
    unavailable: 'unavailable'
  }[String(status || 'unavailable')] || 'unavailable'
}

// Returns the transparent status key for one observation at `now`.
export function evaluatePriceStatus(observation = {}, now = new Date(), policy = {}) {
  const rules = { ...DEFAULT_FRESHNESS_POLICY, ...(policy || {}) }
  const explicit = String(observation.verification_status || 'unverified')
  if (explicit === 'unavailable') return 'unavailable'
  if (explicit === 'expired') return 'expired'
  if (explicit === 'reference_estimate') return 'reference_estimate'
  const observed = observation.observation_timestamp || observation.retrieved_at
  const age = ageInDays(observed, now)
  if (!Number.isFinite(age)) return 'unverified'
  switch (explicit) {
    case 'live':
      if (age <= rules.retailerListingMaxDays) return 'live'
      if (age <= rules.recentlyCheckedMaxDays) return 'recently_verified'
      return age <= rules.historicalMaxDays ? 'historical' : 'expired'
    case 'recently_verified':
      if (age <= rules.recentlyCheckedMaxDays + 31) return 'recently_verified'
      return age <= rules.historicalMaxDays ? 'historical' : 'expired'
    case 'community_verified':
      if (age <= rules.adminVerifiedMaxDays) return 'community_verified'
      return age <= rules.historicalMaxDays ? 'historical' : 'expired'
    case 'historical':
      return age <= rules.historicalMaxDays ? 'historical' : 'expired'
    case 'unverified':
    default:
      return age <= rules.userReportMaxDays ? 'unverified' : 'expired'
  }
}

export function priceStatusMeta(status) {
  return PRICE_STATUS_META[status] || PRICE_STATUS_META.unavailable
}

export function isVerifiedPriceStatus(status) {
  return Boolean(priceStatusMeta(status).verified)
}

export function isSelectablePriceStatus(status) {
  return Boolean(priceStatusMeta(status).selectable)
}

export function isEstimatedPriceStatus(status) {
  return Boolean(PRICE_STATUS_META[status]) && !isVerifiedPriceStatus(status) && isSelectablePriceStatus(status)
}

export function priceStatusLabel(status) {
  return priceStatusMeta(status).label
}

export function freshnessNote(observation = {}, now = new Date()) {
  const status = evaluatePriceStatus(observation, now)
  const meta = priceStatusMeta(status)
  const age = ageInDays(observation.observation_timestamp || observation.retrieved_at, now)
  if (!Number.isFinite(age)) return meta.label
  if (age < 1) return `${meta.label} · observed today`
  const days = Math.floor(age)
  return `${meta.label} · observed ${days} day${days === 1 ? '' : 's'} ago`
}
