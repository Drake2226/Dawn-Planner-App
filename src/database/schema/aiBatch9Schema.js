// Batch 9 Dawn AI schema. Additive only: AI preferences, provider metadata,
// conversations, confirmed actions, insights, recommendations, daily plans,
// weekly reviews, journal exclusions and usage metadata. Provider secrets are
// never stored in SQLite.

export const AI_BATCH9_TABLE_NAMES = [
  'ai_preferences',
  'ai_providers',
  'ai_conversations',
  'ai_messages',
  'ai_actions',
  'ai_insights',
  'ai_insight_sources',
  'ai_recommendations',
  'ai_daily_plans',
  'ai_daily_plan_items',
  'ai_weekly_reviews',
  'ai_journal_exclusions',
  'ai_usage',
  'ai_jobs'
]

export const AI_BATCH9_ALTERS = [
  { table: 'habits', column: 'goal_id', definition: 'INTEGER REFERENCES personal_goals(id) ON DELETE SET NULL' }
]

export const AI_BATCH9_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS ai_preferences (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    ai_enabled INTEGER NOT NULL DEFAULT 1,
    journal_analysis_enabled INTEGER NOT NULL DEFAULT 0,
    journal_emotion_analysis_enabled INTEGER NOT NULL DEFAULT 0,
    share_tasks INTEGER NOT NULL DEFAULT 1,
    share_calendar INTEGER NOT NULL DEFAULT 1,
    share_finance INTEGER NOT NULL DEFAULT 1,
    share_habits INTEGER NOT NULL DEFAULT 1,
    share_journal INTEGER NOT NULL DEFAULT 0,
    share_wellness INTEGER NOT NULL DEFAULT 1,
    share_goals INTEGER NOT NULL DEFAULT 1,
    share_gamification INTEGER NOT NULL DEFAULT 1,
    save_conversations INTEGER NOT NULL DEFAULT 1,
    morning_plan_time TEXT NOT NULL DEFAULT '08:00',
    evening_review_time TEXT NOT NULL DEFAULT '20:00',
    notify_morning_plan INTEGER NOT NULL DEFAULT 0,
    notify_priority_tasks INTEGER NOT NULL DEFAULT 1,
    notify_schedule_adjustments INTEGER NOT NULL DEFAULT 1,
    notify_evening_review INTEGER NOT NULL DEFAULT 0,
    focus_window TEXT NOT NULL DEFAULT 'morning',
    start_routine TEXT NOT NULL DEFAULT '',
    end_routine TEXT NOT NULL DEFAULT '',
    break_minutes INTEGER NOT NULL DEFAULT 10,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS ai_providers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    provider_type TEXT NOT NULL DEFAULT 'gateway',
    endpoint TEXT NOT NULL DEFAULT '',
    model TEXT NOT NULL DEFAULT '',
    capabilities TEXT NOT NULL DEFAULT '{}',
    enabled INTEGER NOT NULL DEFAULT 0,
    is_default INTEGER NOT NULL DEFAULT 0,
    priority INTEGER NOT NULL DEFAULT 0,
    timeout_ms INTEGER NOT NULL DEFAULT 20000,
    max_retries INTEGER NOT NULL DEFAULT 1,
    test_status TEXT NOT NULL DEFAULT 'untested',
    test_error TEXT NOT NULL DEFAULT '',
    last_tested_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS ai_conversations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    feature TEXT NOT NULL DEFAULT 'assistant',
    title TEXT NOT NULL DEFAULT 'New conversation',
    context TEXT NOT NULL DEFAULT '{}',
    pending_action_id INTEGER,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS ai_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conversation_id INTEGER NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('user','assistant','system')),
    content TEXT NOT NULL DEFAULT '',
    structured TEXT NOT NULL DEFAULT '{}',
    provider_name TEXT NOT NULL DEFAULT '',
    model TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS ai_actions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conversation_id INTEGER REFERENCES ai_conversations(id) ON DELETE SET NULL,
    feature TEXT NOT NULL DEFAULT 'control',
    action_type TEXT NOT NULL,
    label TEXT NOT NULL DEFAULT '',
    preview TEXT NOT NULL DEFAULT '',
    payload TEXT NOT NULL DEFAULT '{}',
    idempotency_key TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'pending_confirmation'
      CHECK (status IN ('pending_confirmation','confirmed','executed','failed','cancelled')),
    result TEXT NOT NULL DEFAULT '{}',
    error TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    executed_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS ai_insights (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    feature TEXT NOT NULL,
    insight_type TEXT NOT NULL DEFAULT 'summary',
    period_start TEXT,
    period_end TEXT,
    title TEXT NOT NULL,
    summary TEXT NOT NULL DEFAULT '',
    evidence TEXT NOT NULL DEFAULT '{}',
    confidence REAL NOT NULL DEFAULT 0,
    provider_name TEXT NOT NULL DEFAULT '',
    model TEXT NOT NULL DEFAULT '',
    prompt_version TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS ai_insight_sources (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    insight_id INTEGER NOT NULL REFERENCES ai_insights(id) ON DELETE CASCADE,
    module TEXT NOT NULL,
    record_id TEXT NOT NULL,
    label TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS ai_recommendations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    dedupe_key TEXT NOT NULL UNIQUE,
    feature TEXT NOT NULL,
    period_key TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL,
    explanation TEXT NOT NULL DEFAULT '',
    evidence TEXT NOT NULL DEFAULT '{}',
    priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low','medium','high','critical')),
    confidence REAL NOT NULL DEFAULT 0,
    action_type TEXT NOT NULL DEFAULT '',
    action_payload TEXT NOT NULL DEFAULT '{}',
    source_module TEXT NOT NULL DEFAULT '',
    source_record_id TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'active'
      CHECK (status IN ('active','accepted','dismissed','completed')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    resolved_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS ai_daily_plans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    plan_date TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','partially_accepted','accepted')),
    summary TEXT NOT NULL DEFAULT '',
    provider_name TEXT NOT NULL DEFAULT '',
    model TEXT NOT NULL DEFAULT '',
    prompt_version TEXT NOT NULL DEFAULT '',
    context_summary TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS ai_daily_plan_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    plan_id INTEGER NOT NULL REFERENCES ai_daily_plans(id) ON DELETE CASCADE,
    item_type TEXT NOT NULL DEFAULT 'task',
    title TEXT NOT NULL,
    rationale TEXT NOT NULL DEFAULT '',
    bucket TEXT NOT NULL DEFAULT 'should' CHECK (bucket IN ('must','should','could','optional')),
    source_module TEXT NOT NULL DEFAULT '',
    source_id TEXT NOT NULL DEFAULT '',
    proposed_start TEXT,
    proposed_end TEXT,
    editable INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'proposed'
      CHECK (status IN ('proposed','accepted','edited','dismissed','completed')),
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS ai_weekly_reviews (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    week_start TEXT NOT NULL,
    week_end TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'generated' CHECK (status IN ('generated','saved')),
    snapshot TEXT NOT NULL DEFAULT '{}',
    report TEXT NOT NULL DEFAULT '{}',
    reflection TEXT NOT NULL DEFAULT '',
    provider_name TEXT NOT NULL DEFAULT '',
    model TEXT NOT NULL DEFAULT '',
    prompt_version TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS ai_journal_exclusions (
    journal_entry_id INTEGER PRIMARY KEY REFERENCES journal_entries(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS ai_usage (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    feature TEXT NOT NULL,
    provider_name TEXT NOT NULL DEFAULT '',
    model TEXT NOT NULL DEFAULT '',
    request_tokens INTEGER NOT NULL DEFAULT 0,
    response_tokens INTEGER NOT NULL DEFAULT 0,
    latency_ms INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'success' CHECK (status IN ('success','error','blocked','fallback')),
    error_code TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS ai_jobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    feature TEXT NOT NULL,
    period_key TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','completed','failed')),
    error_code TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`
]

export const AI_BATCH9_INDEX_STATEMENTS = [
  `CREATE INDEX IF NOT EXISTS idx_ai_messages_conversation ON ai_messages(conversation_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_ai_actions_status ON ai_actions(status, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_ai_insights_feature ON ai_insights(feature, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_ai_insight_sources_record ON ai_insight_sources(module, record_id)`,
  `CREATE INDEX IF NOT EXISTS idx_ai_recommendations_feature ON ai_recommendations(feature, status, priority)`,
  `CREATE INDEX IF NOT EXISTS idx_ai_daily_plans_date ON ai_daily_plans(plan_date, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_ai_daily_plan_items_plan ON ai_daily_plan_items(plan_id, sort_order)`,
  `CREATE INDEX IF NOT EXISTS idx_ai_weekly_reviews_week ON ai_weekly_reviews(week_start, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_ai_usage_feature ON ai_usage(feature, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_habits_goal ON habits(goal_id)`
]
