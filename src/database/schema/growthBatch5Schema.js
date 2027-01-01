// Batch 5 personal growth schema. Adds life areas, goal roadmaps (reusing
// goal_milestones), reusable vision boards, and goal reviews. Existing tables
// are only extended with additive columns; nothing is rebuilt or replaced.

export const GROWTH_TABLE_NAMES = [
  'life_areas',
  'life_area_assessments',
  'goal_roadmaps',
  'vision_boards',
  'vision_board_items',
  'goal_reviews',
  'goal_review_responses',
  'goal_review_snapshots',
  'goal_review_schedules'
]

// Columns added to existing tables. Added before the indexes that use them.
export const GROWTH_BATCH5_ALTERS = [
  { table: 'personal_goals', column: 'life_area_id', definition: 'INTEGER REFERENCES life_areas(id) ON DELETE SET NULL' },
  { table: 'personal_goals', column: 'priority', definition: "TEXT NOT NULL DEFAULT 'medium'" },
  { table: 'personal_goals', column: 'is_on_hold', definition: 'INTEGER NOT NULL DEFAULT 0' },
  { table: 'personal_goals', column: 'start_date', definition: 'TEXT' },
  { table: 'goal_milestones', column: 'description', definition: "TEXT NOT NULL DEFAULT ''" },
  { table: 'goal_milestones', column: 'notes', definition: "TEXT NOT NULL DEFAULT ''" },
  { table: 'goal_milestones', column: 'completed_at', definition: 'TEXT' },
  { table: 'tasks', column: 'goal_id', definition: 'INTEGER REFERENCES personal_goals(id) ON DELETE SET NULL' },
  { table: 'tasks', column: 'goal_milestone_id', definition: 'INTEGER REFERENCES goal_milestones(id) ON DELETE SET NULL' }
]

export const GROWTH_BATCH5_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS life_areas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    description TEXT NOT NULL DEFAULT '',
    icon TEXT NOT NULL DEFAULT 'sparkles',
    color TEXT NOT NULL DEFAULT '#DCD2FF',
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_default INTEGER NOT NULL DEFAULT 0,
    is_archived INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS life_area_assessments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    life_area_id INTEGER NOT NULL REFERENCES life_areas(id) ON DELETE CASCADE,
    rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 10),
    note TEXT NOT NULL DEFAULT '',
    assessed_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS goal_roadmaps (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    goal_id INTEGER NOT NULL UNIQUE REFERENCES personal_goals(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    start_date TEXT,
    target_date TEXT,
    priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low','medium','high','urgent')),
    life_area_id INTEGER REFERENCES life_areas(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'not_started'
      CHECK (status IN ('not_started','in_progress','on_hold','completed','cancelled')),
    reminder_enabled INTEGER NOT NULL DEFAULT 1,
    reminder_time TEXT NOT NULL DEFAULT '09:00',
    reminder_days_before INTEGER NOT NULL DEFAULT 1 CHECK (reminder_days_before >= 0),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS vision_boards (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    life_area_id INTEGER REFERENCES life_areas(id) ON DELETE SET NULL,
    theme TEXT NOT NULL DEFAULT 'mint'
      CHECK (theme IN ('mint','peach','lavender','sky','butter','rose','dusk')),
    background TEXT NOT NULL DEFAULT '',
    is_featured INTEGER NOT NULL DEFAULT 0,
    is_archived INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS vision_board_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    board_id INTEGER NOT NULL REFERENCES vision_boards(id) ON DELETE CASCADE,
    item_type TEXT NOT NULL
      CHECK (item_type IN ('image','quote','note','affirmation','goal','milestone')),
    title TEXT NOT NULL DEFAULT '',
    content TEXT NOT NULL DEFAULT '',
    image_path TEXT NOT NULL DEFAULT '',
    goal_id INTEGER REFERENCES personal_goals(id) ON DELETE SET NULL,
    milestone_id INTEGER REFERENCES goal_milestones(id) ON DELETE SET NULL,
    life_area_id INTEGER REFERENCES life_areas(id) ON DELETE SET NULL,
    color TEXT NOT NULL DEFAULT '#DCD2FF',
    size TEXT NOT NULL DEFAULT 'medium' CHECK (size IN ('small','medium','large')),
    position_x INTEGER NOT NULL DEFAULT 0,
    position_y INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS goal_reviews (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    review_type TEXT NOT NULL CHECK (review_type IN ('weekly','monthly','quarterly','yearly','custom')),
    title TEXT NOT NULL DEFAULT '',
    period_start TEXT NOT NULL,
    period_end TEXT NOT NULL,
    review_date TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','completed')),
    completed_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS goal_review_responses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    review_id INTEGER NOT NULL REFERENCES goal_reviews(id) ON DELETE CASCADE,
    question_key TEXT NOT NULL,
    question_text TEXT NOT NULL,
    response_text TEXT NOT NULL DEFAULT '',
    position INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(review_id, question_key)
  )`,
  `CREATE TABLE IF NOT EXISTS goal_review_snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    review_id INTEGER NOT NULL REFERENCES goal_reviews(id) ON DELETE CASCADE,
    snapshot_type TEXT NOT NULL CHECK (snapshot_type IN ('stats','goals','milestones','life_areas')),
    data TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS goal_review_schedules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    review_type TEXT NOT NULL DEFAULT 'monthly'
      CHECK (review_type IN ('weekly','monthly','quarterly','yearly','custom')),
    interval_days INTEGER NOT NULL DEFAULT 30 CHECK (interval_days >= 1),
    reminder_time TEXT NOT NULL DEFAULT '09:00',
    is_enabled INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`
]

export const GROWTH_BATCH5_INDEX_STATEMENTS = [
  `CREATE INDEX IF NOT EXISTS idx_life_areas_order ON life_areas(is_archived, sort_order)`,
  `CREATE INDEX IF NOT EXISTS idx_life_area_assessments_area ON life_area_assessments(life_area_id, assessed_at)`,
  `CREATE INDEX IF NOT EXISTS idx_goal_roadmaps_goal ON goal_roadmaps(goal_id)`,
  `CREATE INDEX IF NOT EXISTS idx_vision_boards_featured ON vision_boards(is_archived, is_featured, sort_order)`,
  `CREATE INDEX IF NOT EXISTS idx_vision_board_items_board ON vision_board_items(board_id)`,
  `CREATE INDEX IF NOT EXISTS idx_goal_reviews_status ON goal_reviews(status, review_date)`,
  `CREATE INDEX IF NOT EXISTS idx_goal_review_responses_review ON goal_review_responses(review_id, position)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_goal_review_snapshots_type ON goal_review_snapshots(review_id, snapshot_type)`,
  `CREATE INDEX IF NOT EXISTS idx_tasks_goal ON tasks(goal_id)`,
  `CREATE INDEX IF NOT EXISTS idx_tasks_goal_milestone ON tasks(goal_milestone_id)`
]

// [name, icon, color] – icons use lucide names mapped in the UI.
export const GROWTH_DEFAULT_LIFE_AREAS = [
  ['Health and Fitness', 'heart-pulse', '#C9EBD9'],
  ['Career and Work', 'briefcase', '#C9E1FA'],
  ['Finance and Money', 'piggy-bank', '#FFE8A8'],
  ['Relationships and Family', 'users', '#F5C9D9'],
  ['Personal Growth', 'sprout', '#DCD2FF'],
  ['Mental and Emotional Well-being', 'brain', '#FFC9B5'],
  ['Recreation and Fun', 'palette', '#B8D8F0'],
  ['Environment and Lifestyle', 'home', '#E6CFF2']
]
