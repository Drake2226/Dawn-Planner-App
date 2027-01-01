import { insert, query, run, transaction } from 'src/database/connection'
import { nowISO, updateById } from './helpers'

const BOARD_COLUMNS = [
  'title', 'description', 'life_area_id', 'theme', 'background', 'is_featured', 'is_archived', 'sort_order'
]
const ITEM_COLUMNS = [
  'title', 'content', 'image_path', 'item_type', 'goal_id', 'milestone_id', 'life_area_id', 'color',
  'size', 'position_x', 'position_y'
]

export async function listBoards({ includeArchived = true } = {}) {
  const where = includeArchived ? '1 = 1' : 'is_archived = 0'
  return query(
    `SELECT * FROM vision_boards WHERE ${where}
     ORDER BY is_archived ASC, is_featured DESC, sort_order ASC, id ASC`
  )
}

export async function getBoard(id) {
  const rows = await query('SELECT * FROM vision_boards WHERE id = ?', [id])
  return rows[0] || null
}

export async function findFeaturedBoard() {
  const rows = await query('SELECT * FROM vision_boards WHERE is_featured = 1 AND is_archived = 0 ORDER BY id ASC LIMIT 1')
  return rows[0] || null
}

export async function createBoard(data) {
  const now = nowISO()
  return insert(
    `INSERT INTO vision_boards (
      title, description, life_area_id, theme, background, is_featured, is_archived, sort_order, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
    [
      String(data.title || '').trim(),
      String(data.description || '').trim(),
      data.life_area_id ? Number(data.life_area_id) : null,
      data.theme || 'mint',
      data.background || '',
      Number(data.is_featured) ? 1 : 0,
      Number(data.sort_order) || 0,
      now,
      now
    ]
  )
}

export async function updateBoard(id, data) {
  const copy = { ...data }
  if (copy.life_area_id !== undefined) copy.life_area_id = copy.life_area_id ? Number(copy.life_area_id) : null
  if (copy.is_featured !== undefined) copy.is_featured = copy.is_featured ? 1 : 0
  if (copy.is_archived !== undefined) copy.is_archived = copy.is_archived ? 1 : 0
  await updateById('vision_boards', BOARD_COLUMNS, id, copy)
}

export async function clearFeaturedBoards(exceptId = null) {
  await run(
    'UPDATE vision_boards SET is_featured = 0, updated_at = ? WHERE is_featured = 1 AND id != ?',
    [nowISO(), exceptId ?? 0]
  )
}

export async function setBoardFeatured(id, featured) {
  await updateById('vision_boards', ['is_featured'], id, { is_featured: featured ? 1 : 0 })
}

export async function deleteBoard(id) {
  await run('DELETE FROM vision_boards WHERE id = ?', [id])
}

export async function listBoardItems(boardId) {
  return query(
    'SELECT * FROM vision_board_items WHERE board_id = ? ORDER BY position_y ASC, position_x ASC, id ASC',
    [boardId]
  )
}

export async function listAllBoardItems() {
  return query('SELECT * FROM vision_board_items ORDER BY board_id ASC, position_y ASC, position_x ASC, id ASC')
}

export async function getBoardItem(id) {
  const rows = await query('SELECT * FROM vision_board_items WHERE id = ?', [id])
  return rows[0] || null
}

export async function createBoardItem(data) {
  const now = nowISO()
  return insert(
    `INSERT INTO vision_board_items (
      board_id, item_type, title, content, image_path, goal_id, milestone_id, life_area_id, color, size,
      position_x, position_y, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      Number(data.board_id),
      data.item_type,
      String(data.title || '').trim(),
      String(data.content || '').trim(),
      data.image_path || '',
      data.goal_id ? Number(data.goal_id) : null,
      data.milestone_id ? Number(data.milestone_id) : null,
      data.life_area_id ? Number(data.life_area_id) : null,
      data.color || '#DCD2FF',
      data.size || 'medium',
      Math.max(0, Number(data.position_x) || 0),
      Math.max(0, Number(data.position_y) || 0),
      now,
      now
    ]
  )
}

export async function updateBoardItem(id, data) {
  const copy = { ...data }
  for (const key of ['goal_id', 'milestone_id', 'life_area_id']) {
    if (copy[key] !== undefined) copy[key] = copy[key] ? Number(copy[key]) : null
  }
  await updateById('vision_board_items', ITEM_COLUMNS, id, copy)
}

export async function deleteBoardItem(id) {
  await run('DELETE FROM vision_board_items WHERE id = ?', [id])
}

export async function duplicateBoardRows(boardId) {
  return transaction(async () => {
    const board = await getBoard(boardId)
    if (!board) throw new Error('Vision board not found.')
    const items = await listBoardItems(boardId)
    const now = nowISO()
    const newBoardId = await insert(
      `INSERT INTO vision_boards (
        title, description, life_area_id, theme, background, is_featured, is_archived, sort_order, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?, ?)`,
      [
        `${board.title} (copy)`,
        board.description,
        board.life_area_id ?? null,
        board.theme,
        board.background,
        Number(board.sort_order) + 1,
        now,
        now
      ]
    )
    for (const item of items) {
      await insert(
        `INSERT INTO vision_board_items (
          board_id, item_type, title, content, image_path, goal_id, milestone_id, life_area_id, color, size,
          position_x, position_y, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          newBoardId, item.item_type, item.title, item.content, item.image_path, item.goal_id ?? null,
          item.milestone_id ?? null, item.life_area_id ?? null, item.color, item.size,
          item.position_x, item.position_y, now, now
        ]
      )
    }
    return newBoardId
  })
}
