// Batch 11 grocery retailer coverage, provider metadata, mappings and sync logs.
// Additive migration 24. Provider credentials are never stored in SQLite; they
// live only in the server-side grocery gateway environment.

import { GROCERY_RETAILERS } from '../../utils/shopping/retailers.js'

export const SHOPPING_BATCH11_TABLE_NAMES = [
  'grocery_retailers',
  'retailer_product_mappings',
  'provider_integrations',
  'provider_sync_logs'
]

export const SHOPPING_BATCH11_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS grocery_retailers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    integration_status TEXT NOT NULL DEFAULT 'fallback_only'
      CHECK (integration_status IN ('live','supported_pending_key','fallback_only','disabled','unavailable')),
    source_provider TEXT NOT NULL DEFAULT '',
    source_providers TEXT NOT NULL DEFAULT '[]',
    is_active INTEGER NOT NULL DEFAULT 1,
    supported_price_types TEXT NOT NULL DEFAULT '["regular"]',
    api_available INTEGER NOT NULL DEFAULT 0,
    auth_status TEXT NOT NULL DEFAULT 'not_required',
    branch_coverage TEXT NOT NULL DEFAULT '',
    pricing_scope TEXT NOT NULL DEFAULT 'user_observed',
    last_successful_retrieval TEXT,
    verification_status TEXT NOT NULL DEFAULT 'unverified',
    color TEXT NOT NULL DEFAULT '#E3DEE2',
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS retailer_product_mappings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    retailer_id INTEGER NOT NULL REFERENCES grocery_retailers(id) ON DELETE CASCADE,
    product_id INTEGER REFERENCES products(id) ON DELETE CASCADE,
    variant_id INTEGER REFERENCES product_variants(id) ON DELETE CASCADE,
    external_product_id TEXT NOT NULL,
    external_product_name TEXT NOT NULL DEFAULT '',
    external_product_url TEXT NOT NULL DEFAULT '',
    match_method TEXT NOT NULL DEFAULT 'manual' CHECK (match_method IN ('barcode','brand_name','normalized_name','manual')),
    match_confidence REAL NOT NULL DEFAULT 0 CHECK (match_confidence >= 0 AND match_confidence <= 1),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(retailer_id, external_product_id)
  )`,
  `CREATE TABLE IF NOT EXISTS provider_integrations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    provider_name TEXT NOT NULL UNIQUE,
    provider_type TEXT NOT NULL DEFAULT 'price_api',
    integration_status TEXT NOT NULL DEFAULT 'disabled'
      CHECK (integration_status IN ('live','configured','supported_pending_key','disabled','unavailable')),
    credential_location TEXT NOT NULL DEFAULT 'server_env',
    monthly_quota INTEGER,
    daily_quota INTEGER,
    requests_used_month INTEGER NOT NULL DEFAULT 0,
    requests_used_day INTEGER NOT NULL DEFAULT 0,
    usage_month TEXT NOT NULL DEFAULT '',
    usage_day TEXT NOT NULL DEFAULT '',
    last_successful_sync TEXT,
    last_error TEXT NOT NULL DEFAULT '',
    enabled INTEGER NOT NULL DEFAULT 0,
    config_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS provider_sync_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    provider_name TEXT NOT NULL,
    action TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'ok',
    http_status INTEGER,
    credits_charged INTEGER NOT NULL DEFAULT 0,
    duration_ms INTEGER NOT NULL DEFAULT 0,
    message TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  )`
]

export const SHOPPING_BATCH11_INDEX_STATEMENTS = [
  `CREATE INDEX IF NOT EXISTS idx_grocery_retailers_status ON grocery_retailers(integration_status, is_active)`,
  `CREATE INDEX IF NOT EXISTS idx_retailer_mappings_retailer ON retailer_product_mappings(retailer_id, variant_id)`,
  `CREATE INDEX IF NOT EXISTS idx_retailer_mappings_variant ON retailer_product_mappings(variant_id)`,
  `CREATE INDEX IF NOT EXISTS idx_provider_integrations_status ON provider_integrations(integration_status, enabled)`,
  `CREATE INDEX IF NOT EXISTS idx_provider_sync_logs_provider ON provider_sync_logs(provider_name, created_at)`
]

export const SHOPPING_BATCH11_ALTERS = [
  { table: 'grocery_stores', column: 'retailer_id', definition: 'INTEGER REFERENCES grocery_retailers(id) ON DELETE SET NULL' },
  { table: 'grocery_store_branches', column: 'retailer_id', definition: 'INTEGER REFERENCES grocery_retailers(id) ON DELETE SET NULL' },
  { table: 'price_observations', column: 'retailer_id', definition: 'INTEGER REFERENCES grocery_retailers(id) ON DELETE SET NULL' },
  { table: 'price_observations', column: 'regular_price_minor', definition: 'INTEGER CHECK (regular_price_minor IS NULL OR regular_price_minor >= 0)' },
  { table: 'price_observations', column: 'promotional_price_minor', definition: 'INTEGER CHECK (promotional_price_minor IS NULL OR promotional_price_minor >= 0)' },
  { table: 'price_observations', column: 'member_price_minor', definition: 'INTEGER CHECK (member_price_minor IS NULL OR member_price_minor >= 0)' },
  { table: 'price_observations', column: 'pricing_scope', definition: "TEXT NOT NULL DEFAULT 'unknown'" },
  { table: 'price_observations', column: 'price_location', definition: "TEXT NOT NULL DEFAULT ''" },
  { table: 'price_observations', column: 'price_channel', definition: "TEXT NOT NULL DEFAULT ''" },
  { table: 'price_observations', column: 'valid_until', definition: 'TEXT' },
  { table: 'price_observations', column: 'cache_expires_at', definition: 'TEXT' },
  { table: 'price_observations', column: 'source_attribution', definition: "TEXT NOT NULL DEFAULT ''" },
  { table: 'price_observations', column: 'retailer_url', definition: "TEXT NOT NULL DEFAULT ''" },
  { table: 'price_observations', column: 'verification_state', definition: "TEXT NOT NULL DEFAULT ''" },
  { table: 'price_observations', column: 'retention_policy', definition: "TEXT NOT NULL DEFAULT 'durable'" },
  { table: 'community_price_submissions', column: 'promotional_price_minor', definition: 'INTEGER CHECK (promotional_price_minor IS NULL OR promotional_price_minor >= 0)' },
  { table: 'community_price_submissions', column: 'shelf_image_ref', definition: "TEXT NOT NULL DEFAULT ''" },
  { table: 'community_price_submissions', column: 'verified_by', definition: "TEXT NOT NULL DEFAULT ''" },
  { table: 'community_price_submissions', column: 'verified_at', definition: 'TEXT' },
  { table: 'community_price_submissions', column: 'evidence_request_note', definition: "TEXT NOT NULL DEFAULT ''" }
]

export const DEFAULT_PROVIDER_INTEGRATIONS = [
  {
    provider_name: 'azlabs',
    provider_type: 'price_api',
    integration_status: 'supported_pending_key',
    monthly_quota: 250,
    daily_quota: 50,
    enabled: 1,
    config_json: '{"country":"PH","plan":"free","price_cache_ttl_seconds":300,"directory_cache_ttl_seconds":86400,"anti_archiving":true}'
  },
  {
    provider_name: 'apihubph',
    provider_type: 'price_api',
    integration_status: 'disabled',
    monthly_quota: null,
    daily_quota: 5000,
    enabled: 0,
    config_json: '{"country":"PH","disabled_reason":"API key, live verification, and commercial-use terms confirmation required","documented_retailer":"sm_supermarket"}'
  },
  {
    provider_name: 'open_prices',
    provider_type: 'open_data',
    integration_status: 'live',
    monthly_quota: null,
    daily_quota: null,
    enabled: 1,
    config_json: '{"currency":"PHP","branch_specific":false}'
  },
  {
    provider_name: 'community',
    provider_type: 'community',
    integration_status: 'live',
    monthly_quota: null,
    daily_quota: null,
    enabled: 1,
    config_json: '{"local_first":true,"requires_moderation":true}'
  },
  {
    provider_name: 'government_reference',
    provider_type: 'reference',
    integration_status: 'disabled',
    monthly_quota: null,
    daily_quota: null,
    enabled: 0,
    config_json: '{"reference_only":true,"note":"DTI/PSA/DA reference data is never branch retail pricing"}'
  }
]

export const RETAILER_SEED_ROWS = GROCERY_RETAILERS.map(item => ({
  ...item,
  api_available: item.integrationStatus === 'supported_pending_key' ? 1 : 0,
  auth_status: item.integrationStatus === 'supported_pending_key' ? 'server_key_required' : 'not_required',
  supported_price_types: item.slug === 'snr' ? '["regular","member"]' : '["regular","promotional"]',
  branch_coverage: item.slug === 'landers' ? 'national catalogue' : '',
  verification_status: item.integrationStatus === 'supported_pending_key' ? 'pending_live_verification' : 'unverified'
}))
