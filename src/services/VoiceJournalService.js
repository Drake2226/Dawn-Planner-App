import * as journalRepo from 'src/database/repositories/journalRepository'
import { piniaInstance } from 'src/stores'
import { useUiStore } from 'src/stores/ui'
import { saveJournalEntry, deleteJournalEntryById, normalizeTags, normalizeLocation } from 'src/services/JournalService'
import { base64ByteLength, deleteJournalFile, journalFileDataUrl, saveJournalFile } from 'src/services/JournalStorage'
import { isValidISO, todayISO } from 'src/utils/dates'
import { textToRichHtml } from 'src/utils/journal'
import { parseAttachmentMetadata, plainTextFromHtml } from 'src/services/PhotoJournalService'

const audioUrlCache = new Map()

function uiRef() {
  return useUiStore(piniaInstance)
}

function extensionForMime(mimeType) {
  const mime = String(mimeType || '').toLowerCase()
  if (mime.includes('mp4') || mime.includes('m4a')) return 'm4a'
  if (mime.includes('ogg')) return 'ogg'
  if (mime.includes('mpeg') || mime.includes('mp3')) return 'mp3'
  if (mime.includes('wav')) return 'wav'
  if (mime.includes('webm')) return 'webm'
  return 'webm'
}

function normalizeDuration(seconds) {
  const value = Number(seconds)
  if (!Number.isFinite(value) || value <= 0) throw new Error('The recording is empty. Try recording again.')
  return Math.round(value * 100) / 100
}

export async function createVoiceEntry(form, audio) {
  if (!audio?.dataUrl || !audio?.base64) throw new Error('Record a voice note before saving.')
  const entryDate = form.entry_date || todayISO()
  if (!isValidISO(entryDate)) throw new Error('Choose a valid date for this voice note.')
  const duration = normalizeDuration(audio.durationSeconds)
  const description = String(form.description ?? form.content ?? '').trim()
  const title = String(form.title || '').trim() || `Voice note · ${entryDate}`
  const mimeType = audio.mimeType || 'audio/webm'

  const entryId = await saveJournalEntry({
    title,
    content: description ? textToRichHtml(description) : '',
    entry_date: entryDate,
    category: form.category || 'Reflection',
    tags: normalizeTags(form.tags || ''),
    mood: form.mood || null,
    mood_intensity: form.mood_intensity ?? null,
    is_favorite: Boolean(form.is_favorite),
    entry_type: 'voice',
    location: normalizeLocation(form.location || '')
  })

  let fileRef = ''
  try {
    fileRef = await saveJournalFile({
      base64: audio.dataUrl,
      mimeType,
      fileName: audio.fileName || `voice-note.${extensionForMime(mimeType)}`,
      folder: 'audio',
      extension: extensionForMime(mimeType)
    })
    const metadata = JSON.stringify({
      transcript: '',
      transcript_status: 'not_available',
      recorded_at: audio.recordedAt || new Date().toISOString()
    })
    await journalRepo.createAttachment({
      journal_entry_id: entryId,
      attachment_type: 'audio',
      file_path: fileRef,
      thumb_path: '',
      mime_type: mimeType,
      file_size: audio.bytes || base64ByteLength(audio.base64),
      duration_seconds: duration,
      original_name: audio.fileName || `voice-note.${extensionForMime(mimeType)}`,
      metadata
    })
    audioUrlCache.set(`${fileRef}:full`, audio.dataUrl)
    return entryId
  } catch (error) {
    if (fileRef) await deleteJournalFile(fileRef)
    const entry = await journalRepo.getJournalEntry(entryId)
    if (entry) await journalRepo.deleteJournalEntry(entryId)
    throw error
  }
}

function mapVoiceRow(row) {
  const metadata = parseAttachmentMetadata(row.metadata)
  return {
    attachmentId: row.id,
    journalEntryId: row.journal_entry_id,
    title: row.entry_title || 'Voice note',
    content: row.entry_content || '',
    description: plainTextFromHtml(row.entry_content || ''),
    entryDate: row.entry_date,
    category: row.entry_category || 'Reflection',
    tags: row.entry_tags || '',
    tagList: String(row.entry_tags || '').split(',').map(tag => tag.trim()).filter(Boolean),
    mood: row.entry_mood || '',
    moodIntensity: row.entry_mood_intensity ?? null,
    isFavorite: Number(row.entry_is_favorite) ? 1 : 0,
    location: row.entry_location || '',
    filePath: row.file_path,
    mimeType: row.mime_type || 'audio/webm',
    fileSize: Number(row.file_size) || 0,
    durationSeconds: Number(row.duration_seconds) || 0,
    originalName: row.original_name || '',
    transcript: String(metadata.transcript || ''),
    transcriptStatus: metadata.transcript_status || (metadata.transcript ? 'manual' : 'not_available'),
    recordedAt: metadata.recorded_at || row.created_at,
    createdAt: row.created_at,
    metadata
  }
}

export async function listVoiceEntries(filters = {}) {
  const rows = await journalRepo.listAttachmentsWithEntries('audio', { limit: 500 })
  let items = rows.map(mapVoiceRow)
  const search = String(filters.search || '').trim().toLowerCase()
  if (search) {
    items = items.filter(item => {
      const haystack = [
        item.title,
        item.description,
        item.transcript,
        item.tags,
        item.category
      ].join(' ').toLowerCase()
      return haystack.includes(search)
    })
  }
  if (filters.date) items = items.filter(item => item.entryDate === filters.date)
  if (filters.startDate) items = items.filter(item => item.entryDate >= filters.startDate)
  if (filters.endDate) items = items.filter(item => item.entryDate <= filters.endDate)
  if (filters.mood) items = items.filter(item => item.mood === filters.mood)
  if (filters.favoritesOnly) items = items.filter(item => Number(item.isFavorite))
  if (filters.tag) {
    const tag = String(filters.tag).trim().toLowerCase()
    items = items.filter(item => item.tagList.some(value => value.toLowerCase() === tag))
  }
  if (filters.sort === 'oldest') {
    items.sort((a, b) => a.entryDate.localeCompare(b.entryDate) || a.attachmentId - b.attachmentId)
  } else {
    items.sort((a, b) => b.entryDate.localeCompare(a.entryDate) || b.attachmentId - a.attachmentId)
  }
  return items
}

export async function updateVoiceEntryMetadata(entryId, form) {
  const existing = await journalRepo.getJournalEntry(entryId)
  if (!existing) throw new Error('Voice entry not found.')
  const description = String(form.description ?? '').trim()
  const entryDate = form.entry_date || existing.entry_date
  if (!isValidISO(entryDate)) throw new Error('Choose a valid date for this voice note.')
  const title = String(form.title || '').trim() || `Voice note · ${entryDate}`
  await saveJournalEntry({
    title,
    content: description ? textToRichHtml(description) : '',
    entry_date: entryDate,
    category: form.category || existing.category || 'Reflection',
    tags: normalizeTags(form.tags ?? existing.tags ?? ''),
    mood: form.mood !== undefined ? (form.mood || null) : existing.mood,
    mood_intensity: form.mood_intensity !== undefined ? form.mood_intensity : existing.mood_intensity,
    is_favorite: form.is_favorite !== undefined ? Boolean(form.is_favorite) : Boolean(Number(existing.is_favorite)),
    entry_type: 'voice',
    location: form.location !== undefined ? normalizeLocation(form.location) : existing.location
  }, { id: entryId })
  return entryId
}

export async function updateTranscript(attachmentId, text) {
  const attachment = await journalRepo.getAttachment(attachmentId)
  if (!attachment || attachment.attachment_type !== 'audio') throw new Error('Voice recording not found.')
  const metadata = parseAttachmentMetadata(attachment.metadata)
  const transcript = String(text ?? '').trim().slice(0, 20000)
  const next = {
    ...metadata,
    transcript,
    transcript_status: transcript ? 'manual' : 'not_available'
  }
  await journalRepo.updateAttachment(attachmentId, { metadata: JSON.stringify(next) })
  uiRef().notify(transcript ? 'Transcription saved' : 'Transcription cleared')
  uiRef().bump()
  return transcript
}

export async function voiceAudioDataUrl(item, { force = false } = {}) {
  const path = item.filePath || item.file_path
  if (!path) return ''
  const key = `${path}:full`
  if (!force && audioUrlCache.has(key)) return audioUrlCache.get(key)
  const url = await journalFileDataUrl(path, item.mimeType || item.mime_type || 'audio/webm')
  if (url) audioUrlCache.set(key, url)
  return url
}

export async function deleteVoiceEntryById(entryId) {
  await deleteJournalEntryById(entryId)
}

export async function getVoiceStorageSummary() {
  const [count, bytes] = await Promise.all([
    journalRepo.countAttachments('audio'),
    journalRepo.sumAttachmentBytes('audio')
  ])
  return { count, bytes }
}

export function formatDurationSeconds(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0))
  const minutes = Math.floor(total / 60)
  const remaining = total % 60
  return `${minutes}:${String(remaining).padStart(2, '0')}`
}
