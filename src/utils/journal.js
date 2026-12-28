import { JOURNAL_PROMPTS } from './constants'
import { parseISO, toISO, todayISO } from './dates'

export function journalPromptFor(iso = todayISO()) {
  const d = parseISO(iso)
  const safeDate = Number.isNaN(d.getTime()) ? parseISO(todayISO()) : d
  const start = new Date(safeDate.getFullYear(), 0, 0, 12)
  const current = new Date(safeDate.getFullYear(), safeDate.getMonth(), safeDate.getDate(), 12)
  const dayOfYear = Math.round((current - start) / 86400000)
  return JOURNAL_PROMPTS[((dayOfYear % JOURNAL_PROMPTS.length) + JOURNAL_PROMPTS.length) % JOURNAL_PROMPTS.length]
}

export function textToRichHtml(text) {
  const escaped = String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
  return escaped
    .split(/\n{2,}/)
    .map(block => `<p>${block.replace(/\n/g, '<br>')}</p>`)
    .join('')
}
