// Batch 1 task foundation schema. Kept additive so migrations 1-14 stay immutable.

export const TASK_BATCH1_ALTERS = [
  { table: 'tasks', column: 'idempotency_key', definition: 'TEXT' }
]

export const TASK_BATCH1_INDEX_STATEMENTS = [
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_tasks_idempotency_key
    ON tasks(idempotency_key) WHERE idempotency_key IS NOT NULL AND idempotency_key <> ''`
]

// Batch 1 completion follow-up (migration 21): additive tags column and query indexes.
export const TASK_FOUNDATION_BATCH1_ALTERS = [
  { table: 'tasks', column: 'tags', definition: "TEXT NOT NULL DEFAULT ''" }
]

export const TASK_FOUNDATION_BATCH1_INDEX_STATEMENTS = [
  `CREATE INDEX IF NOT EXISTS idx_tasks_category ON tasks(category)`,
  `CREATE INDEX IF NOT EXISTS idx_tasks_completed_at ON tasks(completed_at)`,
  `CREATE INDEX IF NOT EXISTS idx_tasks_status_due ON tasks(status, due_date)`,
  `CREATE INDEX IF NOT EXISTS idx_tasks_reminder_at
    ON tasks(reminder_at) WHERE reminder_at IS NOT NULL AND reminder_at <> ''`
]

export const DEFAULT_TASK_CATEGORIES = [
  { name: 'Personal', color: '#FFC9B5', icon: 'user' },
  { name: 'Work', color: '#C9E1FA', icon: 'briefcase' },
  { name: 'Health', color: '#C9EBD9', icon: 'heart-pulse' },
  { name: 'Errands', color: '#FFE8A8', icon: 'shopping-bag' },
  { name: 'Learning', color: '#DCD2FF', icon: 'book-open' }
]
