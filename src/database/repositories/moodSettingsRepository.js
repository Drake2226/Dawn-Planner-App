import { insert, query, run } from 'src/database/connection'
import { nowISO, updateById } from './helpers'

const COLUMNS = ['label', 'emoji', 'color', 'score', 'sentiment', 'is_custom', 'sort_order']

export async function listMoodSettings() {
  return query('SELECT * FROM mood_settings ORDER BY sort_order ASC, id ASC')
}

export async function getMoodSettingByKey(key) {
  const rows = await query('SELECT * FROM mood_settings WHERE mood_key = ?', [key])
  return rows[0] || null
}

export async function getMoodSetting(id) {
  const rows = await query('SELECT * FROM mood_settings WHERE id = ?', [id])
  return rows[0] || null
}

export async function createMoodSetting(data) {
  const now = nowISO()
  return insert(
    `INSERT INTO mood_settings
      (mood_key, label, emoji, color, score, sentiment, is_custom, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.mood_key,
      data.label,
      data.emoji ?? '🙂',
      data.color ?? '#E3DEE2',
      Number(data.score) || 0,
      data.sentiment || 'neutral',
      data.is_custom ? 1 : 0,
      Number(data.sort_order) || 0,
      now,
      now
    ]
  )
}

export async function updateMoodSetting(id, data) {
  await updateById('mood_settings', COLUMNS, id, data)
}

export async function deleteMoodSetting(id) {
  await run('DELETE FROM mood_settings WHERE id = ?', [id])
}
