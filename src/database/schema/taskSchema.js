// Batch 1 task foundation schema. Kept additive so migrations 1-14 stay immutable.

export const TASK_BATCH1_ALTERS = [
  { table: 'tasks', column: 'idempotency_key', definition: 'TEXT' }
]

export const TASK_BATCH1_INDEX_STATEMENTS = [
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_tasks_idempotency_key
    ON tasks(idempotency_key) WHERE idempotency_key IS NOT NULL AND idempotency_key <> ''`
]
