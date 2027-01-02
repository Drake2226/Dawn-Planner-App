import { useSettingsStore } from 'src/stores/settings'
import { piniaInstance } from 'src/stores/index'
import { getSetting } from 'src/database/repositories/settingsRepository'
import { listAllTasks as listTasks } from 'src/database/repositories/taskRepository'
import { getSubtasks } from 'src/database/repositories/taskRepository'
import { listAllEvents as listEvents } from 'src/database/repositories/eventRepository'
import { listJournalEntries } from 'src/database/repositories/journalRepository'
import { listAccounts } from 'src/database/repositories/accountRepository'
import { listTransactions, listSavingsGoals } from 'src/database/repositories/financeRepository'
import { listDebts } from 'src/database/repositories/debtRepository'
import { listBills } from 'src/database/repositories/billRepository'
import { listFinancialGoals } from 'src/database/repositories/budgetRepository'
import { listBudgetsForExport } from 'src/database/repositories/exportRepository'
import { listHabits } from 'src/database/repositories/habitRepository'
import { listGoals } from 'src/database/repositories/goalRepository'
import { getMilestones } from 'src/database/repositories/goalRepository'
import { listBooks, getAllReadingLogs } from 'src/database/repositories/readingRepository'
import { listQuickCaptures as listCaptures } from 'src/database/repositories/quickCaptureRepository'
import { listXpTransactions, listAchievements } from 'src/database/repositories/gamificationRepository'
import { listDashboardLayouts } from 'src/database/repositories/dashboardRepository'
import { getWellnessLogsInRange, getWaterLogsInRange, getStepLogsInRange, getSleepLogsInRange } from 'src/database/repositories/wellnessRepository'
import { getProgress as getGamificationProgress } from 'src/database/repositories/gamificationRepository'
import { saveExportFile, readExportFile, deleteExportFile } from './ExportStorage'
import { addExportRecord, listExportHistory, getExportRecord, deleteExportRecord } from 'src/database/repositories/exportHistoryRepository'
import { buildCsv, buildIcs, buildJson } from 'src/utils/exportFormats'
import { buildPdf } from 'src/utils/exportPdf'
import { buildXlsx } from 'src/utils/exportXlsx'
import { saveBase64File } from 'src/utils/files'
import { todayISO } from 'src/utils/dates'

const MODULE_LABELS = {
  tasks: 'Tasks',
  events: 'Calendar events',
  finance: 'Finance',
  budgets: 'Budgets',
  habits: 'Habits',
  goals: 'Goals',
  journal: 'Journal',
  wellness: 'Wellness',
  gamification: 'Gamification',
  reading: 'Reading',
  captures: 'Quick captures',
  dashboard: 'Dashboard',
  preferences: 'Preferences'
}

const CSV_SUPPORTED = ['tasks', 'events', 'finance', 'budgets', 'habits', 'goals']
const ICS_SUPPORTED = ['events']

export function exportModuleLabels() {
  return { ...MODULE_LABELS }
}

export function normalizeExportOptions(input = {}) {
  const options = {
    format: input.format || 'json',
    modules: Array.isArray(input.modules) ? [...new Set(input.modules)] : [],
    from: input.from || '',
    to: input.to || '',
    taskStatus: input.taskStatus || 'all',
    transactionType: input.transactionType || 'all',
    accountId: input.accountId || 'all',
    category: input.category || '',
    journalIds: Array.isArray(input.journalIds) ? input.journalIds : [],
    includeArchived: Boolean(input.includeArchived),
    includeAttachments: Boolean(input.includeAttachments),
    journalConfirmed: Boolean(input.journalConfirmed),
    fileName: input.fileName || ''
  }

  if (!['csv', 'json', 'pdf', 'ics', 'xlsx'].includes(options.format)) options.format = 'json'
  if (!options.modules.length) options.modules = ['tasks']

  if (options.from && !/^\d{4}-\d{2}-\d{2}$/.test(options.from)) options.from = ''
  if (options.to && !/^\d{4}-\d{2}-\d{2}$/.test(options.to)) options.to = ''
  if (options.from && options.to && options.from > options.to) {
    const tmp = options.from
    options.from = options.to
    options.to = tmp
  }

  if (options.format === 'csv') {
    options.modules = options.modules.filter(id => CSV_SUPPORTED.includes(id))
    if (!options.modules.length) options.modules = ['tasks']
  }
  if (options.format === 'ics') {
    options.modules = options.modules.filter(id => ICS_SUPPORTED.includes(id))
    if (!options.modules.length) options.modules = ['events']
  }

  return options
}

function inRange(value, from, to) {
  const date = String(value || '').slice(0, 10)
  if (!date) return true
  if (from && date < from) return false
  if (to && date > to) return false
  return true
}

async function collectExportData(options, { forPreview = false } = {}) {
  const settingsStore = useSettingsStore(piniaInstance)
  const data = {
    meta: {
      app: 'Dawn Planner',
      formatVersion: 1,
      generatedAt: new Date().toISOString(),
      dateFrom: options.from || null,
      dateTo: options.to || null,
      modules: options.modules
    },
    modules: {}
  }

  const selected = options.modules

  if (selected.includes('tasks')) {
    const tasks = await listTasks({ limit: 100000 })
    const filteredTasks = tasks.filter(task => {
      if (options.taskStatus === 'completed' && task.status !== 'completed') return false
      if (options.taskStatus === 'incomplete' && task.status === 'completed') return false
      return inRange(task.due_date || task.created_at, options.from, options.to)
    })
    const tasksWithSubtasks = await Promise.all(filteredTasks.map(async task => {
      const subtasks = await getSubtasks(task.id)
      return { ...task, subtasks }
    }))
    data.modules.tasks = tasksWithSubtasks
  }

  if (selected.includes('events')) {
    const events = await listEvents({ limit: 100000 })
    data.modules.events = events.filter(event => inRange(event.start_at, options.from, options.to))
  }

  if (selected.includes('journal')) {
    const allEntries = await listJournalEntries({ limit: 100000 })
    let entries = allEntries.filter(entry => inRange(entry.entry_date, options.from, options.to))
    if (options.journalIds.length) {
      const selectedIds = new Set(options.journalIds.map(Number))
      entries = entries.filter(entry => selectedIds.has(Number(entry.id)))
    }
    const journalEntries = await Promise.all(entries.map(async entry => {
      const attachments = await (await import('src/database/repositories/journalRepository')).listAttachmentsForEntry(entry.id)
      const mappedAttachments = await Promise.all(attachments.map(async attachment => {
        const row = { ...attachment }
        if (options.includeAttachments && attachment.attachment_type === 'photo') {
          try {
            const { journalFileDataUrl } = await import('src/services/JournalStorage')
            row.data_url = await journalFileDataUrl(attachment.file_path)
          } catch {
            row.data_url = null
          }
        }
        return row
      }))
      return { ...entry, attachments: mappedAttachments }
    }))
    data.modules.journal = journalEntries
  }

  if (selected.includes('finance') || selected.includes('budgets')) {
    const [accounts, transactions, savingsGoals, debts, bills, financialGoals] = await Promise.all([
      listAccounts({ includeArchived: options.includeArchived }),
      listTransactions({
        limit: 100000,
        start: options.from || '',
        end: options.to || '',
        type: options.transactionType === 'all' ? '' : options.transactionType,
        category: options.category || ''
      }),
      listSavingsGoals(),
      listDebts({ includeArchived: options.includeArchived }),
      listBills({ includeArchived: options.includeArchived }),
      listFinancialGoals()
    ])

    const filteredAccounts = options.includeArchived
      ? accounts
      : accounts.filter(account => !Number(account.archived))
    const filteredTransactions = transactions.filter(tx => {
      if (options.accountId !== 'all' && Number(tx.account_id) !== Number(options.accountId)) return false
      if (options.category && tx.category !== options.category) return false
      return inRange(tx.transaction_date, options.from, options.to)
    })

    if (selected.includes('finance')) {
      data.modules.finance = {
        accounts: filteredAccounts,
        transactions: filteredTransactions,
        savingsGoals,
        debts: options.includeArchived ? debts : debts.filter(debt => !Number(debt.archived)),
        bills: options.includeArchived ? bills : bills.filter(bill => !Number(bill.archived)),
        financialGoals
      }
    }

    if (selected.includes('budgets')) {
      const budgets = await listBudgetsForExport()
      data.modules.budgets = {
        budgets: budgets.filter(budget => inRange(`${budget.month}-01`, options.from, options.to)),
        plans: []
      }
    }
  }

  if (selected.includes('habits')) {
    const [habits, logs] = await Promise.all([
      listHabits({ includeArchived: options.includeArchived }),
      (await import('src/database/repositories/habitRepository')).getHabitLogsInRange(options.from || '', options.to || '')
    ])
    const filteredHabits = options.includeArchived ? habits : habits.filter(habit => !Number(habit.archived))
    const habitIds = new Set(filteredHabits.map(habit => Number(habit.id)))
    data.modules.habits = {
      habits: filteredHabits,
      logs: logs.filter(log => habitIds.has(Number(log.habit_id)))
    }
  }

  if (selected.includes('goals')) {
    const goals = await listGoals()
    const filteredGoals = (options.includeArchived ? goals : goals.filter(goal => goal.status !== 'archived'))
      .filter(goal => inRange(goal.target_date || goal.created_at, options.from, options.to))
    const goalsWithMilestones = await Promise.all(filteredGoals.map(async goal => {
      const milestones = await getMilestones(goal.id)
      return { ...goal, milestones }
    }))
    data.modules.goals = goalsWithMilestones
  }

  if (selected.includes('wellness')) {
    const [wellnessLogs, waterLogs, stepLogs, sleepLogs] = await Promise.all([
      getWellnessLogsInRange(options.from || '', options.to || ''),
      getWaterLogsInRange(options.from || '', options.to || ''),
      getStepLogsInRange(options.from || '', options.to || ''),
      getSleepLogsInRange(options.from || '', options.to || '')
    ])
    data.modules.wellness = {
      wellnessLogs,
      waterLogs,
      stepLogs,
      sleepLogs,
      workouts: []
    }
  }

  if (selected.includes('gamification')) {
    const [progress, achievements, xpTransactions] = await Promise.all([
      getGamificationProgress(),
      listAchievements(),
      listXpTransactions('user', 1000)
    ])
    data.modules.gamification = {
      progress,
      achievements,
      xpTransactions: xpTransactions.filter(tx => inRange(tx.created_at, options.from, options.to))
    }
  }

  if (selected.includes('reading')) {
    const [books, logs] = await Promise.all([listBooks(), getAllReadingLogs()])
    data.modules.reading = {
      books: options.includeArchived ? books : books.filter(book => !Number(book.archived)),
      logs: logs.filter(log => inRange(log.log_date, options.from, options.to))
    }
  }

  if (selected.includes('captures')) {
    const captures = await listCaptures({ status: options.includeArchived ? 'all' : 'active' })
    data.modules.captures = captures.filter(capture => inRange(capture.captured_at || capture.created_at, options.from, options.to))
  }

  if (selected.includes('dashboard')) {
    const layouts = await listDashboardLayouts()
    const active = await getSetting('dashboard.active.v1')
    data.modules.dashboard = { layouts, active: active || '' }
  }

  if (selected.includes('preferences')) {
    const rows = await (await import('src/database/connection')).query('SELECT key, value, updated_at FROM settings ORDER BY key ASC')
    const settings = (rows || []).filter(row => !String(row.key || '').startsWith('backup.vault.'))
    data.modules.preferences = {
      settings,
      appSettings: {
        currency: settingsStore.currency,
        theme: settingsStore.theme,
        language: settingsStore.language,
        notifications: settingsStore.notifications
      }
    }
  }

  return data
}

export function summarizeExportData(data, options) {
  const modules = []
  for (const id of options.modules) {
    let count = 0
    switch (id) {
      case 'tasks':
        count = data.modules?.tasks?.length || 0
        break
      case 'events':
        count = data.modules?.events?.length || 0
        break
      case 'finance':
        count = (data.modules?.finance?.transactions?.length || 0) +
          (data.modules?.finance?.accounts?.length || 0) +
          (data.modules?.finance?.savingsGoals?.length || 0) +
          (data.modules?.finance?.debts?.length || 0) +
          (data.modules?.finance?.bills?.length || 0) +
          (data.modules?.finance?.financialGoals?.length || 0)
        break
      case 'budgets':
        count = (data.modules?.budgets?.budgets?.length || 0) + (data.modules?.budgets?.plans?.length || 0)
        break
      case 'habits':
        count = (data.modules?.habits?.habits?.length || 0) + (data.modules?.habits?.logs?.length || 0)
        break
      case 'goals':
        count = data.modules?.goals?.length || 0
        break
      case 'journal':
        count = data.modules?.journal?.length || 0
        break
      case 'wellness':
        count = (data.modules?.wellness?.wellnessLogs?.length || 0) +
          (data.modules?.wellness?.waterLogs?.length || 0) +
          (data.modules?.wellness?.stepLogs?.length || 0) +
          (data.modules?.wellness?.sleepLogs?.length || 0) +
          (data.modules?.wellness?.workouts?.length || 0)
        break
      case 'gamification':
        count = (data.modules?.gamification?.xpTransactions?.length || 0) +
          (data.modules?.gamification?.achievements?.length || 0) +
          (data.modules?.gamification?.progress ? 1 : 0)
        break
      case 'reading':
        count = (data.modules?.reading?.books?.length || 0) + (data.modules?.reading?.logs?.length || 0)
        break
      case 'captures':
        count = data.modules?.captures?.length || 0
        break
      case 'dashboard':
        count = data.modules?.dashboard?.layouts?.length || 0
        break
      case 'preferences':
        count = data.modules?.preferences?.settings?.length || 0
        break
    }
    modules.push({ id, label: MODULE_LABELS[id] || id, count })
  }

  const warnings = []
  if (options.format === 'csv' && options.modules.some(id => !CSV_SUPPORTED.includes(id))) {
    warnings.push('CSV export supports Tasks, Events, Financial transactions, Budgets, Habits and Goals.')
  }
  if (options.format === 'ics' && !options.modules.includes('events')) {
    warnings.push('Select Calendar events for ICS export.')
  }
  if (options.journalIds.length && options.modules.includes('journal')) {
    warnings.push(`Exporting ${options.journalIds.length} selected journal entr${options.journalIds.length === 1 ? 'y' : 'ies'} only.`)
  }
  if (options.includeAttachments && options.modules.includes('journal')) {
    warnings.push('Attachments are embedded in JSON/PDF exports. File size may be large.')
  }

  return {
    modules,
    totalRecords: modules.reduce((sum, item) => sum + item.count, 0),
    warnings
  }
}

export async function previewExport(options) {
  const normalized = normalizeExportOptions(options)
  const data = await collectExportData(normalized, { forPreview: true })
  const summary = summarizeExportData(data, normalized)
  return { ...summary, options: normalized }
}

export async function generateExport(options) {
  const normalized = normalizeExportOptions(options)
  if (!normalized.modules.length) throw new Error('Select at least one module to export.')
  if (normalized.format === 'ics' && !normalized.modules.includes('events')) {
    throw new Error('Select Calendar events for ICS export.')
  }
  if (normalized.modules.includes('journal') && !normalized.journalConfirmed) {
    throw new Error('Confirm that you want to export private journal content.')
  }

  const data = await collectExportData(normalized)
  let bytes
  let mimeType
  let extension
  if (normalized.format === 'csv') {
    const text = buildCsv(data, normalized)
    bytes = new TextEncoder().encode(text)
    mimeType = 'text/csv;charset=utf-8'
    extension = 'csv'
  } else if (normalized.format === 'json') {
    const text = buildJson(data)
    bytes = new TextEncoder().encode(text)
    mimeType = 'application/json;charset=utf-8'
    extension = 'json'
  } else if (normalized.format === 'ics') {
    const text = buildIcs(data)
    bytes = new TextEncoder().encode(text)
    mimeType = 'text/calendar;charset=utf-8'
    extension = 'ics'
  } else if (normalized.format === 'pdf') {
    bytes = buildPdf(data, normalized)
    mimeType = 'application/pdf'
    extension = 'pdf'
  } else {
    bytes = buildXlsx(data, normalized)
    mimeType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    extension = 'xlsx'
  }

  const fileName = buildExportFileName(normalized, extension)
  const base64 = bytesToBase64(bytes)
  const fileRef = await saveExportFile({
    base64,
    mimeType,
    fileName,
    extension
  })

  const record = await addExportRecord({
    name: fileName,
    format: normalized.format,
    modules: normalized.modules,
    date_from: normalized.from || null,
    date_to: normalized.to || null,
    file_path: fileRef,
    file_size: bytes.byteLength,
    mime_type: mimeType,
    status: 'ready'
  })

  return { record, summary: summarizeExportData(data, normalized), fileName }
}

export function buildExportFileName(options, extension) {
  let base = String(options.fileName || '').trim()
  if (!base) base = `dawn-planner-${options.format}-${todayISO()}`
  base = base.replace(/[<>:"/\\|?*\u0000-\u001F]/g, '-').replace(/\s+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '')
  if (!base) base = `dawn-planner-${options.format}-${todayISO()}`
  if (/\.[a-z0-9]{2,5}$/i.test(base)) base = base.replace(/\.[a-z0-9]{2,5}$/i, '')
  return `${base}.${extension}`
}

function bytesToBase64(bytes) {
  let binary = ''
  const chunkSize = 0x8000
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize)
    binary += String.fromCharCode(...chunk)
  }
  return btoa(binary)
}

export async function downloadExport(recordId) {
  const record = await getExportRecord(recordId)
  if (!record) throw new Error('Export record was not found.')
  if (record.status !== 'ready') throw new Error('This export is not ready to download.')
  const file = await readExportFile(record.file_path)
  if (!file?.base64) throw new Error('The export file is no longer available on this device.')
  await saveBase64File(record.name, file.base64, record.mime_type || 'application/octet-stream')
  return record
}

export async function deleteExport(recordId) {
  const record = await getExportRecord(recordId)
  if (record?.file_path) await deleteExportFile(record.file_path)
  await deleteExportRecord(recordId)
  return true
}

export async function listExports() {
  return listExportHistory()
}
