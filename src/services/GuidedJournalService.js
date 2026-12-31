import * as guidedRepo from 'src/database/repositories/guidedRepository'
import * as journalRepo from 'src/database/repositories/journalRepository'
import { GUIDED_PROMPT_CATEGORIES } from 'src/database/schema/journalSchema'
import { piniaInstance } from 'src/stores'
import { useUiStore } from 'src/stores/ui'
import { saveJournalEntry } from 'src/services/JournalService'
import { isValidISO, parseISO, todayISO, diffDays } from 'src/utils/dates'

export { GUIDED_PROMPT_CATEGORIES }

function uiRef() {
  return useUiStore(piniaInstance)
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function buildGuidedHtml(responses = []) {
  return responses
    .filter(item => String(item.response_text || '').trim())
    .map(item => {
      const question = escapeHtml(String(item.question_text || '').trim())
      const answer = escapeHtml(String(item.response_text || '').trim()).replace(/\n/g, '<br>')
      return `<p><strong>${question}</strong></p><p>${answer}</p>`
    })
    .join('')
}

function categoryToJournalCategory(category) {
  return category === 'Daily Reflection' ? 'Daily' : 'Reflection'
}

export async function listPrompts(options = {}) {
  return guidedRepo.listPrompts(options)
}

export async function addCustomPrompt({ category, prompt_text }) {
  const cleanCategory = String(category || '').trim().slice(0, 40)
  const cleanText = String(prompt_text || '').trim().slice(0, 300)
  if (!cleanCategory) throw new Error('Choose a prompt category.')
  if (!cleanText) throw new Error('Write the prompt text first.')
  const existing = await guidedRepo.listPrompts({ category: cleanCategory, includeInactive: true })
  if (existing.some(row => String(row.prompt_text).trim().toLowerCase() === cleanText.toLowerCase())) {
    throw new Error('That prompt already exists in this category.')
  }
  const id = await guidedRepo.createPrompt({
    category: cleanCategory,
    prompt_text: cleanText,
    is_default: 0,
    is_favorite: 0,
    is_active: true
  })
  uiRef().notify('Custom prompt saved')
  uiRef().bump()
  return guidedRepo.getPrompt(id)
}

export async function togglePromptFavorite(id, favorite) {
  const prompt = await guidedRepo.getPrompt(id)
  if (!prompt) throw new Error('Prompt not found.')
  await guidedRepo.updatePrompt(id, { is_favorite: favorite ? 1 : 0 })
  uiRef().bump()
}

export async function deleteCustomPrompt(id) {
  const prompt = await guidedRepo.getPrompt(id)
  if (!prompt) return
  if (Number(prompt.is_default)) throw new Error('Default prompts can be favorited, but not deleted.')
  await guidedRepo.deletePrompt(id)
  uiRef().notify('Custom prompt deleted', 'info')
  uiRef().bump()
}

export async function getDailyPrompt(date = todayISO()) {
  const prompts = (await guidedRepo.listPrompts()).sort((a, b) => a.id - b.id)
  if (!prompts.length) return null
  const safeDate = isValidISO(date) ? date : todayISO()
  const year = parseISO(safeDate).getFullYear()
  const dayIndex = Math.max(0, diffDays(`${year}-01-01`, safeDate))
  return prompts[dayIndex % prompts.length]
}

export async function randomPrompt({ category = '', excludeIds = [] } = {}) {
  const prompts = await guidedRepo.listPrompts({ category })
  if (!prompts.length) return null
  const recent = await guidedRepo.listPromptHistory(12)
  const recentIds = new Set(recent.map(row => Number(row.prompt_id)).filter(Boolean))
  const excluded = new Set((excludeIds || []).map(Number))
  const fresh = prompts.filter(prompt => !excluded.has(Number(prompt.id)) && !recentIds.has(Number(prompt.id)))
  const notExcluded = prompts.filter(prompt => !excluded.has(Number(prompt.id)))
  const pool = fresh.length ? fresh : (notExcluded.length ? notExcluded : prompts)
  return pool[Math.floor(Math.random() * pool.length)]
}

export async function listPromptHistory(limit = 20) {
  return guidedRepo.listPromptHistory(limit)
}

export async function startSession({ category = 'Self-Reflection', prompt = null, mode = 'multi', date = todayISO() } = {}) {
  const sessionDate = isValidISO(date) ? date : todayISO()
  let sessionCategory = String(category || 'Self-Reflection').trim() || 'Self-Reflection'
  let sessionTitle = sessionCategory
  let questions = []

  if (mode === 'single' && prompt?.prompt_text) {
    sessionCategory = prompt.category || sessionCategory
    sessionTitle = prompt.prompt_text
    questions = [{ prompt_id: prompt.id ?? null, question_text: prompt.prompt_text }]
  } else {
    const prompts = await guidedRepo.listPrompts({ category: sessionCategory })
    if (!prompts.length) throw new Error('No prompts are available in this category yet.')
    sessionTitle = sessionCategory
    questions = prompts.map(row => ({ prompt_id: row.id, question_text: row.prompt_text }))
  }

  if (!questions.length) throw new Error('Choose a prompt to begin.')

  const sessionId = await guidedRepo.createSession({
    title: sessionTitle.slice(0, 160),
    category: sessionCategory,
    session_date: sessionDate,
    status: 'draft'
  })
  for (let index = 0; index < questions.length; index += 1) {
    await guidedRepo.createResponse({
      session_id: sessionId,
      prompt_id: questions[index].prompt_id,
      question_text: questions[index].question_text,
      response_text: '',
      position: index
    })
  }
  return guidedRepo.getSessionWithDetails(sessionId)
}

export async function getSession(sessionId) {
  return guidedRepo.getSessionWithDetails(sessionId)
}

export async function listDraftSessions(limit = 30) {
  return guidedRepo.listSessions({ status: 'draft', limit })
}

export async function listCompletedSessions(limit = 30) {
  return guidedRepo.listSessions({ status: 'completed', limit })
}

export async function saveDraft(sessionId, payload = {}) {
  const existing = await guidedRepo.getSession(sessionId)
  if (!existing) throw new Error('Guided session not found.')
  if (existing.status === 'completed') throw new Error('This guided session is already complete.')

  const sessionDate = payload.session_date && isValidISO(payload.session_date) ? payload.session_date : existing.session_date
  const title = String(payload.title || existing.title || existing.category).trim().slice(0, 160) || existing.category
  await guidedRepo.updateSession(sessionId, { title, session_date: sessionDate })

  const currentResponses = await guidedRepo.listResponses(sessionId)
  const byId = new Map(currentResponses.map(row => [row.id, row]))
  const answers = Array.isArray(payload.answers) ? payload.answers : []
  for (let index = 0; index < answers.length; index += 1) {
    const answer = answers[index]
    const text = String(answer.response_text ?? '')
    if (answer.id && byId.has(Number(answer.id))) {
      if (String(byId.get(Number(answer.id)).response_text ?? '') !== text) {
        await guidedRepo.updateResponse(Number(answer.id), { response_text: text })
      }
    } else if (answer.question_text) {
      const createdId = await guidedRepo.createResponse({
        session_id: sessionId,
        prompt_id: answer.prompt_id ?? null,
        question_text: answer.question_text,
        response_text: text,
        position: index
      })
      answer.id = createdId
    }
  }
  return guidedRepo.getSessionWithDetails(sessionId)
}

export async function completeSession(sessionId, payload = {}) {
  const session = await guidedRepo.getSessionWithDetails(sessionId)
  if (!session) throw new Error('Guided session not found.')
  if (session.responses && Array.isArray(payload.answers)) {
    // Persist the latest text before building the entry.
    await saveDraft(sessionId, payload)
  }
  const fresh = await guidedRepo.getSessionWithDetails(sessionId)
  if (!fresh.responses.some(item => String(item.response_text || '').trim())) {
    throw new Error('Write at least one response before completing the session.')
  }
  const content = buildGuidedHtml(fresh.responses)
  const entryDate = fresh.session_date || todayISO()
  const title = String(payload.title || fresh.title || fresh.category).trim().slice(0, 160) || `Guided · ${entryDate}`
  const tags = ['guided', String(fresh.category || '').toLowerCase().replace(/\s+/g, '-')].filter(Boolean).join(', ')

  const existingEntry = fresh.journal_entry_id ? await journalRepo.getJournalEntry(fresh.journal_entry_id) : null
  const entryId = await saveJournalEntry({
    title,
    content,
    entry_date: entryDate,
    category: existingEntry?.category || categoryToJournalCategory(fresh.category),
    tags: existingEntry?.tags || tags,
    mood: existingEntry?.mood || payload.mood || null,
    mood_intensity: existingEntry?.mood_intensity ?? payload.mood_intensity ?? null,
    is_favorite: existingEntry ? Boolean(Number(existingEntry.is_favorite)) : false,
    entry_type: 'guided',
    location: existingEntry?.location || ''
  }, { id: existingEntry?.id ?? null, silent: true })

  await guidedRepo.updateSession(sessionId, {
    title,
    session_date: entryDate,
    status: 'completed',
    journal_entry_id: entryId
  })
  uiRef().notify('Guided journal entry saved')
  uiRef().bump()
  return { session: await guidedRepo.getSessionWithDetails(sessionId), entryId }
}

export async function deleteDraftSession(sessionId) {
  const session = await guidedRepo.getSession(sessionId)
  if (!session) return
  if (session.status === 'completed') throw new Error('Completed sessions are stored in your journal and cannot be deleted here.')
  await guidedRepo.deleteSession(sessionId)
  uiRef().notify('Draft deleted', 'info')
  uiRef().bump()
}
