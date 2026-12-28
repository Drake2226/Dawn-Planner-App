import { insert, query, run } from 'src/database/connection'
import { nowISO, updateById } from './helpers'

const COLUMNS = ['type', 'name', 'color', 'icon', 'is_default']

export async function listCategories(type = null) {
  if (type) {
    return query('SELECT * FROM categories WHERE type = ? ORDER BY is_default DESC, name COLLATE NOCASE', [type])
  }
  return query('SELECT * FROM categories ORDER BY type, is_default DESC, name COLLATE NOCASE')
}

export async function getCategory(id) {
  const rows = await query('SELECT * FROM categories WHERE id = ?', [id])
  return rows[0] || null
}

export async function createCategory({ type, name, color = '#FFC9B5', icon = 'folder' }) {
  const cleanName = String(name || '').trim()
  if (!cleanName) throw new Error('Category name is required.')
  const existing = await query('SELECT id FROM categories WHERE type = ? AND LOWER(name) = LOWER(?)', [type, cleanName])
  if (existing.length) throw new Error('That category already exists.')
  const now = nowISO()
  return insert(
    `INSERT INTO categories (type, name, color, icon, is_default, created_at, updated_at)
     VALUES (?, ?, ?, ?, 0, ?, ?)`,
    [type, cleanName, color, icon, now, now]
  )
}

export async function updateCategory(id, data) {
  await updateById('categories', COLUMNS, id, data)
}

export async function deleteCategory(id) {
  await run('DELETE FROM categories WHERE id = ? AND is_default = 0', [id])
}
