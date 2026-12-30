// Budget intelligence schema (added in migration v4).
// Kept separate from the v1 baseline schema so earlier migrations stay immutable.

export const BUDGET_TABLE_NAMES = [
  'budget_profiles',
  'budget_plans',
  'budget_plan_allocations',
  'recurring_bills',
  'category_benchmarks',
  'financial_goals',
  'budget_recommendations',
  'recommendation_history',
  'integration_sources',
  'sync_logs'
]

export const INTEGRATION_SEEDS = [
  ['psa_openstat', 'PSA OpenSTAT', 'government', 'Philippine price and inflation statistics', 0],
  ['dti_epresyo', 'DTI e-Presyo', 'government', 'Basic necessities and prime commodity reference prices', 0],
  ['da_price_monitoring', 'DA Price Monitoring', 'government', 'Agricultural price monitoring reports', 0],
  ['doe_prices', 'DOE Fuel & Electricity Prices', 'government', 'Electricity and fuel price references', 0],
  ['open_food_facts', 'Open Food Facts', 'food', 'Food product and barcode information', 0],
  ['open_prices', 'Open Prices', 'food', 'Community-submitted grocery price observations', 0],
  ['doh_drug_price', 'DOH Drug Price Watch', 'health', 'Medicine price references', 0],
  ['fda_verification', 'FDA Philippines', 'health', 'Medicine registration verification', 0],
  ['ched', 'CHED', 'education', 'Higher education and scholarship information', 0],
  ['tesda', 'TESDA', 'education', 'Training and scholarship information', 0],
  ['ltfrb_fares', 'LTFRB', 'transport', 'Public transportation fare references', 0],
  ['openstreetmap', 'OpenStreetMap', 'transport', 'Transport and location information', 0],
  ['ticketmaster', 'Ticketmaster Discovery', 'fun', 'Event discovery', 1],
  ['lazada', 'Lazada Open Platform', 'shopping', 'Authorized marketplace integration', 1],
  ['shopee', 'Shopee Open Platform', 'shopping', 'Authorized marketplace integration', 1]
]

export const BUDGET_SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS budget_profiles (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    monthly_income REAL NOT NULL DEFAULT 0 CHECK (monthly_income >= 0),
    income_frequency TEXT NOT NULL DEFAULT 'monthly'
      CHECK (income_frequency IN ('monthly','semi_monthly','biweekly','weekly','yearly','irregular')),
    existing_savings REAL NOT NULL DEFAULT 0 CHECK (existing_savings >= 0),
    savings_target REAL NOT NULL DEFAULT 0 CHECK (savings_target >= 0),
    savings_target_date TEXT,
    monthly_savings_goal REAL NOT NULL DEFAULT 0 CHECK (monthly_savings_goal >= 0),
    fixed_monthly_expenses REAL NOT NULL DEFAULT 0 CHECK (fixed_monthly_expenses >= 0),
    variable_expenses REAL NOT NULL DEFAULT 0 CHECK (variable_expenses >= 0),
    preferences TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS budget_plans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    month TEXT NOT NULL,
    income REAL NOT NULL DEFAULT 0,
    income_basis TEXT NOT NULL DEFAULT 'profile',
    essential_total REAL NOT NULL DEFAULT 0,
    discretionary_total REAL NOT NULL DEFAULT 0,
    savings_allocation REAL NOT NULL DEFAULT 0,
    total_allocated REAL NOT NULL DEFAULT 0,
    deficit INTEGER NOT NULL DEFAULT 0,
    deficit_amount REAL NOT NULL DEFAULT 0,
    feasible INTEGER NOT NULL DEFAULT 0,
    has_history INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','accepted','superseded')),
    warnings TEXT NOT NULL DEFAULT '[]',
    generated_at TEXT NOT NULL,
    accepted_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS budget_plan_allocations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    plan_id INTEGER NOT NULL REFERENCES budget_plans(id) ON DELETE CASCADE,
    category TEXT NOT NULL,
    amount REAL NOT NULL DEFAULT 0 CHECK (amount >= 0),
    essential INTEGER NOT NULL DEFAULT 0,
    basis TEXT NOT NULL DEFAULT 'history',
    historical_avg REAL NOT NULL DEFAULT 0,
    recurring_monthly REAL NOT NULL DEFAULT 0,
    explanation TEXT NOT NULL DEFAULT '',
    UNIQUE(plan_id, category)
  )`,
  `CREATE TABLE IF NOT EXISTS recurring_bills (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'Bills',
    amount REAL NOT NULL CHECK (amount >= 0),
    provider TEXT NOT NULL DEFAULT '',
    frequency TEXT NOT NULL DEFAULT 'monthly'
      CHECK (frequency IN ('daily','weekly','monthly','quarterly','yearly')),
    due_date TEXT,
    next_due_date TEXT NOT NULL,
    last_paid_date TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS category_benchmarks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    category TEXT NOT NULL,
    item TEXT NOT NULL DEFAULT '',
    region TEXT NOT NULL DEFAULT '',
    period TEXT NOT NULL,
    value REAL NOT NULL CHECK (value >= 0),
    unit TEXT NOT NULL DEFAULT '',
    source_key TEXT NOT NULL,
    source_name TEXT NOT NULL,
    source_url TEXT NOT NULL DEFAULT '',
    observed_at TEXT,
    imported_at TEXT NOT NULL,
    UNIQUE(category, item, region, period, source_key)
  )`,
  `CREATE TABLE IF NOT EXISTS financial_goals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'Other',
    goal_type TEXT NOT NULL DEFAULT 'savings' CHECK (goal_type IN ('savings','spending_limit')),
    target_amount REAL NOT NULL CHECK (target_amount >= 0),
    monthly_contribution REAL NOT NULL DEFAULT 0 CHECK (monthly_contribution >= 0),
    target_date TEXT,
    savings_goal_id INTEGER REFERENCES savings_goals(id) ON DELETE SET NULL,
    note TEXT NOT NULL DEFAULT '',
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS budget_recommendations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    dedupe_key TEXT NOT NULL UNIQUE,
    month TEXT NOT NULL,
    category TEXT NOT NULL,
    type TEXT NOT NULL,
    title TEXT NOT NULL,
    explanation TEXT NOT NULL,
    supporting_data TEXT NOT NULL DEFAULT '{}',
    current_budget REAL,
    suggested_budget REAL,
    potential_savings REAL,
    confidence REAL NOT NULL DEFAULT 0.5 CHECK (confidence >= 0 AND confidence <= 1),
    priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('critical','high','medium','low')),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','accepted','dismissed','completed')),
    source TEXT NOT NULL DEFAULT 'personal_history',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    resolved_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS recommendation_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    recommendation_id INTEGER NOT NULL REFERENCES budget_recommendations(id) ON DELETE CASCADE,
    action TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS integration_sources (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    key TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    auth_required INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('connected','pending','error')),
    last_synced_at TEXT,
    last_error TEXT,
    config TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS sync_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source_key TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('success','partial','error','skipped')),
    records INTEGER NOT NULL DEFAULT 0,
    message TEXT NOT NULL DEFAULT '',
    started_at TEXT NOT NULL,
    finished_at TEXT,
    created_at TEXT NOT NULL
  )`
]

export const BUDGET_INDEX_STATEMENTS = [
  `CREATE INDEX IF NOT EXISTS idx_budget_plans_month ON budget_plans(month, status)`,
  `CREATE INDEX IF NOT EXISTS idx_budget_allocations_plan ON budget_plan_allocations(plan_id)`,
  `CREATE INDEX IF NOT EXISTS idx_recurring_bills_due ON recurring_bills(active, next_due_date)`,
  `CREATE INDEX IF NOT EXISTS idx_benchmarks_category ON category_benchmarks(category, period)`,
  `CREATE INDEX IF NOT EXISTS idx_financial_goals_category ON financial_goals(category, active)`,
  `CREATE INDEX IF NOT EXISTS idx_recommendations_filter ON budget_recommendations(status, priority, category)`,
  `CREATE INDEX IF NOT EXISTS idx_recommendations_month ON budget_recommendations(month)`,
  `CREATE INDEX IF NOT EXISTS idx_recommendation_history_rec ON recommendation_history(recommendation_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_sync_logs_source ON sync_logs(source_key, created_at)`
]

export const INTEGRATION_SEED_STATEMENTS = INTEGRATION_SEEDS.map(
  ([key, name, category, description, authRequired]) => ({
    statement: `INSERT OR IGNORE INTO integration_sources
      (key, name, category, description, auth_required, status, config, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'pending', '{}', datetime('now'), datetime('now'))`,
    values: [key, name, category, description, authRequired]
  })
)
