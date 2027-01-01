// Adapter that exposes the app's SQLite connection with the minimal interface
// the gamification engine expects: { query, run, insert, transaction }.
import { insert, query, run, transaction } from 'src/database/connection'

function normalizeRunResult(result) {
  const changesRaw = result?.changes?.changes ?? result?.changes ?? result?.result?.changes ?? 0
  const lastIdRaw = result?.changes?.lastId ?? result?.lastId ?? result?.result?.lastId ?? 0
  return {
    changes: Math.max(0, Number(changesRaw) || 0),
    lastInsertRowid: Math.max(0, Number(lastIdRaw) || 0)
  }
}

export const appAdapter = {
  async query(sql, params = []) {
    return query(sql, params)
  },
  async run(sql, params = []) {
    const result = await run(sql, params)
    return normalizeRunResult(result)
  },
  async insert(sql, params = []) {
    const id = await insert(sql, params)
    return Number(id) || 0
  },
  async transaction(work) {
    return transaction(() => work(appAdapter))
  }
}
