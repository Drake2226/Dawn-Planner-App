import * as visionRepo from 'src/database/repositories/visionBoardRepository'
import * as goalRepo from 'src/database/repositories/goalRepository'
import * as lifeAreaRepo from 'src/database/repositories/lifeAreaRepository'
import { piniaInstance } from 'src/stores'
import { useUiStore } from 'src/stores/ui'
import { revokeActivity, trackActivity } from 'src/services/GamificationService'
import {
  VISION_ITEM_TYPES,
  VISION_SIZES,
  VISION_THEME_MAP,
  VISION_THEMES,
  clampItemPosition
} from 'src/utils/growth'
import { todayISO } from 'src/utils/dates'

const ITEM_TYPES = VISION_ITEM_TYPES.map(item => item.value)
const SIZES = VISION_SIZES.map(item => item.value)
const THEMES = VISION_THEMES.map(item => item.value)

function uiRef() {
  return useUiStore(piniaInstance)
}

function normalizeColor(value, fallback = '#DCD2FF') {
  if (/^#[0-9a-fA-F]{6}$/.test(String(value || ''))) return value
  return fallback
}

function normalizeBackground(value) {
  const text = String(value || '').trim()
  if (!text) return ''
  if (/^#[0-9a-fA-F]{6}$/.test(text)) return text
  if (/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(text)) return text
  return ''
}

export async function listBoards() {
  const [boards, items, areas] = await Promise.all([
    visionRepo.listBoards(),
    visionRepo.listAllBoardItems(),
    lifeAreaRepo.listLifeAreas()
  ])
  const areaMap = new Map(areas.map(area => [Number(area.id), area]))
  const counts = new Map()
  for (const item of items) {
    const key = Number(item.board_id)
    counts.set(key, (counts.get(key) || 0) + 1)
  }
  return boards.map(board => ({
    ...board,
    item_count: counts.get(Number(board.id)) || 0,
    life_area_name: areaMap.get(Number(board.life_area_id))?.name || '',
    life_area_color: areaMap.get(Number(board.life_area_id))?.color || ''
  }))
}

export async function getFeaturedBoard() {
  const board = await visionRepo.findFeaturedBoard()
  if (!board) return null
  return getBoardDetail(board.id)
}

export async function getBoardDetail(boardId) {
  const board = await visionRepo.getBoard(boardId)
  if (!board) return null
  const [items, areas, goals] = await Promise.all([
    visionRepo.listBoardItems(boardId),
    lifeAreaRepo.listLifeAreas(),
    goalRepo.listGoals()
  ])
  const archivedGoals = await goalRepo.listGoals({ status: 'archived' })
  const goalMap = new Map([...goals, ...archivedGoals].map(goal => [Number(goal.id), goal]))
  const areaMap = new Map(areas.map(area => [Number(area.id), area]))
  const milestones = await goalRepo.getAllMilestones()
  const milestoneMap = new Map(milestones.map(item => [Number(item.id), item]))
  const decorated = items.map(item => {
    const goal = item.goal_id ? goalMap.get(Number(item.goal_id)) || null : null
    const milestone = item.milestone_id ? milestoneMap.get(Number(item.milestone_id)) || null : null
    const linkedGoal = goal || (milestone ? goalMap.get(Number(milestone.goal_id)) || null : null)
    return {
      ...item,
      goal_title: linkedGoal?.title || '',
      goal_progress: linkedGoal ? Number(linkedGoal.progress) || 0 : null,
      goal_status: linkedGoal?.status || '',
      goal_target_date: linkedGoal?.target_date || null,
      milestone_title: milestone?.title || '',
      milestone_done: milestone ? Number(milestone.is_done) === 1 : false,
      milestone_due_date: milestone?.due_date || null,
      goal_missing: Boolean(item.goal_id) && !linkedGoal,
      life_area_name: areaMap.get(Number(item.life_area_id))?.name || '',
      life_area_color: areaMap.get(Number(item.life_area_id))?.color || ''
    }
  })
  return {
    board: {
      ...board,
      life_area_name: areaMap.get(Number(board.life_area_id))?.name || '',
      life_area_color: areaMap.get(Number(board.life_area_id))?.color || ''
    },
    items: decorated,
    areas,
    goals: [...goals, ...archivedGoals]
  }
}

export async function saveBoard(form = {}, { id = null } = {}) {
  const existing = id ? await visionRepo.getBoard(id) : null
  if (id && !existing) throw new Error('Vision board not found.')
  const title = String(form.title || '').trim()
  if (!title) throw new Error('Board title is required.')
  if (title.length > 100) throw new Error('Keep the board title under 100 characters.')
  const theme = THEMES.includes(form.theme) ? form.theme : (existing?.theme || 'mint')
  let lifeAreaId = existing?.life_area_id ?? null
  if (form.life_area_id !== undefined) {
    lifeAreaId = form.life_area_id ? Number(form.life_area_id) : null
    if (lifeAreaId) {
      const area = await lifeAreaRepo.getLifeArea(lifeAreaId)
      if (!area) throw new Error('That life area no longer exists.')
    }
  }
  const payload = {
    title,
    description: form.description !== undefined ? String(form.description || '').trim().slice(0, 1000) : (existing?.description || ''),
    life_area_id: lifeAreaId,
    theme,
    background: form.background !== undefined ? normalizeBackground(form.background) : (existing?.background || '')
  }
  let boardId
  if (existing) {
    await visionRepo.updateBoard(id, payload)
    boardId = id
  } else {
    const all = await visionRepo.listBoards()
    boardId = await visionRepo.createBoard({ ...payload, sort_order: all.length, is_featured: 0 })
  }
  if (form.is_featured !== undefined) await setFeaturedBoard(boardId, Boolean(form.is_featured))
  uiRef().notify(existing ? 'Vision board updated' : 'Vision board created')
  uiRef().bump()
  return boardId
}

export async function setFeaturedBoard(id, featured = true) {
  const board = await visionRepo.getBoard(id)
  if (!board) throw new Error('Vision board not found.')
  if (Number(board.is_archived)) throw new Error('Restore the board before making it featured.')
  if (featured) {
    await visionRepo.clearFeaturedBoards(id)
    await visionRepo.setBoardFeatured(id, true)
    uiRef().notify('Featured board updated')
  } else {
    await visionRepo.setBoardFeatured(id, false)
    uiRef().notify('Board removed from featured')
  }
  uiRef().bump()
}

export async function setBoardArchived(id, archived = true) {
  const board = await visionRepo.getBoard(id)
  if (!board) throw new Error('Vision board not found.')
  await visionRepo.updateBoard(id, {
    is_archived: archived ? 1 : 0,
    ...(archived ? { is_featured: 0 } : {})
  })
  uiRef().notify(archived ? 'Board archived' : 'Board restored', 'info')
  uiRef().bump()
}

export async function duplicateBoard(id) {
  const newId = await visionRepo.duplicateBoardRows(id)
  uiRef().notify('Board duplicated')
  uiRef().bump()
  return newId
}

export async function deleteBoard(id) {
  const board = await visionRepo.getBoard(id)
  if (!board) return
  try {
    const items = await visionRepo.listBoardItems(id)
    for (const item of items || []) {
      await revokeActivity({
        activityType: 'vision_board_item_added',
        sourceType: 'vision_item',
        sourceId: item.id
      })
    }
  } catch {
    // Best-effort activity cleanup.
  }
  await visionRepo.deleteBoard(id)
  uiRef().notify('Vision board deleted', 'info')
  uiRef().bump()
}

export async function saveBoardItem(form = {}, { id = null } = {}) {
  const existing = id ? await visionRepo.getBoardItem(id) : null
  if (id && !existing) throw new Error('Board item not found.')
  const boardId = Number(existing?.board_id ?? form.board_id)
  const board = await visionRepo.getBoard(boardId)
  if (!board) throw new Error('Vision board not found.')
  if (Number(board.is_archived)) throw new Error('Restore this board before editing its items.')
  const itemType = ITEM_TYPES.includes(form.item_type) ? form.item_type : (existing?.item_type || 'note')
  const payload = {
    board_id: boardId,
    item_type: itemType,
    title: String(form.title ?? existing?.title ?? '').trim().slice(0, 140),
    content: String(form.content ?? existing?.content ?? '').trim().slice(0, 1000),
    image_path: form.image_path !== undefined ? String(form.image_path || '') : (existing?.image_path || ''),
    goal_id: form.goal_id !== undefined ? (form.goal_id ? Number(form.goal_id) : null) : (existing?.goal_id ?? null),
    milestone_id: form.milestone_id !== undefined ? (form.milestone_id ? Number(form.milestone_id) : null) : (existing?.milestone_id ?? null),
    life_area_id: form.life_area_id !== undefined ? (form.life_area_id ? Number(form.life_area_id) : null) : (existing?.life_area_id ?? null),
    color: normalizeColor(form.color ?? existing?.color),
    size: SIZES.includes(form.size) ? form.size : (existing?.size || 'medium'),
    position_x: form.position_x !== undefined ? clampItemPosition(form.position_x, 0).x : (existing?.position_x ?? 0),
    position_y: form.position_y !== undefined ? clampItemPosition(0, form.position_y).y : (existing?.position_y ?? 0)
  }

  if (itemType === 'image') {
    if (!payload.image_path) throw new Error('Choose an image for this board item.')
  } else if (['quote', 'note', 'affirmation'].includes(itemType)) {
    if (!payload.content) throw new Error(itemType === 'quote' ? 'Write a quote first.' : 'Write the text first.')
  } else if (itemType === 'goal') {
    if (!payload.goal_id) throw new Error('Choose a goal to link.')
    const goal = await goalRepo.getGoal(payload.goal_id)
    if (!goal) throw new Error('That goal no longer exists.')
    if (!payload.title) payload.title = goal.title
    if (payload.life_area_id === null && goal.life_area_id) payload.life_area_id = goal.life_area_id
  } else if (itemType === 'milestone') {
    if (!payload.milestone_id) throw new Error('Choose a milestone to link.')
    const milestone = await goalRepo.getMilestone(payload.milestone_id)
    if (!milestone) throw new Error('That milestone no longer exists.')
    if (!payload.goal_id) payload.goal_id = milestone.goal_id
    if (!payload.title) payload.title = milestone.title
  }

  if (payload.life_area_id) {
    const area = await lifeAreaRepo.getLifeArea(payload.life_area_id)
    if (!area) throw new Error('That life area no longer exists.')
  }

  let itemId
  if (existing) {
    await visionRepo.updateBoardItem(id, payload)
    itemId = id
  } else {
    itemId = await visionRepo.createBoardItem(payload)
    await trackActivity({
      activityType: 'vision_board_item_added',
      sourceType: 'vision_item',
      sourceId: itemId,
      title: `Vision board: ${payload.title || itemType}`
    })
  }
  uiRef().notify(existing ? 'Board item updated' : 'Added to vision board')
  uiRef().bump()
  return itemId
}

export async function moveBoardItem(id, x, y) {
  const existing = await visionRepo.getBoardItem(id)
  if (!existing) throw new Error('Board item not found.')
  const position = clampItemPosition(x, y)
  await visionRepo.updateBoardItem(id, { position_x: position.x, position_y: position.y })
}

export async function resizeBoardItem(id, size) {
  if (!SIZES.includes(size)) throw new Error('Choose a valid card size.')
  const existing = await visionRepo.getBoardItem(id)
  if (!existing) throw new Error('Board item not found.')
  await visionRepo.updateBoardItem(id, { size })
  uiRef().bump()
}

export async function deleteBoardItem(id) {
  const existing = await visionRepo.getBoardItem(id)
  if (!existing) return
  await visionRepo.deleteBoardItem(id)
  await revokeActivity({
    activityType: 'vision_board_item_added',
    sourceType: 'vision_item',
    sourceId: id
  })
  uiRef().notify('Item removed', 'info')
  uiRef().bump()
}

export function themeForBoard(board) {
  return VISION_THEME_MAP[board?.theme] || VISION_THEME_MAP.mint
}

// Used by the vision board form to offer a yearly anchor in descriptions.
export const VISION_DATE_FALLBACK = todayISO()
