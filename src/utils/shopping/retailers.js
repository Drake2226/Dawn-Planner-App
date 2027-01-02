// Canonical Philippine grocery retailer registry. Integration status is honest:
// only retailers with a verified, enabled provider are marked live. Everyone
// else remains selectable and shows community/manual prices or "Price unavailable".
export const GROCERY_RETAILERS = [
  {
    slug: 'sm_supermarket',
    name: 'SM Supermarket',
    color: '#C9EBD9',
    sourceProviders: ['azlabs', 'apihubph'],
    integrationStatus: 'supported_pending_key',
    pricingScope: 'national_or_branch',
    notes: 'AZ Labs free-tier SM Markets coverage is pending an API key verification. API Hub PH SM Markets access is documented but disabled until credentials and terms are verified.'
  },
  {
    slug: 'puregold',
    name: 'Puregold',
    color: '#FFC9B5',
    sourceProviders: [],
    integrationStatus: 'fallback_only',
    pricingScope: 'user_observed',
    notes: 'No verified public or authorized price API. Community, receipt, manual, and administrator-verified prices only.'
  },
  {
    slug: 'robinsons_supermarket',
    name: 'Robinsons Supermarket',
    color: '#C9E1FA',
    sourceProviders: [],
    integrationStatus: 'fallback_only',
    pricingScope: 'user_observed',
    notes: 'No verified public or authorized price API. Community, receipt, manual, and administrator-verified prices only.'
  },
  {
    slug: 'snr',
    name: 'S&R',
    color: '#DCD2FF',
    sourceProviders: [],
    integrationStatus: 'fallback_only',
    pricingScope: 'user_observed',
    notes: 'No verified public or authorized price API. Membership prices must be labeled separately when reported.'
  },
  {
    slug: 'landers',
    name: 'Landers',
    color: '#C9E1FA',
    sourceProviders: ['azlabs'],
    integrationStatus: 'supported_pending_key',
    pricingScope: 'national',
    notes: 'AZ Labs free-tier Philippines coverage is pending an API key verification.'
  },
  {
    slug: 'waltermart',
    name: 'WalterMart',
    color: '#FFC9B5',
    sourceProviders: ['azlabs'],
    integrationStatus: 'supported_pending_key',
    pricingScope: 'national_or_branch',
    notes: 'AZ Labs free-tier Philippines coverage is pending an API key verification.'
  },
  {
    slug: 'sm_hypermarket',
    name: 'SM Hypermarket',
    color: '#C9EBD9',
    sourceProviders: [],
    integrationStatus: 'fallback_only',
    pricingScope: 'user_observed',
    notes: 'Format-specific provider coverage is not verified. Shown under SM Markets only when the provider explicitly identifies this format.'
  },
  {
    slug: 'savemore',
    name: 'Savemore',
    color: '#C9EBD9',
    sourceProviders: [],
    integrationStatus: 'fallback_only',
    pricingScope: 'user_observed',
    notes: 'Format-specific provider coverage is not verified. Community, receipt, and manual prices only.'
  },
  {
    slug: 'other_grocery',
    name: 'Other Grocery Stores',
    color: '#FFE8A8',
    sourceProviders: [],
    integrationStatus: 'fallback_only',
    pricingScope: 'user_observed',
    notes: 'Independent and other grocery stores. Community, receipt, and manual prices only.'
  },
  {
    slug: 'metro_supermarket',
    name: 'Metro Supermarket',
    color: '#F5C9D9',
    sourceProviders: [],
    integrationStatus: 'fallback_only',
    pricingScope: 'user_observed',
    notes: 'No verified public or authorized price API. Community, receipt, and manual prices only.'
  },
  {
    slug: 'marketplace_rustans',
    name: "Marketplace by Rustan's",
    color: '#F5C9D9',
    sourceProviders: [],
    integrationStatus: 'fallback_only',
    pricingScope: 'user_observed',
    notes: 'No verified public or authorized price API. Community, receipt, and manual prices only.'
  },
  {
    slug: 'shopwise',
    name: 'Shopwise',
    color: '#FFE8A8',
    sourceProviders: [],
    integrationStatus: 'fallback_only',
    pricingScope: 'user_observed',
    notes: 'No verified public or authorized price API. Community, receipt, and manual prices only.'
  }
]

export const RETAILER_BY_SLUG = Object.fromEntries(GROCERY_RETAILERS.map(item => [item.slug, item]))

export function getRetailer(slug) {
  return RETAILER_BY_SLUG[String(slug || '')] || null
}

const NAME_PATTERNS = [
  ['sm_supermarket', /\bsm\s*supermarket\b/i],
  ['sm_hypermarket', /\bsm\s*hypermarket\b/i],
  ['savemore', /\bsavemore\b/i],
  ['puregold', /\bpuregold\b/i],
  ['robinsons_supermarket', /\brobinsons\s*supermarket\b/i],
  ['snr', /\bs\s*&\s*r\b|\bsnr\b/i],
  ['landers', /\blanders\b/i],
  ['waltermart', /\bwalter\s*mart\b/i],
  ['metro_supermarket', /\bmetro\s*(supermarket|market)\b/i],
  ['marketplace_rustans', /\bmarketplace\b.*\brustan/i],
  ['shopwise', /\bshopwise\b/i]
]

// Used only to attach discovered stores/branches to a canonical retailer.
// Unmatched names stay under other_grocery instead of guessing.
export function classifyRetailerSlug(name, legacyCategoryKey = '') {
  const text = String(name || '').trim()
  for (const [slug, pattern] of NAME_PATTERNS) {
    if (pattern.test(text)) return slug
  }
  if (legacyCategoryKey === 'puregold') return 'puregold'
  if (legacyCategoryKey === 'robinsons_supermarket') return 'robinsons_supermarket'
  if (legacyCategoryKey === 'sm_supermarket') return 'sm_supermarket'
  if (legacyCategoryKey === 'sm_hypermarket') return 'sm_hypermarket'
  if (legacyCategoryKey === 'savemore') return 'savemore'
  if (legacyCategoryKey === 'waltermart') return 'waltermart'
  if (legacyCategoryKey === 'landers') return 'landers'
  return 'other_grocery'
}

export function retailerLabel(slug) {
  return RETAILER_BY_SLUG[String(slug || '')]?.name || 'Other Grocery Stores'
}

export function integrationStatusLabel(status) {
  return {
    live: 'Live',
    supported_pending_key: 'Provider ready — key required',
    fallback_only: 'Community / manual only',
    disabled: 'Disabled',
    unavailable: 'Unavailable'
  }[status] || 'Unavailable'
}
