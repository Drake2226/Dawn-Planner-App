import { run } from 'src/database/connection'

export const nowISO = () => new Date().toISOString()
export const todayStamp = () => new Date().toISOString().slice(0, 10)

export function boolInt(value) {
  return value ? 1 : 0
}

export function likeTerm(term) {
  return `%${String(term || '').trim().toLowerCase()}%`
}

export function placeholders(count) {
  return Array.from({ length: count }, () => '?').join(', ')
}

export async function updateById(table, allowedColumns, id, data) {
  const keys = allowedColumns.filter(key => data[key] !== undefined)
  if (!keys.length) return

  const values = keys.map(key => {
    const value = data[key]
    if (value === undefined) return null
    if (typeof value === 'boolean') return value ? 1 : 0
    return value
  })

  const sets = keys.map(key => `${key} = ?`)
  if (!keys.includes('updated_at')) {
    sets.push('updated_at = ?')
    values.push(nowISO())
  }
  values.push(id)

  await run(`UPDATE ${table} SET ${sets.join(', ')} WHERE id = ?`, values)
}
