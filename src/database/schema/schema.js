import { BUDGET_TABLE_NAMES } from './budgetSchema.js'
import { FINANCE_TABLE_NAMES } from './financeSchema.js'
import { JOURNAL_TABLE_NAMES } from './journalSchema.js'
import { WELLNESS_TABLE_NAMES } from './wellnessBatch4Schema.js'
import { GROWTH_TABLE_NAMES } from './growthBatch5Schema.js'
import { GAMIFICATION_TABLE_NAMES } from './gamificationBatch6Schema.js'
import { CALENDAR_TABLE_NAMES } from './calendarBatch7Schema.js'
import { EXPERIENCE_BATCH8_TABLE_NAMES } from './experienceBatch8Schema.js'
import { AI_BATCH9_TABLE_NAMES } from './aiBatch9Schema.js'
import { SHOPPING_BATCH10_TABLE_NAMES } from './shoppingBatch10Schema.js'
import { SHOPPING_BATCH11_TABLE_NAMES } from './shoppingBatch11Schema.js'

// SQLite schema. All persistent app data lives in these tables.
export const SCHEMA_VERSION = 25

export const TABLE_NAMES = [
  'settings',
  'categories',
  'tasks',
  'subtasks',
  'events',
  'habits',
  'habit_logs',
  'journal_entries',
  'mood_logs',
  ...JOURNAL_TABLE_NAMES,
  'transactions',
  'budgets',
  'savings_goals',
  'books',
  'reading_logs',
  'personal_goals',
  'goal_milestones',
  'wellness_logs',
  'water_logs',
  'step_logs',
  'sleep_logs',
  'achievements',
  'user_progress',
  'notification_records',
  'cycle_logs',
  'focus_sessions',
  'kanban_columns',
  'kanban_task_positions',
  'task_time_blocks',
  ...BUDGET_TABLE_NAMES,
  ...FINANCE_TABLE_NAMES,
  ...WELLNESS_TABLE_NAMES,
  ...GROWTH_TABLE_NAMES,
  ...GAMIFICATION_TABLE_NAMES,
  ...CALENDAR_TABLE_NAMES,
  ...EXPERIENCE_BATCH8_TABLE_NAMES,
  ...AI_BATCH9_TABLE_NAMES,
  ...SHOPPING_BATCH10_TABLE_NAMES,
  ...SHOPPING_BATCH11_TABLE_NAMES
]

export const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT,
    updated_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT NOT NULL,
    name TEXT NOT NULL,
    color TEXT DEFAULT '#FFC9B5',
    icon TEXT DEFAULT 'folder',
    is_default INTEGER NOT NULL DEFAULT 0,
    created_at TEXT,
    updated_at TEXT,
    UNIQUE(type, name)
  )`,
  `CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    due_date TEXT NOT NULL,
    start_time TEXT,
    end_time TEXT,
    priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low','medium','high','urgent')),
    category TEXT NOT NULL DEFAULT 'Personal',
    color TEXT NOT NULL DEFAULT '#FFC9B5',
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','in_progress','completed','cancelled')),
    is_recurring INTEGER NOT NULL DEFAULT 0,
    recurrence TEXT NOT NULL DEFAULT 'none' CHECK (recurrence IN ('none','daily','weekdays','weekly','monthly')),
    reminder_at TEXT,
    notes TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0,
    completed_at TEXT,
    is_urgent INTEGER NOT NULL DEFAULT 0,
    is_important INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS subtasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    is_done INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    start_at TEXT NOT NULL,
    end_at TEXT NOT NULL,
    all_day INTEGER NOT NULL DEFAULT 0,
    category TEXT NOT NULL DEFAULT 'Personal',
    color TEXT NOT NULL DEFAULT '#C9E1FA',
    recurrence TEXT NOT NULL DEFAULT 'none' CHECK (recurrence IN ('none','daily','weekly','monthly','yearly')),
    reminder_minutes INTEGER NOT NULL DEFAULT 15,
    location TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS habits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'Health',
    icon TEXT NOT NULL DEFAULT 'sparkles',
    color TEXT NOT NULL DEFAULT '#C9EBD9',
    frequency_type TEXT NOT NULL DEFAULT 'daily' CHECK (frequency_type IN ('daily','weekly','custom')),
    schedule_days TEXT NOT NULL DEFAULT '[0,1,2,3,4,5,6]',
    target_frequency INTEGER NOT NULL DEFAULT 1 CHECK (target_frequency >= 1),
    reminder_time TEXT,
    start_date TEXT NOT NULL,
    paused INTEGER NOT NULL DEFAULT 0,
    archived INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS habit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    habit_id INTEGER NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
    log_date TEXT NOT NULL,
    completed INTEGER NOT NULL DEFAULT 1,
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(habit_id, log_date)
  )`,
  `CREATE TABLE IF NOT EXISTS journal_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    content TEXT NOT NULL DEFAULT '',
    entry_date TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'Daily',
    tags TEXT NOT NULL DEFAULT '',
    mood TEXT,
    is_favorite INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS mood_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    mood TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    log_date TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT NOT NULL CHECK (type IN ('income','expense')),
    amount REAL NOT NULL CHECK (amount >= 0),
    category TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    transaction_date TEXT NOT NULL,
    is_recurring INTEGER NOT NULL DEFAULT 0,
    recurrence TEXT NOT NULL DEFAULT 'none' CHECK (recurrence IN ('none','daily','weekly','monthly')),
    next_date TEXT,
    parent_id INTEGER REFERENCES transactions(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS budgets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    category TEXT NOT NULL,
    month TEXT NOT NULL,
    amount REAL NOT NULL CHECK (amount >= 0),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(category, month)
  )`,
  `CREATE TABLE IF NOT EXISTS savings_goals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    target_amount REAL NOT NULL CHECK (target_amount > 0),
    current_amount REAL NOT NULL DEFAULT 0,
    target_date TEXT,
    color TEXT NOT NULL DEFAULT '#C9E1FA',
    icon TEXT NOT NULL DEFAULT 'piggy-bank',
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS books (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    author TEXT NOT NULL DEFAULT '',
    cover TEXT NOT NULL DEFAULT '',
    total_pages INTEGER NOT NULL DEFAULT 0,
    current_page INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'want_to_read' CHECK (status IN ('want_to_read','reading','completed','paused')),
    start_date TEXT,
    completion_date TEXT,
    notes TEXT NOT NULL DEFAULT '',
    is_favorite INTEGER NOT NULL DEFAULT 0,
    shelf TEXT NOT NULL DEFAULT 'Uncategorized',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS reading_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    pages_read INTEGER NOT NULL,
    current_page INTEGER NOT NULL,
    log_date TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS personal_goals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'Personal',
    goal_type TEXT NOT NULL DEFAULT 'short' CHECK (goal_type IN ('short','long')),
    target_date TEXT,
    progress INTEGER NOT NULL DEFAULT 0 CHECK (progress >= 0 AND progress <= 100),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','completed','archived')),
    image TEXT NOT NULL DEFAULT '',
    color TEXT NOT NULL DEFAULT '#DCD2FF',
    reminder_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS goal_milestones (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    goal_id INTEGER NOT NULL REFERENCES personal_goals(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    is_done INTEGER NOT NULL DEFAULT 0,
    due_date TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS wellness_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    log_date TEXT NOT NULL UNIQUE,
    water_goal INTEGER NOT NULL DEFAULT 8,
    sleep_goal REAL NOT NULL DEFAULT 8,
    meditation_goal INTEGER NOT NULL DEFAULT 10,
    breathing_goal INTEGER NOT NULL DEFAULT 1,
    steps_goal INTEGER NOT NULL DEFAULT 8000,
    meditation_minutes INTEGER NOT NULL DEFAULT 0,
    breathing_sessions INTEGER NOT NULL DEFAULT 0,
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS water_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    log_date TEXT NOT NULL,
    amount_ml INTEGER NOT NULL DEFAULT 250,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS step_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    log_date TEXT NOT NULL UNIQUE,
    steps INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS sleep_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    log_date TEXT NOT NULL,
    bedtime TEXT,
    wake_time TEXT,
    duration_minutes INTEGER NOT NULL DEFAULT 0,
    quality INTEGER NOT NULL DEFAULT 3 CHECK (quality >= 1 AND quality <= 5),
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS achievements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    icon TEXT NOT NULL DEFAULT 'award',
    xp_reward INTEGER NOT NULL DEFAULT 0,
    unlocked_at TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS user_progress (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    xp INTEGER NOT NULL DEFAULT 0,
    daily_bonus_date TEXT,
    tasks_completed INTEGER NOT NULL DEFAULT 0,
    habits_completed INTEGER NOT NULL DEFAULT 0,
    journals_written INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS notification_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    module TEXT NOT NULL,
    record_id INTEGER,
    title TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    schedule_at TEXT NOT NULL,
    notification_id INTEGER,
    enabled INTEGER NOT NULL DEFAULT 1,
    repeat_rule TEXT NOT NULL DEFAULT 'none',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS cycle_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    log_date TEXT NOT NULL UNIQUE,
    flow TEXT NOT NULL DEFAULT 'none' CHECK (flow IN ('none','light','medium','heavy')),
    symptoms TEXT NOT NULL DEFAULT '[]',
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS focus_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
    session_type TEXT NOT NULL DEFAULT 'focus' CHECK (session_type IN ('focus','short_break','long_break')),
    planned_duration_seconds INTEGER NOT NULL DEFAULT 1500,
    actual_duration_seconds INTEGER NOT NULL DEFAULT 0,
    accumulated_seconds INTEGER NOT NULL DEFAULT 0,
    remaining_seconds INTEGER NOT NULL DEFAULT 0,
    started_at TEXT,
    target_end_at TEXT,
    paused_at TEXT,
    ended_at TEXT,
    status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running','paused','completed','interrupted','cancelled')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS kanban_columns (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    position INTEGER NOT NULL DEFAULT 0,
    color TEXT NOT NULL DEFAULT '#C9E1FA',
    tone TEXT NOT NULL DEFAULT 'sky',
    is_default INTEGER NOT NULL DEFAULT 0,
    is_archived INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS kanban_task_positions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    column_id INTEGER NOT NULL REFERENCES kanban_columns(id) ON DELETE CASCADE,
    position INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(task_id)
  )`,
  `CREATE TABLE IF NOT EXISTS task_time_blocks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    start_at TEXT NOT NULL,
    end_at TEXT NOT NULL,
    timezone TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','in_progress','completed','skipped','cancelled')),
    color TEXT NOT NULL DEFAULT '#C9E1FA',
    recurrence_rule TEXT NOT NULL DEFAULT 'none',
    actual_duration_seconds INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`
]

// Migration 25: sleep_logs allows multiple entries per day (naps, split sleep).
// Shared by the migration runner and schema tests.
export const SLEEP_LOGS_V25_REBUILD = {
  newTable: 'sleep_logs_v25',
  oldTable: 'sleep_logs',
  columns: [
    'id', 'log_date', 'bedtime', 'wake_time', 'duration_minutes', 'quality', 'note',
    'created_at', 'updated_at'
  ],
  selectSql: `SELECT id, log_date, bedtime, wake_time, duration_minutes, quality, note,
    created_at, updated_at FROM sleep_logs`,
  indexes: [`CREATE INDEX IF NOT EXISTS idx_sleep_logs_date ON sleep_logs(log_date)`]
}

export const SLEEP_LOGS_V25_TABLE = `CREATE TABLE sleep_logs_v25 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  log_date TEXT NOT NULL,
  bedtime TEXT,
  wake_time TEXT,
  duration_minutes INTEGER NOT NULL DEFAULT 0,
  quality INTEGER NOT NULL DEFAULT 3 CHECK (quality >= 1 AND quality <= 5),
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
)`

export const INDEX_STATEMENTS = [
  `CREATE INDEX IF NOT EXISTS idx_tasks_due_date ON tasks(due_date, status)`,
  `CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status)`,
  `CREATE INDEX IF NOT EXISTS idx_subtasks_task ON subtasks(task_id, sort_order)`,
  `CREATE INDEX IF NOT EXISTS idx_events_start ON events(start_at)`,
  `CREATE INDEX IF NOT EXISTS idx_habit_logs_habit_date ON habit_logs(habit_id, log_date)`,
  `CREATE INDEX IF NOT EXISTS idx_journal_date ON journal_entries(entry_date)`,
  `CREATE INDEX IF NOT EXISTS idx_journal_favorite ON journal_entries(is_favorite)`,
  `CREATE INDEX IF NOT EXISTS idx_transactions_date ON transactions(transaction_date, type)`,
  `CREATE INDEX IF NOT EXISTS idx_transactions_recurring ON transactions(is_recurring, next_date)`,
  `CREATE INDEX IF NOT EXISTS idx_budgets_month ON budgets(month)`,
  `CREATE INDEX IF NOT EXISTS idx_reading_logs_book ON reading_logs(book_id, log_date)`,
  `CREATE INDEX IF NOT EXISTS idx_goal_milestones_goal ON goal_milestones(goal_id, sort_order)`,
  `CREATE INDEX IF NOT EXISTS idx_water_logs_date ON water_logs(log_date)`,
  `CREATE INDEX IF NOT EXISTS idx_step_logs_date ON step_logs(log_date)`,
  `CREATE INDEX IF NOT EXISTS idx_sleep_logs_date ON sleep_logs(log_date)`,
  `CREATE INDEX IF NOT EXISTS idx_notifications_module ON notification_records(module, record_id)`,
  `CREATE INDEX IF NOT EXISTS idx_notifications_schedule ON notification_records(schedule_at)`,
  `CREATE INDEX IF NOT EXISTS idx_categories_type ON categories(type)`,
  `CREATE INDEX IF NOT EXISTS idx_cycle_logs_date ON cycle_logs(log_date)`,
  `CREATE INDEX IF NOT EXISTS idx_focus_sessions_task ON focus_sessions(task_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_focus_sessions_started ON focus_sessions(started_at)`,
  `CREATE INDEX IF NOT EXISTS idx_focus_sessions_status ON focus_sessions(status)`,
  `CREATE INDEX IF NOT EXISTS idx_kanban_positions_column ON kanban_task_positions(column_id, position)`,
  `CREATE INDEX IF NOT EXISTS idx_kanban_positions_task ON kanban_task_positions(task_id)`,
  `CREATE INDEX IF NOT EXISTS idx_time_blocks_start ON task_time_blocks(start_at)`,
  `CREATE INDEX IF NOT EXISTS idx_time_blocks_end ON task_time_blocks(end_at)`,
  `CREATE INDEX IF NOT EXISTS idx_time_blocks_task ON task_time_blocks(task_id)`
]
