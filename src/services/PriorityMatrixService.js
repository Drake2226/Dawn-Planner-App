import * as taskRepo from 'src/database/repositories/taskRepository'
import { piniaInstance } from 'src/stores'
import { useUiStore } from 'src/stores/ui'
import { setTaskStatus } from 'src/services/TaskService'
import { isValidISO, todayISO } from 'src/utils/dates'

function uiRef() { return useUiStore(piniaInstance) }

export const QUADRANTS = [
  { key: 'do_first', label: 'Do First', description: 'Urgent and important', urgent: true, important: true, color: '#E27D7D', tone: 'rose' },
  { key: 'schedule', label: 'Schedule', description: 'Important, not urgent', urgent: false, important: true, color: '#7BA7D9', tone: 'sky' },
  { key: 'delegate', label: 'Delegate', description: 'Urgent, not important', urgent: true, important: false, color: '#E2AE4A', tone: 'butter' },
  { key: 'eliminate', label: 'Eliminate', description: 'Neither urgent nor important', urgent: false, important: false, color: '#88818A', tone: 'clay' }
]

function effectiveFlags(task) {
  let urgent = Boolean(Number(task.is_urgent))
  let important = Boolean(Number(task.is_important))
  // Suggestion only when no explicit classification exists.
  const hasExplicit = Number(task.is_urgent) !== 0 || Number(task.is_important) !== 0
  // We track whether explicit classification exists via a separate heuristic: if both are 0, suggest.
  const bothZero = !Number(task.is_urgent) && !Number(task.is_important)
  if (bothZero) {
    // Suggest based on priority and due date (editable by user).
    if (task.priority === 'urgent') urgent = true
    if (['high', 'urgent'].includes(task.priority)) important = true
    if (task.due_date && task.due_date < todayISO()) urgent = true
  }
  return { urgent, important, suggested: bothZero }
}

export function quadrantFor(task) {
  const { urgent, important } = effectiveFlags(task)
  if (urgent && important) return 'do_first'
  if (!urgent && important) return 'schedule'
  if (urgent && !important) return 'delegate'
  return 'eliminate'
}

export async function getMatrixTasks(filters = {}) {
  let tasks = await taskRepo.listAllTasks()
  // Filter status.
  if (filters.status === 'active') tasks = tasks.filter(t => ['pending', 'in_progress'].includes(t.status))
  else if (filters.status === 'completed') tasks = tasks.filter(t => t.status === 'completed')
  else if (filters.status === 'overdue') tasks = tasks.filter(t => t.status !== 'completed' && t.due_date < todayISO())
  if (filters.category) tasks = tasks.filter(t => t.category === filters.category)
  if (filters.priority) tasks = tasks.filter(t => t.priority === filters.priority)
  if (filters.search) {
    const q = String(filters.search).toLowerCase()
    tasks = tasks.filter(t => t.title.toLowerCase().includes(q) || (t.description || '').toLowerCase().includes(q))
  }
  return tasks.map(t => ({
    ...t,
    _urgent: effectiveFlags(t).urgent,
    _important: effectiveFlags(t).important,
    _suggested: effectiveFlags(t).suggested,
    _quadrant: quadrantFor(t)
  }))
}

export async function updateClassification(taskId, { is_urgent, is_important }) {
  const task = await taskRepo.getTask(taskId)
  if (!task) throw new Error('Task not found.')
  await taskRepo.updateTask(taskId, {
    is_urgent: is_urgent ? 1 : 0,
    is_important: is_important ? 1 : 0
  })
  uiRef().bump()
  return taskRepo.getTask(taskId)
}

export async function getQuadrantStatistics() {
  const tasks = await getMatrixTasks({ status: 'active' })
  const counts = { do_first: 0, schedule: 0, delegate: 0, eliminate: 0 }
  for (const t of tasks) counts[t._quadrant] += 1
  return counts
}

export async function filterMatrixTasks(filter) {
  return getMatrixTasks(filter || {})
}
