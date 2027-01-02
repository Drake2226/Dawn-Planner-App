import { jsPDF } from 'jspdf'

function stripHtml(value) {
  return String(value || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
}

function money(amountMinor, currency = 'USD') {
  const amount = Number(amountMinor || 0) / 100
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: currency || 'USD' }).format(amount)
  } catch {
    return `${currency || ''} ${amount.toFixed(2)}`
  }
}

function formatDateTime(value) {
  if (!value) return ''
  try {
    return new Date(value).toLocaleString()
  } catch {
    return String(value)
  }
}

function formatDate(value) {
  if (!value) return ''
  return String(value).slice(0, 10)
}

export function buildPdf(data, options = {}) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' })
  const pageWidth = doc.internal.pageSize.getWidth()
  const pageHeight = doc.internal.pageSize.getHeight()
  const margin = 44
  const usable = pageWidth - margin * 2
  let y = margin

  const ensure = height => {
    if (y + height > pageHeight - margin) {
      doc.addPage()
      y = margin
    }
  }

  const writeText = (text, size = 10, color = [35, 45, 60], weight = 'normal', spacing = 2) => {
    doc.setFont('helvetica', weight)
    doc.setFontSize(size)
    doc.setTextColor(...color)
    const lines = doc.splitTextToSize(String(text || ''), usable)
    const lineHeight = size + 3
    ensure(lines.length * lineHeight + spacing)
    doc.text(lines, margin, y)
    y += lines.length * lineHeight + spacing
  }

  const heading = text => {
    ensure(22)
    writeText(text, 14, [74, 94, 120], 'bold', 4)
  }

  const subheading = text => {
    ensure(16)
    writeText(text, 11, [95, 105, 120], 'bold', 2)
  }

  const bullet = text => writeText(`• ${text}`, 10, [35, 45, 60], 'normal', 1)

  const keyValue = (key, value) => writeText(`${key}: ${value}`, 10, [35, 45, 60], 'normal', 1)

  const hr = () => {
    ensure(10)
    doc.setDrawColor(210, 215, 225)
    doc.line(margin, y, pageWidth - margin, y)
    y += 8
  }

  const selected = Array.isArray(options.modules) ? options.modules : []

  writeText('Dawn Planner Export', 20, [74, 94, 120], 'bold', 2)
  writeText('Readable personal data report', 11, [110, 120, 135], 'normal', 8)
  keyValue('Generated', formatDateTime(data.meta?.generatedAt))
  keyValue('Modules', selected.join(', ') || 'None')
  if (options.from || options.to) keyValue('Date range', `${options.from || 'Start'} to ${options.to || 'Today'}`)
  hr()

  if (selected.includes('tasks')) {
    heading('Productivity')
    const tasks = data.modules?.tasks || []
    const completed = tasks.filter(t => t.status === 'completed').length
    keyValue('Tasks', `${tasks.length} total, ${completed} completed, ${tasks.length - completed} open`)
    for (const task of tasks) {
      bullet(`${task.title || 'Untitled task'} — ${task.status || 'pending'}${task.due_date ? `, due ${formatDate(task.due_date)}` : ''}${task.priority ? `, ${task.priority} priority` : ''}`)
    }
    if (!tasks.length) writeText('No tasks in this export.', 10, [120, 125, 135], 'italic', 4)
    hr()
  }

  if (selected.includes('events')) {
    heading('Calendar')
    const events = data.modules?.events || []
    keyValue('Events', `${events.length} total`)
    for (const event of events) {
      bullet(`${formatDateTime(event.start_at)} — ${event.title || 'Untitled event'}${event.location ? ` (${event.location})` : ''}`)
    }
    if (!events.length) writeText('No events in this export.', 10, [120, 125, 135], 'italic', 4)
    hr()
  }

  if (selected.includes('finance')) {
    heading('Finance')
    const finance = data.modules?.finance || {}
    const transactions = finance.transactions || []
    const income = transactions.filter(t => t.type === 'income').reduce((sum, t) => sum + Number(t.amount_minor || 0) / 100, 0)
    const expense = transactions.filter(t => t.type === 'expense').reduce((sum, t) => sum + Number(t.amount_minor || 0) / 100, 0)
    keyValue('Income', money(income * 100, finance.accounts?.[0]?.currency || 'USD'))
    keyValue('Expenses', money(expense * 100, finance.accounts?.[0]?.currency || 'USD'))
    keyValue('Net', money((income - expense) * 100, finance.accounts?.[0]?.currency || 'USD'))
    keyValue('Accounts', `${(finance.accounts || []).length}`)
    keyValue('Savings goals', `${(finance.savingsGoals || []).length}`)
    keyValue('Debts', `${(finance.debts || []).length}`)
    keyValue('Bills', `${(finance.bills || []).length}`)
    keyValue('Financial goals', `${(finance.financialGoals || []).length}`)
    subheading('Accounts')
    for (const account of finance.accounts || []) {
      bullet(`${account.name || 'Account'} — ${money(account.balance_minor, account.currency)}`)
    }
    subheading('Recent transactions')
    for (const tx of transactions.slice(0, 100)) {
      bullet(`${formatDate(tx.transaction_date)} — ${tx.type || ''} ${money(tx.amount_minor, tx.currency)} ${tx.category || ''}${tx.note ? ` (${tx.note})` : ''}`)
    }
    subheading('Budget performance')
    for (const budget of data.modules?.budgets?.budgets || []) {
      const spent = transactions
        .filter(tx => tx.type === 'expense' && tx.category === budget.category && String(tx.transaction_date || '').slice(0, 7) === String(budget.month || '').slice(0, 7))
        .reduce((sum, tx) => sum + Number(tx.amount_minor || 0) / 100, 0)
      const budgetAmount = Number(budget.amount_minor || 0) / 100
      bullet(`${budget.category || 'Budget'} ${budget.month || ''}: ${money(budget.amount_minor, budget.currency)} budget, ${money(spent * 100, budget.currency)} spent`)
    }
    hr()
  }

  if (selected.includes('budgets')) {
    heading('Budgets')
    const budgets = data.modules?.budgets?.budgets || []
    keyValue('Budget plans', `${budgets.length}`)
    for (const budget of budgets) {
      bullet(`${budget.category || 'Category'} — ${budget.month || ''}: ${money(budget.amount_minor, budget.currency)}`)
    }
    if (!budgets.length) writeText('No budgets in this export.', 10, [120, 125, 135], 'italic', 4)
    hr()
  }

  if (selected.includes('habits')) {
    heading('Habits')
    const habits = data.modules?.habits?.habits || []
    const logs = data.modules?.habits?.logs || []
    keyValue('Habits', `${habits.length}`)
    keyValue('Habit logs', `${logs.length}`)
    for (const habit of habits) {
      const count = logs.filter(l => l.habit_id === habit.id).length
      bullet(`${habit.name || 'Habit'} — ${count} logs${habit.archived ? ' (archived)' : ''}`)
    }
    hr()
  }

  if (selected.includes('goals')) {
    heading('Goals')
    const goals = data.modules?.goals || []
    keyValue('Goals', `${goals.length}`)
    for (const goal of goals) {
      bullet(`${goal.title || 'Untitled goal'} — ${goal.status || 'active'}, ${goal.progress || 0}%${goal.target_date ? `, target ${formatDate(goal.target_date)}` : ''}`)
      for (const milestone of goal.milestones || []) {
        writeText(`   - ${milestone.title || 'Milestone'}${milestone.completed ? ' (completed)' : ''}`, 9, [95, 105, 120], 'normal', 1)
      }
    }
    hr()
  }

  if (selected.includes('journal')) {
    heading('Journal')
    const entries = data.modules?.journal || []
    keyValue('Entries', `${entries.length}`)
    for (const entry of entries) {
      subheading(`${entry.title || 'Untitled entry'} — ${formatDate(entry.entry_date)}${entry.mood ? ` (${entry.mood})` : ''}`)
      if (entry.tags) writeText(`Tags: ${entry.tags}`, 9, [110, 120, 135], 'normal', 2)
      writeText(stripHtml(entry.content || ''), 10, [35, 45, 60], 'normal', 6)
      if (options.includeAttachments && Array.isArray(entry.attachments)) {
        for (const attachment of entry.attachments) {
          if (attachment.attachment_type === 'photo' && attachment.data_url) {
            try {
              ensure(120)
              doc.addImage(attachment.data_url, 'JPEG', margin, y, 120, 90)
              y += 96
            } catch {
              writeText(`[Attachment: ${attachment.file_name || 'photo'}]`, 9, [120, 125, 135], 'italic', 2)
            }
          } else if (attachment.file_name) {
            writeText(`[Attachment: ${attachment.file_name}]`, 9, [120, 125, 135], 'italic', 2)
          }
        }
      }
    }
    hr()
  }

  if (selected.includes('wellness')) {
    heading('Wellness')
    const wellness = data.modules?.wellness || {}
    keyValue('Wellness logs', `${(wellness.wellnessLogs || []).length}`)
    keyValue('Water logs', `${(wellness.waterLogs || []).length}`)
    keyValue('Step logs', `${(wellness.stepLogs || []).length}`)
    keyValue('Sleep logs', `${(wellness.sleepLogs || []).length}`)
    keyValue('Workouts', `${(wellness.workouts || []).length}`)
    hr()
  }

  if (selected.includes('gamification')) {
    heading('Gamification')
    const progress = data.modules?.gamification?.progress || {}
    keyValue('Level', `${progress.level || 1}`)
    keyValue('XP', `${progress.xp || 0}`)
    keyValue('Streak', `${progress.streak || 0}`)
    const achievements = data.modules?.gamification?.achievements || []
    keyValue('Achievements unlocked', `${achievements.filter(a => a.unlocked).length} of ${achievements.length}`)
    hr()
  }

  if (selected.includes('reading')) {
    heading('Reading')
    const books = data.modules?.reading?.books || []
    const logs = data.modules?.reading?.logs || []
    keyValue('Books', `${books.length}`)
    keyValue('Reading logs', `${logs.length}`)
    for (const book of books) {
      bullet(`${book.title || 'Untitled book'}${book.author ? ` by ${book.author}` : ''} — ${book.status || ''}`)
    }
    hr()
  }

  if (selected.includes('captures')) {
    heading('Quick captures')
    const captures = data.modules?.captures || []
    keyValue('Captures', `${captures.length}`)
    for (const capture of captures) {
      bullet(`${capture.capture_type || 'capture'}: ${capture.title || capture.content || 'Untitled'} — ${capture.status || ''}`)
    }
    hr()
  }

  if (selected.includes('dashboard')) {
    heading('Dashboard')
    const layouts = data.modules?.dashboard?.layouts || []
    keyValue('Saved layouts', `${layouts.length}`)
    keyValue('Active layout', data.modules?.dashboard?.active || 'Default')
    hr()
  }

  if (selected.includes('preferences')) {
    heading('Preferences')
    const settings = data.modules?.preferences?.settings || []
    keyValue('Stored preferences', `${settings.length}`)
    hr()
  }

  const totalPages = doc.getNumberOfPages()
  for (let page = 1; page <= totalPages; page += 1) {
    doc.setPage(page)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8)
    doc.setTextColor(130, 135, 145)
    doc.text(`Dawn Planner export · Page ${page} of ${totalPages}`, margin, pageHeight - 22)
  }

  return new Uint8Array(doc.output('arraybuffer'))
}
