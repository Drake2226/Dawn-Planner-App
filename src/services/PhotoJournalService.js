import * as journalRepo from 'src/database/repositories/journalRepository'
import { piniaInstance } from 'src/stores'
import { useUiStore } from 'src/stores/ui'
import { saveJournalEntry } from 'src/services/JournalService'
import { base64ByteLength, deleteJournalFile, journalFileDataUrl, saveJournalFile } from 'src/services/JournalStorage'
import { isValidISO, todayISO } from 'src/utils/dates'
import { sanitizeRichHtml } from 'src/utils/html'
import { textToRichHtml } from 'src/utils/journal'
import { normalizeLocation, normalizeTags } from 'src/services/JournalService'

const MAX_PHOTOS_PER_ENTRY = 20
const photoUrlCache = new Map()

function uiRef() {
  return useUiStore(piniaInstance)
}

export function parseAttachmentMetadata(raw) {
  if (!raw) return {}
  if (typeof raw === 'object') return raw
  try {
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

export function plainTextFromHtml(html) {
  return String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim()
}

export function formatBytes(bytes) {
  const value = Number(bytes) || 0
  if (value < 1024) return `${value} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
  return `${(value / (1024 * 1024)).toFixed(2)} MB`
}

async function persistPhoto(entryId, photo) {
  if (!photo?.dataUrl) throw new Error('The photo could not be read.')
  let mainRef = ''
  let thumbRef = ''
  try {
    mainRef = await saveJournalFile({
      base64: photo.dataUrl,
      mimeType: photo.mimeType || 'image/jpeg',
      fileName: photo.fileName || 'photo.jpg',
      folder: 'photos',
      extension: 'jpg'
    })
    if (photo.thumbDataUrl) {
      thumbRef = await saveJournalFile({
        base64: photo.thumbDataUrl,
        mimeType: 'image/jpeg',
        fileName: 'thumb.jpg',
        folder: 'photos/thumbs',
        extension: 'jpg'
      })
    }
    const metadata = JSON.stringify({
      width: photo.width || 0,
      height: photo.height || 0,
      thumb_width: photo.thumbWidth || 0,
      thumb_height: photo.thumbHeight || 0
    })
    const attachmentId = await journalRepo.createAttachment({
      journal_entry_id: entryId,
      attachment_type: 'photo',
      file_path: mainRef,
      thumb_path: thumbRef,
      mime_type: photo.mimeType || 'image/jpeg',
      file_size: photo.bytes || base64ByteLength(String(photo.dataUrl).split(',')[1] || ''),
      duration_seconds: 0,
      original_name: photo.fileName || photo.originalName || 'photo.jpg',
      metadata
    })
    return journalRepo.getAttachment(attachmentId)
  } catch (error) {
    if (mainRef) await deleteJournalFile(mainRef)
    if (thumbRef) await deleteJournalFile(thumbRef)
    throw error
  }
}

export async function attachPhotosToEntry(entryId, photos = []) {
  const entry = await journalRepo.getJournalEntry(entryId)
  if (!entry) throw new Error('Journal entry not found.')
  const existing = await journalRepo.listAttachmentsForEntry(entryId)
  const existingPhotos = existing.filter(row => row.attachment_type === 'photo').length
  if (existingPhotos + photos.length > MAX_PHOTOS_PER_ENTRY) {
    throw new Error(`An entry can hold up to ${MAX_PHOTOS_PER_ENTRY} photos.`)
  }
  const saved = []
  try {
    for (const photo of photos) {
      saved.push(await persistPhoto(entryId, photo))
    }
  } catch (error) {
    for (const attachment of saved) {
      await deleteJournalFile(attachment.file_path)
      if (attachment.thumb_path) await deleteJournalFile(attachment.thumb_path)
      await journalRepo.deleteAttachment(attachment.id)
    }
    throw error
  }
  return saved
}

export async function createPhotoEntry(form) {
  const photos = Array.isArray(form.photos) ? form.photos.filter(photo => photo?.dataUrl) : []
  if (!photos.length) throw new Error('Add at least one photo before saving.')
  if (photos.length > MAX_PHOTOS_PER_ENTRY) throw new Error(`An entry can hold up to ${MAX_PHOTOS_PER_ENTRY} photos.`)
  const entryDate = form.entry_date || todayISO()
  if (!isValidISO(entryDate)) throw new Error('Choose a valid date for this memory.')
  const description = String(form.description ?? form.content ?? '').trim()
  const title = String(form.title || '').trim() || `Photo memory · ${entryDate}`
  const entryId = await saveJournalEntry({
    title,
    content: description ? (description.includes('<') ? sanitizeRichHtml(description) : textToRichHtml(description)) : '',
    entry_date: entryDate,
    category: form.category || 'Daily',
    tags: normalizeTags(form.tags || ''),
    mood: form.mood || null,
    mood_intensity: form.mood_intensity ?? null,
    is_favorite: Boolean(form.is_favorite),
    entry_type: 'photo',
    location: normalizeLocation(form.location || '')
  })
  try {
    await attachPhotosToEntry(entryId, photos)
  } catch (error) {
    const entry = await journalRepo.getJournalEntry(entryId)
    if (entry) await journalRepo.deleteJournalEntry(entryId)
    throw error
  }
  return entryId
}

function mapGalleryRow(row) {
  const metadata = parseAttachmentMetadata(row.metadata)
  return {
    id: row.id,
    journalEntryId: row.journal_entry_id,
    filePath: row.file_path,
    thumbPath: row.thumb_path,
    mimeType: row.mime_type || 'image/jpeg',
    fileSize: Number(row.file_size) || 0,
    originalName: row.original_name || 'photo.jpg',
    metadata,
    createdAt: row.created_at,
    entry: {
      id: row.journal_entry_id,
      title: row.entry_title || 'Photo memory',
      content: row.entry_content || '',
      description: plainTextFromHtml(row.entry_content || ''),
      entry_date: row.entry_date,
      category: row.entry_category || 'Daily',
      tags: row.entry_tags || '',
      tagList: String(row.entry_tags || '').split(',').map(tag => tag.trim()).filter(Boolean),
      mood: row.entry_mood || '',
      mood_intensity: row.entry_mood_intensity ?? null,
      is_favorite: Number(row.entry_is_favorite) ? 1 : 0,
      entry_type: row.entry_type || 'photo',
      location: row.entry_location || ''
    }
  }
}

export async function listPhotoGallery(filters = {}) {
  const rows = await journalRepo.listAttachmentsWithEntries('photo', { limit: 500 })
  let items = rows.map(mapGalleryRow)
  const search = String(filters.search || '').trim().toLowerCase()
  if (search) {
    items = items.filter(item => {
      const haystack = [
        item.entry.title,
        item.entry.description,
        item.entry.tags,
        item.originalName,
        item.entry.category
      ].join(' ').toLowerCase()
      return haystack.includes(search)
    })
  }
  if (filters.date) items = items.filter(item => item.entry.entry_date === filters.date)
  if (filters.startDate) items = items.filter(item => item.entry.entry_date >= filters.startDate)
  if (filters.endDate) items = items.filter(item => item.entry.entry_date <= filters.endDate)
  if (filters.mood) items = items.filter(item => item.entry.mood === filters.mood)
  if (filters.favoritesOnly) items = items.filter(item => Number(item.entry.is_favorite))
  if (filters.tag) {
    const tag = String(filters.tag).trim().toLowerCase()
    items = items.filter(item => item.entry.tagList.some(value => value.toLowerCase() === tag))
  }
  if (filters.sort === 'oldest') {
    items.sort((a, b) => a.entry.entry_date.localeCompare(b.entry.entry_date) || a.id - b.id)
  } else {
    items.sort((a, b) => b.entry.entry_date.localeCompare(a.entry.entry_date) || b.id - a.id)
  }
  return items
}

export async function getPhotosForEntry(entryId) {
  const rows = await journalRepo.listAttachmentsWithEntries('photo', { entryId })
  return rows.map(mapGalleryRow)
}

export async function photoDataUrl(attachment, { thumb = true } = {}) {
  const source = thumb
    ? (attachment.thumbPath || attachment.thumb_path || attachment.filePath || attachment.file_path)
    : (attachment.filePath || attachment.file_path)
  if (!source) return ''
  const key = `${source}:${thumb ? 'thumb' : 'full'}`
  if (photoUrlCache.has(key)) return photoUrlCache.get(key)
  let url = await journalFileDataUrl(source, attachment.mimeType || attachment.mime_type || 'image/jpeg')
  if (!url && thumb) {
    const fullSource = attachment.filePath || attachment.file_path
    if (fullSource && fullSource !== source) {
      url = await journalFileDataUrl(fullSource, attachment.mimeType || attachment.mime_type || 'image/jpeg')
    }
  }
  if (url) photoUrlCache.set(key, url)
  return url
}

export async function removePhotoAttachment(attachmentId) {
  const attachment = await journalRepo.getAttachment(attachmentId)
  if (!attachment || attachment.attachment_type !== 'photo') throw new Error('Photo not found.')
  await deleteJournalFile(attachment.file_path)
  if (attachment.thumb_path) await deleteJournalFile(attachment.thumb_path)
  await journalRepo.deleteAttachment(attachmentId)
  const remaining = await journalRepo.listAttachmentsForEntry(attachment.journal_entry_id)
  const entry = await journalRepo.getJournalEntry(attachment.journal_entry_id)
  if (entry && entry.entry_type === 'photo' && !remaining.some(row => row.attachment_type === 'photo')) {
    await journalRepo.updateJournalEntry(entry.id, { entry_type: 'text' })
  }
  uiRef().notify('Photo removed', 'info')
  uiRef().bump()
}

export async function getPhotoStorageSummary() {
  const [count, bytes] = await Promise.all([
    journalRepo.countAttachments('photo'),
    journalRepo.sumAttachmentBytes('photo')
  ])
  return { count, bytes }
}
