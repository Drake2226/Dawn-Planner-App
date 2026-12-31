// Batch 2 finance schema (migrations 6-13). Kept additive so migrations 1-5 stay immutable.

export const FINANCE_TABLE_NAMES = [
  'financial_accounts',
  'account_transfers',
  'currency_rates',
  'financial_audit_log',
  'debts',
  'debt_payments',
  'debt_adjustments',
  'bill_occurrences',
  'bill_payments',
  'subscriptions',
  'subscription_price_history',
  'subscription_occurrences',
  'assets',
  'asset_value_history',
  'net_worth_snapshots',
  'forecast_assumptions',
  'receipts',
  'receipt_items',
  'budget_periods',
  'budget_rollover_rules',
  'budget_rollovers',
  'budget_rollover_lots',
  'budget_rollover_adjustments',
  'simulation_scenarios'
]

export const CORE_FINANCE_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS financial_accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    account_type TEXT NOT NULL DEFAULT 'cash'
      CHECK (account_type IN ('cash','savings','checking','ewallet','bank','credit_card','investment','other')),
    institution TEXT NOT NULL DEFAULT '',
    currency TEXT NOT NULL DEFAULT 'PHP',
    initial_balance_minor INTEGER NOT NULL DEFAULT 0,
    color TEXT NOT NULL DEFAULT '#C9E1FA',
    icon TEXT NOT NULL DEFAULT 'wallet',
    is_active INTEGER NOT NULL DEFAULT 1,
    include_in_net_worth INTEGER NOT NULL DEFAULT 1,
    overdraft_allowed INTEGER NOT NULL DEFAULT 0,
    notes TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0,
    archived_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS account_transfers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source_account_id INTEGER NOT NULL REFERENCES financial_accounts(id) ON DELETE RESTRICT,
    destination_account_id INTEGER NOT NULL REFERENCES financial_accounts(id) ON DELETE RESTRICT,
    amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
    currency TEXT NOT NULL,
    dest_amount_minor INTEGER NOT NULL CHECK (dest_amount_minor > 0),
    dest_currency TEXT NOT NULL,
    transfer_date TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    idempotency_key TEXT,
    voided_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    CHECK (source_account_id <> destination_account_id)
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_transfers_idempotency
    ON account_transfers(idempotency_key) WHERE idempotency_key IS NOT NULL AND idempotency_key <> ''`,
  `CREATE INDEX IF NOT EXISTS idx_transfers_date ON account_transfers(transfer_date)`,
  `CREATE INDEX IF NOT EXISTS idx_transfers_source ON account_transfers(source_account_id, transfer_date)`,
  `CREATE INDEX IF NOT EXISTS idx_transfers_destination ON account_transfers(destination_account_id, transfer_date)`,
  `CREATE TABLE IF NOT EXISTS currency_rates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    base_currency TEXT NOT NULL,
    quote_currency TEXT NOT NULL,
    rate_scaled INTEGER NOT NULL CHECK (rate_scaled > 0),
    effective_date TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(base_currency, quote_currency, effective_date)
  )`,
  `CREATE TABLE IF NOT EXISTS financial_audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    entity TEXT NOT NULL,
    entity_id INTEGER,
    action TEXT NOT NULL,
    summary TEXT NOT NULL DEFAULT '',
    details TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_finance_audit_entity ON financial_audit_log(entity, entity_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_finance_accounts_active ON financial_accounts(is_active, sort_order, id)`,
  // Transactions are rebuilt to widen the type CHECK constraint and add ledger fields.
  `CREATE TABLE IF NOT EXISTS transactions_v6 (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT NOT NULL CHECK (type IN ('income','expense','transfer')),
    amount REAL NOT NULL CHECK (amount >= 0),
    amount_minor INTEGER NOT NULL DEFAULT 0 CHECK (amount_minor >= 0),
    currency TEXT NOT NULL DEFAULT '',
    account_id INTEGER REFERENCES financial_accounts(id) ON DELETE SET NULL,
    transfer_id INTEGER REFERENCES account_transfers(id) ON DELETE CASCADE,
    transfer_direction TEXT CHECK (transfer_direction IN ('in','out')),
    source_type TEXT NOT NULL DEFAULT 'manual',
    source_id INTEGER,
    category TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    transaction_date TEXT NOT NULL,
    is_recurring INTEGER NOT NULL DEFAULT 0,
    recurrence TEXT NOT NULL DEFAULT 'none' CHECK (recurrence IN ('none','daily','weekly','monthly')),
    next_date TEXT,
    parent_id INTEGER REFERENCES transactions_v6(id) ON DELETE SET NULL,
    idempotency_key TEXT,
    voided_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_transactions_v6_type_date ON transactions_v6(type, transaction_date)`,
  `CREATE INDEX IF NOT EXISTS idx_transactions_v6_account_date ON transactions_v6(account_id, transaction_date)`,
  `CREATE INDEX IF NOT EXISTS idx_transactions_v6_transfer ON transactions_v6(transfer_id)`,
  `CREATE INDEX IF NOT EXISTS idx_transactions_v6_source ON transactions_v6(source_type, source_id)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_v6_idempotency
    ON transactions_v6(idempotency_key) WHERE idempotency_key IS NOT NULL AND idempotency_key <> ''`
]

export const DEBT_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS debts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    lender TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'other'
      CHECK (category IN ('personal_loan','credit_card','salary_loan','home_loan','car_loan','student_loan','bnpl','other')),
    original_amount_minor INTEGER NOT NULL CHECK (original_amount_minor >= 0),
    opening_balance_minor INTEGER NOT NULL CHECK (opening_balance_minor >= 0),
    currency TEXT NOT NULL DEFAULT 'PHP',
    interest_rate_bps INTEGER NOT NULL DEFAULT 0 CHECK (interest_rate_bps >= 0),
    interest_method TEXT NOT NULL DEFAULT 'amortized'
      CHECK (interest_method IN ('simple','amortized','revolving')),
    minimum_payment_minor INTEGER NOT NULL DEFAULT 0 CHECK (minimum_payment_minor >= 0),
    payment_frequency TEXT NOT NULL DEFAULT 'monthly'
      CHECK (payment_frequency IN ('weekly','biweekly','monthly','quarterly','yearly','custom')),
    interval_count INTEGER NOT NULL DEFAULT 1 CHECK (interval_count >= 1),
    interval_unit TEXT NOT NULL DEFAULT 'month' CHECK (interval_unit IN ('day','week','month','year')),
    start_date TEXT NOT NULL,
    due_date TEXT,
    expected_payoff_date TEXT,
    linked_account_id INTEGER REFERENCES financial_accounts(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paid','archived')),
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_debts_status ON debts(status, due_date)`,
  `CREATE TABLE IF NOT EXISTS debt_payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    debt_id INTEGER NOT NULL REFERENCES debts(id) ON DELETE RESTRICT,
    account_id INTEGER REFERENCES financial_accounts(id) ON DELETE SET NULL,
    transaction_id INTEGER UNIQUE REFERENCES transactions(id) ON DELETE SET NULL,
    payment_date TEXT NOT NULL,
    total_minor INTEGER NOT NULL CHECK (total_minor > 0),
    principal_minor INTEGER NOT NULL CHECK (principal_minor >= 0),
    interest_minor INTEGER NOT NULL DEFAULT 0 CHECK (interest_minor >= 0),
    fees_minor INTEGER NOT NULL DEFAULT 0 CHECK (fees_minor >= 0),
    currency TEXT NOT NULL DEFAULT 'PHP',
    idempotency_key TEXT,
    note TEXT NOT NULL DEFAULT '',
    voided_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    CHECK (principal_minor + interest_minor + fees_minor = total_minor)
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_debt_payments_idempotency
    ON debt_payments(idempotency_key) WHERE idempotency_key IS NOT NULL AND idempotency_key <> ''`,
  `CREATE INDEX IF NOT EXISTS idx_debt_payments_debt ON debt_payments(debt_id, payment_date)`,
  `CREATE TABLE IF NOT EXISTS debt_adjustments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    debt_id INTEGER NOT NULL REFERENCES debts(id) ON DELETE RESTRICT,
    adjustment_date TEXT NOT NULL,
    amount_minor INTEGER NOT NULL CHECK (amount_minor <> 0),
    reason TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_debt_adjustments_debt ON debt_adjustments(debt_id, adjustment_date)`
]

export const BILL_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS recurring_bills_v8 (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'Bills',
    amount REAL NOT NULL CHECK (amount >= 0),
    amount_minor INTEGER NOT NULL DEFAULT 0 CHECK (amount_minor >= 0),
    amount_type TEXT NOT NULL DEFAULT 'fixed' CHECK (amount_type IN ('fixed','variable')),
    currency TEXT NOT NULL DEFAULT 'PHP',
    provider TEXT NOT NULL DEFAULT '',
    frequency TEXT NOT NULL DEFAULT 'monthly'
      CHECK (frequency IN ('daily','weekly','monthly','quarterly','semiannual','yearly','custom')),
    interval_count INTEGER NOT NULL DEFAULT 1 CHECK (interval_count >= 1),
    interval_unit TEXT NOT NULL DEFAULT 'month' CHECK (interval_unit IN ('day','week','month','year')),
    due_date TEXT,
    next_due_date TEXT NOT NULL,
    last_paid_date TEXT,
    end_date TEXT,
    account_id INTEGER REFERENCES financial_accounts(id) ON DELETE SET NULL,
    autopay INTEGER NOT NULL DEFAULT 0,
    reminder_days INTEGER NOT NULL DEFAULT 0 CHECK (reminder_days >= 0),
    reminder_enabled INTEGER NOT NULL DEFAULT 1,
    active INTEGER NOT NULL DEFAULT 1,
    archived INTEGER NOT NULL DEFAULT 0,
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_recurring_bills_v8_due ON recurring_bills_v8(active, next_due_date)`,
  `CREATE TABLE IF NOT EXISTS bill_occurrences (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bill_id INTEGER NOT NULL REFERENCES recurring_bills(id) ON DELETE CASCADE,
    occurrence_date TEXT NOT NULL,
    expected_amount_minor INTEGER NOT NULL DEFAULT 0 CHECK (expected_amount_minor >= 0),
    status TEXT NOT NULL DEFAULT 'upcoming' CHECK (status IN ('upcoming','paid','skipped','cancelled')),
    paid_at TEXT,
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(bill_id, occurrence_date)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_bill_occurrences_due ON bill_occurrences(status, occurrence_date)`,
  `CREATE TABLE IF NOT EXISTS bill_payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bill_id INTEGER NOT NULL REFERENCES recurring_bills(id) ON DELETE RESTRICT,
    occurrence_id INTEGER NOT NULL UNIQUE REFERENCES bill_occurrences(id) ON DELETE RESTRICT,
    account_id INTEGER REFERENCES financial_accounts(id) ON DELETE SET NULL,
    transaction_id INTEGER UNIQUE REFERENCES transactions(id) ON DELETE SET NULL,
    payment_date TEXT NOT NULL,
    amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
    currency TEXT NOT NULL DEFAULT 'PHP',
    idempotency_key TEXT,
    note TEXT NOT NULL DEFAULT '',
    voided_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_bill_payments_idempotency
    ON bill_payments(idempotency_key) WHERE idempotency_key IS NOT NULL AND idempotency_key <> ''`,
  `CREATE INDEX IF NOT EXISTS idx_bill_payments_bill ON bill_payments(bill_id, payment_date)`
]

export const SUBSCRIPTION_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS subscriptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    provider TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'Bills',
    plan_name TEXT NOT NULL DEFAULT '',
    amount_minor INTEGER NOT NULL CHECK (amount_minor >= 0),
    currency TEXT NOT NULL DEFAULT 'PHP',
    billing_frequency TEXT NOT NULL DEFAULT 'monthly'
      CHECK (billing_frequency IN ('daily','weekly','monthly','quarterly','semiannual','yearly','custom')),
    interval_count INTEGER NOT NULL DEFAULT 1 CHECK (interval_count >= 1),
    interval_unit TEXT NOT NULL DEFAULT 'month' CHECK (interval_unit IN ('day','week','month','year')),
    next_billing_date TEXT,
    payment_method TEXT NOT NULL DEFAULT '',
    account_id INTEGER REFERENCES financial_accounts(id) ON DELETE SET NULL,
    trial_start_date TEXT,
    trial_end_date TEXT,
    auto_renew INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','cancelled')),
    paused_at TEXT,
    cancelled_at TEXT,
    reminder_days INTEGER NOT NULL DEFAULT 3 CHECK (reminder_days >= 0),
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_subscriptions_status ON subscriptions(status, next_billing_date)`,
  `CREATE TABLE IF NOT EXISTS subscription_price_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    subscription_id INTEGER NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
    old_amount_minor INTEGER,
    new_amount_minor INTEGER NOT NULL CHECK (new_amount_minor >= 0),
    currency TEXT NOT NULL DEFAULT 'PHP',
    effective_date TEXT NOT NULL,
    reason TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_sub_price_history ON subscription_price_history(subscription_id, effective_date)`,
  `CREATE TABLE IF NOT EXISTS subscription_occurrences (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    subscription_id INTEGER NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
    occurrence_date TEXT NOT NULL,
    expected_amount_minor INTEGER NOT NULL DEFAULT 0 CHECK (expected_amount_minor >= 0),
    status TEXT NOT NULL DEFAULT 'upcoming' CHECK (status IN ('upcoming','charged','skipped','cancelled')),
    transaction_id INTEGER UNIQUE REFERENCES transactions(id) ON DELETE SET NULL,
    charged_at TEXT,
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(subscription_id, occurrence_date)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_sub_occurrences_due ON subscription_occurrences(status, occurrence_date)`
]

export const NET_WORTH_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS assets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    asset_type TEXT NOT NULL DEFAULT 'other'
      CHECK (asset_type IN ('cash','bank','savings','investment','real_estate','vehicle','valuables','other')),
    value_minor INTEGER NOT NULL DEFAULT 0 CHECK (value_minor >= 0),
    currency TEXT NOT NULL DEFAULT 'PHP',
    acquisition_date TEXT,
    description TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    linked_account_id INTEGER REFERENCES financial_accounts(id) ON DELETE SET NULL,
    include_in_net_worth INTEGER NOT NULL DEFAULT 1,
    is_archived INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_assets_active ON assets(is_archived, asset_type)`,
  `CREATE TABLE IF NOT EXISTS asset_value_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    asset_id INTEGER NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
    value_minor INTEGER NOT NULL CHECK (value_minor >= 0),
    recorded_date TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    UNIQUE(asset_id, recorded_date)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_asset_history_asset ON asset_value_history(asset_id, recorded_date)`,
  `CREATE TABLE IF NOT EXISTS net_worth_snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    snapshot_date TEXT NOT NULL,
    period_type TEXT NOT NULL DEFAULT 'manual'
      CHECK (period_type IN ('daily','weekly','monthly','yearly','manual')),
    currency TEXT NOT NULL DEFAULT 'PHP',
    total_assets_minor INTEGER NOT NULL DEFAULT 0,
    total_liabilities_minor INTEGER NOT NULL DEFAULT 0,
    net_worth_minor INTEGER NOT NULL DEFAULT 0,
    breakdown TEXT NOT NULL DEFAULT '{}',
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    UNIQUE(snapshot_date, period_type)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_net_worth_snapshots_date ON net_worth_snapshots(snapshot_date)`,
  `CREATE TABLE IF NOT EXISTS forecast_assumptions (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    currency TEXT NOT NULL DEFAULT 'PHP',
    include_confirmed INTEGER NOT NULL DEFAULT 1,
    include_recurring INTEGER NOT NULL DEFAULT 1,
    include_bills INTEGER NOT NULL DEFAULT 1,
    include_subscriptions INTEGER NOT NULL DEFAULT 1,
    include_debt_minimums INTEGER NOT NULL DEFAULT 1,
    include_budget_warnings INTEGER NOT NULL DEFAULT 1,
    discretionary_monthly_minor INTEGER NOT NULL DEFAULT 0,
    income_override_minor INTEGER,
    buffer_minor INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
  )`
]

export const RECEIPT_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS receipts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    file_ref TEXT NOT NULL DEFAULT '',
    file_name TEXT NOT NULL DEFAULT '',
    mime_type TEXT NOT NULL DEFAULT '',
    file_size INTEGER NOT NULL DEFAULT 0,
    sha256 TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT 'upload' CHECK (source IN ('camera','upload','gallery','manual')),
    status TEXT NOT NULL DEFAULT 'draft'
      CHECK (status IN ('draft','processing','needs_review','confirmed','failed','discarded')),
    merchant TEXT NOT NULL DEFAULT '',
    transaction_date TEXT,
    currency TEXT NOT NULL DEFAULT 'PHP',
    subtotal_minor INTEGER,
    tax_minor INTEGER,
    discount_minor INTEGER,
    total_minor INTEGER,
    payment_method TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT '',
    account_id INTEGER REFERENCES financial_accounts(id) ON DELETE SET NULL,
    transaction_id INTEGER UNIQUE REFERENCES transactions(id) ON DELETE SET NULL,
    bill_payment_id INTEGER REFERENCES bill_payments(id) ON DELETE SET NULL,
    raw_text TEXT NOT NULL DEFAULT '',
    extraction_source TEXT NOT NULL DEFAULT 'manual' CHECK (extraction_source IN ('manual','local_ocr','cloud_ai')),
    confidence TEXT NOT NULL DEFAULT '{}',
    idempotency_key TEXT,
    confirmed_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_receipts_idempotency
    ON receipts(idempotency_key) WHERE idempotency_key IS NOT NULL AND idempotency_key <> ''`,
  `CREATE INDEX IF NOT EXISTS idx_receipts_sha ON receipts(sha256)`,
  `CREATE INDEX IF NOT EXISTS idx_receipts_status ON receipts(status, created_at)`,
  `CREATE TABLE IF NOT EXISTS receipt_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    receipt_id INTEGER NOT NULL REFERENCES receipts(id) ON DELETE CASCADE,
    description TEXT NOT NULL DEFAULT '',
    quantity TEXT NOT NULL DEFAULT '1',
    unit_price_minor INTEGER,
    total_minor INTEGER,
    sort_order INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE INDEX IF NOT EXISTS idx_receipt_items_receipt ON receipt_items(receipt_id, sort_order)`
]

export const ROLLOVER_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS budget_periods (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    period_key TEXT NOT NULL UNIQUE,
    label TEXT NOT NULL DEFAULT '',
    period_type TEXT NOT NULL DEFAULT 'monthly' CHECK (period_type IN ('monthly','custom')),
    start_date TEXT,
    end_date TEXT,
    closed_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS budget_rollover_rules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    category TEXT NOT NULL UNIQUE,
    mode TEXT NOT NULL DEFAULT 'none'
      CHECK (mode IN ('none','unused','overspend','both','custom')),
    max_carry_minor INTEGER CHECK (max_carry_minor IS NULL OR max_carry_minor >= 0),
    max_overspend_minor INTEGER CHECK (max_overspend_minor IS NULL OR max_overspend_minor >= 0),
    expiry_periods INTEGER CHECK (expiry_periods IS NULL OR expiry_periods >= 1),
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS budget_rollovers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    category TEXT NOT NULL,
    source_period TEXT NOT NULL,
    destination_period TEXT NOT NULL,
    source_budget_id INTEGER REFERENCES budgets(id) ON DELETE SET NULL,
    rule_id INTEGER REFERENCES budget_rollover_rules(id) ON DELETE SET NULL,
    rule_mode TEXT NOT NULL,
    original_budget_minor INTEGER NOT NULL DEFAULT 0,
    actual_spending_minor INTEGER NOT NULL DEFAULT 0,
    unused_minor INTEGER NOT NULL DEFAULT 0,
    overspend_minor INTEGER NOT NULL DEFAULT 0,
    rollover_amount_minor INTEGER NOT NULL DEFAULT 0,
    capped INTEGER NOT NULL DEFAULT 0,
    idempotency_key TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'applied' CHECK (status IN ('applied','reversed')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(category, source_period)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_budget_rollovers_destination ON budget_rollovers(category, destination_period)`,
  `CREATE TABLE IF NOT EXISTS budget_rollover_lots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    category TEXT NOT NULL,
    origin_period TEXT NOT NULL,
    available_period TEXT NOT NULL,
    rollover_id INTEGER REFERENCES budget_rollovers(id) ON DELETE CASCADE,
    amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
    remaining_minor INTEGER NOT NULL CHECK (remaining_minor >= 0),
    expires_period TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_budget_rollover_lots_period ON budget_rollover_lots(category, available_period)`,
  `CREATE TABLE IF NOT EXISTS budget_rollover_adjustments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    category TEXT NOT NULL,
    period_key TEXT NOT NULL,
    amount_minor INTEGER NOT NULL CHECK (amount_minor <> 0),
    reason TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  )`
]

export const SIMULATOR_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS simulation_scenarios (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    type TEXT NOT NULL
      CHECK (type IN ('savings','debt_payoff','monthly_budget','affordability','emergency_fund','what_if')),
    currency TEXT NOT NULL DEFAULT 'PHP',
    inputs TEXT NOT NULL DEFAULT '{}',
    results TEXT NOT NULL DEFAULT '{}',
    notes TEXT NOT NULL DEFAULT '',
    is_favorite INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_simulation_scenarios_type ON simulation_scenarios(type, updated_at)`
]

export const ROLLOVER_ALTERS = [
  { table: 'budgets', column: 'base_amount_minor', definition: 'INTEGER' },
  { table: 'budgets', column: 'currency', definition: "TEXT NOT NULL DEFAULT 'PHP'" }
]

// Table rebuild definitions shared by the migration runner and schema tests so
// the data-copy SQL is verified against the real migration path.
export const TRANSACTIONS_V6_REBUILD = {
  newTable: 'transactions_v6',
  oldTable: 'transactions',
  columns: [
    'id', 'type', 'amount', 'amount_minor', 'currency', 'account_id', 'transfer_id',
    'transfer_direction', 'source_type', 'source_id', 'category', 'note', 'transaction_date',
    'is_recurring', 'recurrence', 'next_date', 'parent_id', 'idempotency_key', 'voided_at',
    'created_at', 'updated_at'
  ],
  selectSql: `SELECT id, type, amount, CAST(ROUND(amount * 100) AS INTEGER), '',
    NULL, NULL, NULL, 'manual', NULL, category, note, transaction_date, is_recurring, recurrence,
    next_date, parent_id, NULL, NULL, created_at, updated_at FROM transactions`,
  indexes: [
    `DROP INDEX IF EXISTS idx_transactions_v6_type_date`,
    `DROP INDEX IF EXISTS idx_transactions_v6_account_date`,
    `DROP INDEX IF EXISTS idx_transactions_v6_transfer`,
    `DROP INDEX IF EXISTS idx_transactions_v6_source`,
    `DROP INDEX IF EXISTS idx_transactions_v6_idempotency`,
    `CREATE INDEX IF NOT EXISTS idx_transactions_type_date ON transactions(type, transaction_date)`,
    `CREATE INDEX IF NOT EXISTS idx_transactions_account_date ON transactions(account_id, transaction_date)`,
    `CREATE INDEX IF NOT EXISTS idx_transactions_transfer ON transactions(transfer_id)`,
    `CREATE INDEX IF NOT EXISTS idx_transactions_source ON transactions(source_type, source_id)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_idempotency
      ON transactions(idempotency_key) WHERE idempotency_key IS NOT NULL AND idempotency_key <> ''`
  ]
}

export const RECURRING_BILLS_V8_REBUILD = {
  newTable: 'recurring_bills_v8',
  oldTable: 'recurring_bills',
  columns: [
    'id', 'name', 'category', 'amount', 'amount_minor', 'amount_type', 'currency', 'provider',
    'frequency', 'interval_count', 'interval_unit', 'due_date', 'next_due_date', 'last_paid_date',
    'end_date', 'account_id', 'autopay', 'reminder_days', 'reminder_enabled', 'active', 'archived',
    'notes', 'created_at', 'updated_at'
  ],
  selectSql: `SELECT id, name, category, amount, CAST(ROUND(amount * 100) AS INTEGER),
    'fixed', 'PHP', provider, frequency, 1, 'month', due_date, next_due_date, last_paid_date,
    NULL, NULL, 0, 0, 1, active, 0, notes, created_at, updated_at FROM recurring_bills`,
  indexes: [
    `DROP INDEX IF EXISTS idx_recurring_bills_v8_due`,
    `CREATE INDEX IF NOT EXISTS idx_recurring_bills_due ON recurring_bills(active, next_due_date)`
  ]
}
