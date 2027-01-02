import * as XLSX from 'xlsx'

function amount(value) {
  return Number(value || 0) / 100
}

function addSheet(wb, name, rows, headers = null) {
  const safeName = String(name).slice(0, 31)
  if (!rows || !rows.length) return
  let ws
  if (headers) {
    ws = XLSX.utils.aoa_to_sheet([headers, ...rows])
  } else {
    ws = XLSX.utils.json_to_sheet(rows)
  }
  XLSX.utils.book_append_sheet(wb, ws, safeName)
}

function addJsonSheet(wb, name, rows) {
  if (!rows || !rows.length) return
  const ws = XLSX.utils.json_to_sheet(rows)
  XLSX.utils.book_append_sheet(wb, ws, String(name).slice(0, 31))
}

function monthKey(value) {
  if (!value) return ''
  return String(value).slice(0, 7)
}

function currencyTotals(transactions) {
  const totals = new Map()
  for (const tx of transactions || []) {
    const key = tx.currency || 'USD'
    const current = totals.get(key) || { currency: key, income: 0, expense: 0 }
    const amount = Number(tx.amount_minor || 0) / 100
    if (tx.type === 'income') current.income += amount
    else current.expense += amount
    totals.set(key, current)
  }
  return [...totals.values()]
}

export function buildXlsx(data, options = {}) {
  const wb = XLSX.utils.book_new()
  const selected = Array.isArray(options.modules) ? options.modules : []

  if (selected.length) {
    const counts = [{ name: 'Dawn Planner Export', generatedAt: data.meta?.generatedAt || '' }]
    for (const id of selected) counts.push({ module: id })
    addJsonSheet(wb, 'Summary', [{ generatedAt: data.meta?.generatedAt || '', modules: selected.join(', ') }])
  }

  const accounts = new Map((data.modules?.finance?.accounts || []).map(a => [a.id, a]))

  if (selected.includes('tasks')) {
    const rows = (data.modules?.tasks || []).map(t => ([
      t.id, t.title || '', t.description || '', t.status || '', t.priority || '',
      t.category || '', t.due_date || '', t.completed_at || '', t.created_at || ''
    ]))
    addSheet(wb, 'Tasks', rows, ['ID', 'Title', 'Description', 'Status', 'Priority', 'Category', 'Due date', 'Completed at', 'Created at'])
    const subRows = []
    for (const t of data.modules?.tasks || []) {
      for (const s of t.subtasks || []) subRows.push([t.id, s.id, s.title || '', s.completed ? 'completed' : 'pending', s.due_date || '', s.created_at || ''])
    }
    addSheet(wb, 'Subtasks', subRows, ['Task ID', 'Subtask ID', 'Title', 'Status', 'Due date', 'Created at'])
  }

  if (selected.includes('events')) {
    const rows = (data.modules?.events || []).map(e => ([
      e.id, e.title || '', e.category || '', e.start_at || '', e.end_at || '', e.all_day ? 'yes' : 'no',
      e.location || '', e.description || '', e.recurrence || ''
    ]))
    addSheet(wb, 'Events', rows, ['ID', 'Title', 'Category', 'Starts', 'Ends', 'All day', 'Location', 'Description', 'Recurrence'])
  }

  if (selected.includes('finance')) {
    const txRows = (data.modules?.finance?.transactions || []).map(tx => ([
      tx.id, tx.type || '', amount(tx.amount_minor), tx.currency || '', tx.category || '',
      accounts.get(tx.account_id)?.name || '', tx.note || '', tx.transaction_date || '', tx.created_at || '',
      tx.is_recurring ? 'yes' : 'no'
    ]))
    addSheet(wb, 'Transactions', txRows, ['ID', 'Type', 'Amount', 'Currency', 'Category', 'Account', 'Note', 'Date', 'Created at', 'Recurring'])

    const accountRows = (data.modules?.finance?.accounts || []).map(a => ([
      a.id, a.name || '', a.type || '', amount(a.balance_minor), a.currency || '', a.archived ? 'yes' : 'no', a.created_at || ''
    ]))
    addSheet(wb, 'Accounts', accountRows, ['ID', 'Name', 'Type', 'Balance', 'Currency', 'Archived', 'Created at'])

    const savingsRows = (data.modules?.finance?.savingsGoals || []).map(g => ([
      g.id, g.name || '', amount(g.target_minor), amount(g.current_minor), g.currency || '', g.target_date || '', g.created_at || ''
    ]))
    addSheet(wb, 'Savings goals', savingsRows, ['ID', 'Name', 'Target', 'Current', 'Currency', 'Target date', 'Created at'])

    const debtRows = (data.modules?.finance?.debts || []).map(d => ([
      d.id, d.name || '', d.type || '', amount(d.principal_minor), amount(d.balance_minor), amount(d.minimum_payment_minor),
      d.currency || '', d.due_date || '', d.interest_rate || '', d.created_at || ''
    ]))
    addSheet(wb, 'Debts', debtRows, ['ID', 'Name', 'Type', 'Principal', 'Balance', 'Minimum payment', 'Currency', 'Due date', 'Interest rate', 'Created at'])

    const billRows = (data.modules?.finance?.bills || []).map(b => ([
      b.id, b.name || '', amount(b.amount_minor), b.currency || '', b.category || '', b.due_date || '',
      b.frequency || '', b.status || '', b.created_at || ''
    ]))
    addSheet(wb, 'Bills', billRows, ['ID', 'Name', 'Amount', 'Currency', 'Category', 'Due date', 'Frequency', 'Status', 'Created at'])

    const financeGoalRows = (data.modules?.finance?.financialGoals || []).map(g => ([
      g.id, g.name || '', amount(g.target_minor), amount(g.current_minor), g.currency || '', g.target_date || '', g.created_at || ''
    ]))
    addSheet(wb, 'Financial goals', financeGoalRows, ['ID', 'Name', 'Target', 'Current', 'Currency', 'Target date', 'Created at'])

    const totals = currencyTotals(data.modules?.finance?.transactions || [])
    const totalRows = totals.map(t => [t.currency, t.income, t.expense, t.income - t.expense])
    addSheet(wb, 'Finance totals', totalRows, ['Currency', 'Income', 'Expense', 'Net'])

    const byMonth = new Map()
    for (const tx of data.modules?.finance?.transactions || []) {
      const key = monthKey(tx.transaction_date) || 'Unknown'
      const current = byMonth.get(key) || { month: key, income: 0, expense: 0 }
      const amount = Number(tx.amount_minor || 0) / 100
      if (tx.type === 'income') current.income += amount
      else current.expense += amount
      byMonth.set(key, current)
    }
    const monthRows = [...byMonth.values()].map(m => [m.month, m.income, m.expense, m.income - m.expense])
    addSheet(wb, 'Monthly summary', monthRows, ['Month', 'Income', 'Expense', 'Net'])

    const byCategory = new Map()
    for (const tx of data.modules?.finance?.transactions || []) {
      const key = tx.category || 'Uncategorized'
      const current = byCategory.get(key) || { category: key, income: 0, expense: 0 }
      const amount = Number(tx.amount_minor || 0) / 100
      if (tx.type === 'income') current.income += amount
      else current.expense += amount
      byCategory.set(key, current)
    }
    const categoryRows = [...byCategory.values()].map(c => [c.category, c.income, c.expense, c.income - c.expense])
    addSheet(wb, 'Category breakdown', categoryRows, ['Category', 'Income', 'Expense', 'Net'])

    const budgetProgress = (data.modules?.budgets?.budgets || []).map(b => {
      const spent = (data.modules?.finance?.transactions || [])
        .filter(tx => tx.type === 'expense' && tx.category === b.category && monthKey(tx.transaction_date) === String(b.month || '').slice(0, 7))
        .reduce((sum, tx) => sum + Number(tx.amount_minor || 0) / 100, 0)
      const budgetAmount = Number(b.amount_minor || 0) / 100
      return [b.category || '', b.month || '', budgetAmount, spent, budgetAmount - spent, budgetAmount > 0 ? Math.round((spent / budgetAmount) * 100) : 0]
    })
    addSheet(wb, 'Budget performance', budgetProgress, ['Category', 'Month', 'Budget', 'Spent', 'Remaining', 'Used %'])
  }

  if (selected.includes('budgets')) {
    const rows = (data.modules?.budgets?.budgets || []).map(b => ([
      b.id, b.category || '', b.month || '', amount(b.amount_minor), b.currency || '', b.rollover ? 'yes' : 'no', b.created_at || ''
    ]))
    addSheet(wb, 'Budgets', rows, ['ID', 'Category', 'Month', 'Amount', 'Currency', 'Rollover', 'Created at'])
  }

  if (selected.includes('habits')) {
    const habitRows = (data.modules?.habits?.habits || []).map(h => ([
      h.id, h.name || '', h.category || '', h.frequency || '', h.target_count || 0, h.archived ? 'yes' : 'no', h.created_at || ''
    ]))
    addSheet(wb, 'Habits', habitRows, ['ID', 'Name', 'Category', 'Frequency', 'Target', 'Archived', 'Created at'])
    const logRows = (data.modules?.habits?.logs || []).map(l => ([
      l.id, l.habit_id, l.log_date || '', l.status || '', l.note || '', l.created_at || ''
    ]))
    addSheet(wb, 'Habit logs', logRows, ['ID', 'Habit ID', 'Date', 'Status', 'Note', 'Created at'])
  }

  if (selected.includes('goals')) {
    const goalRows = (data.modules?.goals || []).map(g => ([
      g.id, g.title || '', g.description || '', g.status || '', g.progress || 0, g.target_date || '',
      g.priority || '', g.category || '', g.created_at || ''
    ]))
    addSheet(wb, 'Goals', goalRows, ['ID', 'Title', 'Description', 'Status', 'Progress', 'Target date', 'Priority', 'Category', 'Created at'])
    const milestoneRows = []
    for (const g of data.modules?.goals || []) {
      for (const m of g.milestones || []) milestoneRows.push([g.id, m.id, m.title || '', m.completed ? 'completed' : 'pending', m.completed_at || '', m.created_at || ''])
    }
    addSheet(wb, 'Milestones', milestoneRows, ['Goal ID', 'Milestone ID', 'Title', 'Status', 'Completed at', 'Created at'])
  }

  if (selected.includes('journal')) {
    const rows = (data.modules?.journal || []).map(e => ([
      e.id, e.title || '', stripHtml(e.content || ''), e.entry_date || '', e.mood || '', e.tags || '', e.category || '', e.is_favorite ? 'yes' : 'no'
    ]))
    addSheet(wb, 'Journal', rows, ['ID', 'Title', 'Content', 'Date', 'Mood', 'Tags', 'Category', 'Favorite'])
  }

  if (selected.includes('wellness')) {
    const wellnessRows = (data.modules?.wellness?.wellnessLogs || []).map(w => ([
      w.log_date || '', w.water_cups || 0, w.steps || 0, w.sleep_hours || 0, w.mood || '', w.notes || ''
    ]))
    addSheet(wb, 'Wellness logs', wellnessRows, ['Date', 'Water cups', 'Steps', 'Sleep hours', 'Mood', 'Notes'])
    const waterRows = (data.modules?.wellness?.waterLogs || []).map(w => ([w.log_date || '', w.cups || 0, w.created_at || '']))
    addSheet(wb, 'Water logs', waterRows, ['Date', 'Cups', 'Created at'])
    const stepRows = (data.modules?.wellness?.stepLogs || []).map(s => ([s.log_date || '', s.steps || 0, s.created_at || '']))
    addSheet(wb, 'Step logs', stepRows, ['Date', 'Steps', 'Created at'])
    const sleepRows = (data.modules?.wellness?.sleepLogs || []).map(s => ([s.log_date || '', s.hours || 0, s.quality || '', s.notes || '']))
    addSheet(wb, 'Sleep logs', sleepRows, ['Date', 'Hours', 'Quality', 'Notes'])
    const workoutRows = (data.modules?.wellness?.workouts || []).map(w => ([
      w.id, w.workout_date || '', w.type || '', w.duration_minutes || 0, w.notes || '', w.created_at || ''
    ]))
    addSheet(wb, 'Workouts', workoutRows, ['ID', 'Date', 'Type', 'Duration minutes', 'Notes', 'Created at'])
  }

  if (selected.includes('reading')) {
    const bookRows = (data.modules?.reading?.books || []).map(b => ([
      b.id, b.title || '', b.author || '', b.status || '', b.pages_read || 0, b.total_pages || 0, b.created_at || ''
    ]))
    addSheet(wb, 'Books', bookRows, ['ID', 'Title', 'Author', 'Status', 'Pages read', 'Total pages', 'Created at'])
    const logRows = (data.modules?.reading?.logs || []).map(l => ([
      l.id, l.book_id, l.log_date || '', l.pages || 0, l.minutes || 0, l.created_at || ''
    ]))
    addSheet(wb, 'Reading logs', logRows, ['ID', 'Book ID', 'Date', 'Pages', 'Minutes', 'Created at'])
  }

  if (selected.includes('captures')) {
    const rows = (data.modules?.captures || []).map(c => ([
      c.id, c.capture_type || '', c.title || '', c.content || '', c.status || '', c.category || '',
      c.tags || '', c.linked_module || '', c.linked_record_id || '', c.captured_at || '', c.created_at || ''
    ]))
    addSheet(wb, 'Captures', rows, ['ID', 'Type', 'Title', 'Content', 'Status', 'Category', 'Tags', 'Linked module', 'Linked record ID', 'Captured at', 'Created at'])
  }

  if (selected.includes('gamification')) {
    const progress = data.modules?.gamification?.progress || {}
    addJsonSheet(wb, 'Gamification', [progress])
    const xpRows = (data.modules?.gamification?.xpTransactions || []).map(x => ([
      x.id, x.amount || 0, x.reason || '', x.created_at || ''
    ]))
    addSheet(wb, 'XP ledger', xpRows, ['ID', 'Amount', 'Reason', 'Created at'])
    const achievementRows = (data.modules?.gamification?.achievements || []).map(a => ([
      a.id, a.title || '', a.description || '', a.unlocked ? 'yes' : 'no', a.unlocked_at || ''
    ]))
    addSheet(wb, 'Achievements', achievementRows, ['ID', 'Title', 'Description', 'Unlocked', 'Unlocked at'])
  }

  if (selected.includes('dashboard')) {
    const rows = (data.modules?.dashboard?.layouts || []).map(l => ([
      l.id, l.name || '', l.is_preset ? 'preset' : 'custom', l.updated_at || '', JSON.stringify(l.layout || {})
    ]))
    addSheet(wb, 'Dashboard layouts', rows, ['ID', 'Name', 'Type', 'Updated at', 'Layout JSON'])
  }

  if (selected.includes('preferences')) {
    const rows = (data.modules?.preferences?.settings || []).map(s => ([
      s.key, s.value, s.updated_at || ''
    ]))
    addSheet(wb, 'Preferences', rows, ['Key', 'Value', 'Updated at'])
    if (data.modules?.preferences?.appSettings) {
      addJsonSheet(wb, 'App settings', [data.modules.preferences.appSettings])
    }
  }

  const buffer = XLSX.write(wb, { bookType: 'xlsx', type: 'array' })
  return new Uint8Array(buffer)
}

function stripHtml(value) {
  return String(value || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
}
