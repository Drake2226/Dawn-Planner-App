// Batch 6 gamification schema. Ledgers are authoritative; user_progress stays
// as an aggregate cache with additive columns only. No existing tables are
// rebuilt, and existing achievements/progress rows are preserved.

export const GAMIFICATION_TABLE_NAMES = [
  'xp_transactions',
  'point_transactions',
  'level_history',
  'gamification_activities',
  'daily_challenges',
  'weekly_quests',
  'weekly_quest_requirements',
  'reward_items',
  'reward_purchases',
  'user_reward_inventory',
  'streak_protection_usage',
  'virtual_companions',
  'companion_events',
  'companion_reactions'
]

// Columns added to user_progress. Added before any index that references them.
export const GAMIFICATION_BATCH6_ALTERS = [
  { table: 'user_progress', column: 'points_balance', definition: 'INTEGER NOT NULL DEFAULT 0' },
  { table: 'user_progress', column: 'lifetime_points_earned', definition: 'INTEGER NOT NULL DEFAULT 0' },
  { table: 'user_progress', column: 'lifetime_points_spent', definition: 'INTEGER NOT NULL DEFAULT 0' },
  { table: 'user_progress', column: 'level', definition: 'INTEGER NOT NULL DEFAULT 1' }
]

export const GAMIFICATION_BATCH6_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS xp_transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL DEFAULT 'user' CHECK (kind IN ('user','companion')),
    amount INTEGER NOT NULL CHECK (amount > 0),
    reference_key TEXT NOT NULL UNIQUE,
    description TEXT NOT NULL DEFAULT '',
    source_type TEXT NOT NULL DEFAULT '',
    source_id TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS point_transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL CHECK (kind IN ('earn','spend')),
    amount INTEGER NOT NULL CHECK (amount > 0),
    reference_key TEXT NOT NULL UNIQUE,
    description TEXT NOT NULL DEFAULT '',
    source_type TEXT NOT NULL DEFAULT '',
    source_id TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS level_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL DEFAULT 'user' CHECK (kind IN ('user','companion')),
    level INTEGER NOT NULL,
    xp INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS gamification_activities (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    activity_type TEXT NOT NULL,
    source_type TEXT NOT NULL,
    source_id TEXT NOT NULL,
    local_date TEXT NOT NULL,
    occurred_at TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    metadata TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    UNIQUE(activity_type, source_type, source_id)
  )`,
  `CREATE TABLE IF NOT EXISTS daily_challenges (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    challenge_date TEXT NOT NULL,
    template_id TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    icon TEXT NOT NULL DEFAULT 'sparkles',
    tone TEXT NOT NULL DEFAULT 'mint',
    difficulty TEXT NOT NULL DEFAULT 'easy' CHECK (difficulty IN ('easy','medium','hard')),
    activity_types TEXT NOT NULL DEFAULT '[]',
    target INTEGER NOT NULL DEFAULT 1,
    progress INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','completed','expired')),
    xp_reward INTEGER NOT NULL DEFAULT 0,
    points_reward INTEGER NOT NULL DEFAULT 0,
    companion_xp_reward INTEGER NOT NULL DEFAULT 0,
    completed_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(challenge_date, template_id)
  )`,
  `CREATE TABLE IF NOT EXISTS weekly_quests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    week_start TEXT NOT NULL,
    week_end TEXT NOT NULL,
    template_id TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    icon TEXT NOT NULL DEFAULT 'star',
    tone TEXT NOT NULL DEFAULT 'lavender',
    xp_reward INTEGER NOT NULL DEFAULT 0,
    points_reward INTEGER NOT NULL DEFAULT 0,
    companion_xp_reward INTEGER NOT NULL DEFAULT 0,
    bonus_item_code TEXT,
    progress_percent INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','completed','expired')),
    completed_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(week_start, template_id)
  )`,
  `CREATE TABLE IF NOT EXISTS weekly_quest_requirements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    quest_id INTEGER NOT NULL REFERENCES weekly_quests(id) ON DELETE CASCADE,
    requirement_key TEXT NOT NULL,
    label TEXT NOT NULL,
    activity_types TEXT NOT NULL DEFAULT '[]',
    target INTEGER NOT NULL DEFAULT 1,
    mode TEXT NOT NULL DEFAULT 'count' CHECK (mode IN ('count','distinct_days')),
    progress INTEGER NOT NULL DEFAULT 0,
    is_met INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 0,
    UNIQUE(quest_id, requirement_key)
  )`,
  `CREATE TABLE IF NOT EXISTS reward_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL,
    item_type TEXT NOT NULL DEFAULT 'permanent' CHECK (item_type IN ('permanent','consumable')),
    effect_type TEXT NOT NULL,
    effect_value TEXT NOT NULL DEFAULT '{}',
    price INTEGER NOT NULL DEFAULT 0 CHECK (price >= 0),
    icon TEXT NOT NULL DEFAULT 'gift',
    tone TEXT NOT NULL DEFAULT 'butter',
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS reward_purchases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    item_code TEXT NOT NULL,
    item_name TEXT NOT NULL,
    price_paid INTEGER NOT NULL DEFAULT 0,
    idempotency_key TEXT UNIQUE,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS user_reward_inventory (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    item_code TEXT NOT NULL UNIQUE,
    quantity INTEGER NOT NULL DEFAULT 1,
    equipped INTEGER NOT NULL DEFAULT 0,
    acquired_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS streak_protection_usage (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    streak_type TEXT NOT NULL,
    streak_key TEXT NOT NULL,
    protected_date TEXT NOT NULL,
    shields_spent INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    UNIQUE(streak_type, streak_key, protected_date)
  )`,
  `CREATE TABLE IF NOT EXISTS virtual_companions (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    name TEXT NOT NULL,
    species TEXT NOT NULL,
    variant TEXT NOT NULL DEFAULT 'classic',
    xp INTEGER NOT NULL DEFAULT 0,
    level INTEGER NOT NULL DEFAULT 1,
    stage TEXT NOT NULL DEFAULT 'baby',
    mood TEXT NOT NULL DEFAULT 'happy',
    equipped_hat TEXT,
    equipped_face TEXT,
    equipped_neck TEXT,
    equipped_back TEXT,
    equipped_background TEXT,
    equipped_animation TEXT,
    last_interaction_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS companion_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_type TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    xp_delta INTEGER NOT NULL DEFAULT 0,
    mood TEXT NOT NULL DEFAULT 'happy',
    source_type TEXT NOT NULL DEFAULT '',
    source_id TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS companion_reactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    trigger TEXT NOT NULL,
    mood TEXT NOT NULL DEFAULT 'happy',
    message TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  )`
]

export const GAMIFICATION_BATCH6_INDEX_STATEMENTS = [
  `CREATE INDEX IF NOT EXISTS idx_xp_transactions_kind_created ON xp_transactions(kind, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_point_transactions_created ON point_transactions(created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_level_history_kind_created ON level_history(kind, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_gamification_activities_date ON gamification_activities(local_date)`,
  `CREATE INDEX IF NOT EXISTS idx_gamification_activities_type_date ON gamification_activities(activity_type, local_date)`,
  `CREATE INDEX IF NOT EXISTS idx_daily_challenges_date_status ON daily_challenges(challenge_date, status)`,
  `CREATE INDEX IF NOT EXISTS idx_weekly_quests_week_status ON weekly_quests(week_start, status)`,
  `CREATE INDEX IF NOT EXISTS idx_weekly_quest_requirements_quest ON weekly_quest_requirements(quest_id, sort_order)`,
  `CREATE INDEX IF NOT EXISTS idx_reward_items_category ON reward_items(category, sort_order)`,
  `CREATE INDEX IF NOT EXISTS idx_reward_purchases_item ON reward_purchases(item_code)`,
  `CREATE INDEX IF NOT EXISTS idx_streak_protection_type_key ON streak_protection_usage(streak_type, streak_key)`,
  `CREATE INDEX IF NOT EXISTS idx_companion_events_created ON companion_events(created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_companion_reactions_created ON companion_reactions(created_at)`
]
