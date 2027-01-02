// Pure text builders for export files. Kept free of browser/DB code so they are
// easy to test. All builders accept the collected export data object.

const CSV_SUPPORTED_MODULES = ['tasks', 'events', 'finance', 'budgets', 'habits', 'goals']

export function csvSupportedModules() {
  return [...CSV_SUPPORTED_MODULES]
}

export function isCsvSupportedModule(id) {
  return CSV_SUPPORTED_MODULES.includes(id)
}

function csvEscape(value) {
  if (value === null || value === undefined) return ''
  let text = value
  if (typeof value === 'object') {
    try { text = JSON.stringify(value) } catch { text = String(value) }
  } else {
    text = String(value)
  }
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`
  return text
}

function csvRow(values) {
  return values.map(csvEscape).join(',')
}

function csvSection(title, headers, rows) {
  const lines = [`# ${title}`, csvRow(headers)]
  for (const row of rows) lines.push(csvRow(row))
  return lines.join('\n')
}

function taskRows(data) {
  const rows = []
  for (const task of data.modules?.tasks || []) {
    const subtasks = Array.isArray(task.subtasks) ? task.subtasks : []
    rows.push([
      task.id,
      task.title || '',
      task.description || '',
      task.status || '',
      task.priority || '',
      task.category || '',
      task.due_date || '',
      task.completed_at || '',
      task.created_at || '',
      subtasks.length,
      subtasks.filter(s => Number(s.completed) === 1).length
    ])
    for (const subtask of subtasks) {
      rows.push([
        `${task.id}/${subtask.id}`,
        `Subtask: ${subtask.title || ''}`,
        '',
        subtask.completed ? 'completed' : 'pending',
        '',
        task.category || '',
        '',
        subtask.completed_at || '',
        subtask.created_at || '',
        0,
        0
      ])
    }
  }
  return rows
}

function eventRows(data) {
  return (data.modules?.events || []).map(event => [
    event.id,
    event.title || '',
    event.category || '',
    event.start_at || '',
    event.end_at || '',
    event.all_day ? 'yes' : 'no',
    event.location || '',
    event.description || '',
    event.recurrence || ''
  ])
}

function transactionRows(data) {
  const accounts = new Map((data.modules?.finance?.accounts || []).map(a => [a.id, a]))
  return (data.modules?.finance?.transactions || []).map(tx => [
    tx.id,
    tx.type || '',
    Number(tx.amount_minor || 0) / 100,
    tx.currency || '',
    tx.category || '',
    accounts.get(tx.account_id)?.name || '',
    tx.note || '',
    tx.transaction_date || '',
    tx.created_at || '',
    tx.is_recurring ? 'yes' : 'no'
  ])
}

function budgetRows(data) {
  return (data.modules?.budgets?.budgets || []).map(b => [
    b.id,
    b.category || '',
    b.month || '',
    Number(b.amount_minor || 0) / 100,
    b.currency || '',
    b.rollover ? 'yes' : 'no',
    b.created_at || ''
  ])
}

function habitRows(data) {
  const counts = new Map()
  for (const log of data.modules?.habits?.logs || []) {
    counts.set(log.habit_id, (counts.get(log.habit_id) || 0) + 1)
  }
  return (data.modules?.habits?.habits || []).map(habit => [
    habit.id,
    habit.name || '',
    habit.category || '',
    habit.frequency || '',
    habit.target_count || 0,
    habit.archived ? 'yes' : 'no',
    counts.get(habit.id) || 0,
    habit.created_at || ''
  ])
}

function goalRows(data) {
  return (data.modules?.goals || []).map(goal => [
    goal.id,
    goal.title || '',
    goal.description || '',
    goal.status || '',
    goal.progress || 0,
    goal.target_date || '',
    goal.priority || '',
    goal.category || '',
    goal.created_at || ''
  ])
}

export function buildCsv(data, options = {}) {
  const selected = Array.isArray(options.modules) ? options.modules : []
  const sections = []
  if (selected.includes('tasks')) sections.push(csvSection('Tasks', ['ID', 'Title', 'Description', 'Status', 'Priority', 'Category', 'Due date', 'Completed at', 'Created at', 'Subtasks', 'Completed subtasks'], taskRows(data)))
  if (selected.includes('events')) sections.push(csvSection('Events', ['ID', 'Title', 'Category', 'Starts', 'Ends', 'All day', 'Location', 'Description', 'Recurrence'], eventRows(data)))
  if (selected.includes('finance')) sections.push(csvSection('Financial transactions', ['ID', 'Type', 'Amount', 'Currency', 'Category', 'Account', 'Note', 'Date', 'Created at', 'Recurring'], transactionRows(data)))
  if (selected.includes('budgets')) sections.push(csvSection('Budgets', ['ID', 'Category', 'Month', 'Amount', 'Currency', 'Rollover', 'Created at'], budgetRows(data)))
  if (selected.includes('habits')) sections.push(csvSection('Habits', ['ID', 'Name', 'Category', 'Frequency', 'Target', 'Archived', 'Log count', 'Created at'], habitRows(data)))
  if (selected.includes('goals')) sections.push(csvSection('Goals', ['ID', 'Title', 'Description', 'Status', 'Progress', 'Target date', 'Priority', 'Category', 'Created at'], goalRows(data)))
  if (!sections.length) throw new Error('CSV export supports Tasks, Events, Financial transactions, Budgets, Habits and Goals. Select one of these modules.')
  return sections.join('\n\n')
}

export function buildIcs(data) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Dawn Planner//Batch 8//EN', 'CALSCALE:GREGORIAN']
  for (const event of data.modules?.events || []) {
    const start = icsDate(event.start_at, event.all_day)
    const end = icsDate(event.end_at || event.start_at, event.all_day)
    lines.push('BEGIN:VEVENT')
    lines.push(`UID:${event.id || ''}@dawnplanner`)
    lines.push(`DTSTAMP:${icsDate(new Date().toISOString(), false)}`)
    lines.push(`DTSTART${event.all_day ? ';VALUE=DATE' : ''}:${start}`)
    lines.push(`DTEND${event.all_day ? ';VALUE=DATE' : ''}:${end}`)
    lines.push(`SUMMARY:${icsEscape(event.title || 'Untitled event')}`)
    if (event.location) lines.push(`LOCATION:${icsEscape(event.location)}`)
    if (event.description) lines.push(`DESCRIPTION:${icsEscape(event.description)}`)
    if (event.category) lines.push(`CATEGORIES:${icsEscape(event.category)}`)
    lines.push('END:VEVENT')
  }
  lines.push('END:VCALENDAR')
  return lines.join('\r\n')
}

function icsDate(value, allDay) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  if (allDay) {
    const y = date.getUTCFullYear()
    const m = String(date.getUTCMonth() + 1).padStart(2, '0')
    const d = String(date.getUTCDate()).padStart(2, '0')
    return `${y}${m}${d}`
  }
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')
}

function icsEscape(value) {
  return String(value || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/;/g, '\\;').replace(/,/g, '\\,')
}

export function buildJson(data) {
  return JSON.stringify(data, null, 2)
}
