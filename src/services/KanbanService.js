import * as kanbanRepo from 'src/database/repositories/kanbanRepository'
import * as taskRepo from 'src/database/repositories/taskRepository'
import { piniaInstance } from 'src/stores'
import { useUiStore } from 'src/stores/ui'
import { applyCompletion, setTaskStatus } from 'src/services/TaskService'

function uiRef() { return useUiStore(piniaInstance) }

const STATUS_MAP = {
  'Backlog': 'pending',
  'To Do': 'pending',
  'In Progress': 'in_progress',
  'Review': 'in_progress',
  'Completed': 'completed'
}

export async function getColumns(includeArchived = false) {
  return kanbanRepo.listColumns(includeArchived)
}

export async function createColumn({ name, color = '#C9E1FA', tone = 'sky', position = null } = {}) {
  if (!String(name || '').trim()) throw new Error('Column name is required.')
  // Map default tone to color if color not explicitly provided
  const toneColorMap = {
    'peach': '#FFC9B5',
    'lavender': '#DCD2FF',
    'mint': '#C9EBD9',
    'sky': '#C9E1FA',
    'butter': '#FFE8A8',
    'rose': '#F5C9D9',
    'clay': '#F1D9CB'
  }
  const finalColor = color === '#C9E1FA' ? (toneColorMap[tone] || color) : color
  const id = await kanbanRepo.createColumn({ name: String(name).trim(), color: finalColor, tone, position })
  uiRef().notify('Column added')
  uiRef().bump()
  return kanbanRepo.getColumn(id)
}

export async function updateColumn(id, patch) {
  await kanbanRepo.updateColumn(id, patch)
  uiRef().bump()
  return kanbanRepo.getColumn(id)
}

export async function archiveColumn(id) {
  const positions = await kanbanRepo.getPositionsByColumn(id)
  if (positions.length) {
    throw new Error('This column still has tasks. Move them first or choose a destination column.')
  }
  await kanbanRepo.archiveColumn(id)
  uiRef().notify('Column archived', 'info')
  uiRef().bump()
}

export async function reorderColumns(orderedIds) {
  await kanbanRepo.reorderColumns(orderedIds)
  uiRef().bump()
}

export async function deleteColumn(id, moveToColumnId = null) {
  const positions = await kanbanRepo.getPositionsByColumn(id)
  if (positions.length) {
    if (!moveToColumnId) throw new Error('Choose where the tasks in this column should move.')
    for (const pos of positions) {
      const nextPos = await kanbanRepo.nextPosition(moveToColumnId)
      await kanbanRepo.upsertPosition(pos.task_id, moveToColumnId, nextPos)
    }
  }
  await kanbanRepo.deleteColumn(id)
  uiRef().notify('Column removed', 'info')
  uiRef().bump()
}

export async function getBoard() {
  const columns = await kanbanRepo.listColumns(false)
  const allPositions = await kanbanRepo.getAllPositions()
  const tasks = await taskRepo.listAllTasks()
  const taskMap = {}
  for (const t of tasks) taskMap[t.id] = t
  const grouped = {}
  for (const col of columns) grouped[col.id] = []
  for (const pos of allPositions) {
    if (!grouped[pos.column_id]) continue
    const task = taskMap[pos.task_id]
    if (!task) continue
    grouped[pos.column_id].push({ ...task, _position: pos.position, _column_id: pos.column_id })
  }
  for (const col of columns) grouped[col.id].sort((a, b) => a._position - b._position)
  return columns.map(col => ({ ...col, tasks: grouped[col.id] || [] }))
}

function statusForColumn(columnName) {
  const normalized = String(columnName || '').toLowerCase().trim()
  if (normalized.includes('complete')) return 'completed'
  if (normalized.includes('progress') || normalized.includes('doing') || normalized.includes('review')) return 'in_progress'
  return 'pending'
}

export async function moveTask(taskId, toColumnId, toPosition = null) {
  const column = await kanbanRepo.getColumn(toColumnId)
  if (!column) throw new Error('Column not found.')
  const task = await taskRepo.getTask(taskId)
  if (!task) throw new Error('Task not found.')
  // Prevent duplicate active positions: task_id is unique in kanban_task_positions.
  const existing = await kanbanRepo.getPosition(taskId)
  if (existing && existing.column_id === toColumnId && existing.position === toPosition) return

  const targetPositions = await kanbanRepo.getPositionsByColumn(toColumnId)
  const filtered = targetPositions.filter(p => p.task_id !== taskId)
  const pos = toPosition === null ? filtered.length : Math.max(0, Math.min(toPosition, filtered.length))
  filtered.splice(pos, 0, { task_id: taskId })
  await kanbanRepo.upsertPosition(taskId, toColumnId, pos)
  // Reindex positions in target column.
  for (let i = 0; i < filtered.length; i += 1) {
    await kanbanRepo.upsertPosition(filtered[i].task_id, toColumnId, i)
  }
  // Map to task status.
  const nextStatus = statusForColumn(column.name)
  if (nextStatus === 'completed' && task.status !== 'completed') {
    await applyCompletion(taskId, true)
  } else if (nextStatus !== 'completed' && task.status !== nextStatus) {
    await setTaskStatus(taskId, nextStatus)
  }
  uiRef().bump()
}

export async function removeTaskFromBoard(taskId) {
  await kanbanRepo.removePosition(taskId)
  uiRef().bump()
}

export async function syncTaskPosition(taskId) {
  // Place a task into the first column based on its current status.
  const existing = await kanbanRepo.getPosition(taskId)
  if (existing) return existing
  const columns = await kanbanRepo.listColumns(false)
  if (!columns.length) return null
  const task = await taskRepo.getTask(taskId)
  if (!task) return null
  let targetCol = columns[0]
  if (task.status === 'completed') {
    targetCol = columns.find(c => statusForColumn(c.name) === 'completed') || columns[columns.length - 1]
  } else if (task.status === 'in_progress') {
    targetCol = columns.find(c => statusForColumn(c.name) === 'in_progress') || columns[0]
  } else {
    targetCol = columns.find(c => statusForColumn(c.name) === 'pending' && c.name.toLowerCase() !== 'backlog') || columns[0]
  }
  const pos = await kanbanRepo.nextPosition(targetCol.id)
  await kanbanRepo.upsertPosition(taskId, targetCol.id, pos)
  return targetCol.id
}

export function mapStatusToColumnName(status) {
  if (status === 'completed') return 'Completed'
  if (status === 'in_progress') return 'In Progress'
  return 'To Do'
}
