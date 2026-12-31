// On-device journal media storage (photos, thumbnails, audio). Native builds
// use the app's private data directory through Capacitor Filesystem; the web
// build uses IndexedDB with a localStorage fallback. Files never leave the device.
import { Capacitor } from '@capacitor/core'
import { Directory, Filesystem } from '@capacitor/filesystem'

const DB_NAME = 'dawn_planner_journal_media'
const STORE_NAME = 'files'
const LS_PREFIX = 'dawn.journal.media.'

function isNative() {
  return Capacitor.isNativePlatform()
}

function randomToken() {
  try {
    if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  } catch { /* ignore */ }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

function cleanExtension(extension = '') {
  return String(extension || '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 8)
}

export function newJournalFileRef(folder = 'misc', extension = '') {
  const safeFolder = String(folder || 'misc').replace(/[^a-z0-9/_-]/gi, '').replace(/^\/+|\/+$/g, '') || 'misc'
  const ext = cleanExtension(extension)
  return `journal/${safeFolder}/${randomToken()}${ext ? `.${ext}` : ''}`
}

function openWebDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'))
      return
    }
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error || new Error('Could not open journal storage'))
  })
}

async function webPut(key, value) {
  try {
    const db = await openWebDb()
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      tx.objectStore(STORE_NAME).put(value, key)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error || new Error('Could not save journal file'))
    })
    db.close()
    return true
  } catch (error) {
    try {
      localStorage.setItem(`${LS_PREFIX}${key}`, JSON.stringify(value))
      return true
    } catch {
      throw error
    }
  }
}

async function webGet(key) {
  try {
    const db = await openWebDb()
    const value = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly')
      const req = tx.objectStore(STORE_NAME).get(key)
      req.onsuccess = () => resolve(req.result || null)
      req.onerror = () => reject(req.error || new Error('Could not read journal file'))
    })
    db.close()
    if (value) return value
  } catch { /* fall through to localStorage */ }
  try {
    const raw = localStorage.getItem(`${LS_PREFIX}${key}`)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

async function webDelete(key) {
  try {
    const db = await openWebDb()
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      tx.objectStore(STORE_NAME).delete(key)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error || new Error('Could not delete journal file'))
    })
    db.close()
  } catch { /* ignore */ }
  try { localStorage.removeItem(`${LS_PREFIX}${key}`) } catch { /* ignore */ }
}

async function ensureNativeDir(fileRef) {
  const folder = String(fileRef || '').split('/').slice(0, -1).join('/')
  if (!folder) return
  try {
    await Filesystem.mkdir({ path: folder, directory: Directory.Data, recursive: true })
  } catch {
    // Directory already exists.
  }
}

export function base64ByteLength(base64) {
  // Strip any data-URL prefix, even when the mime type is empty (iOS can
  // produce blobs with an empty type), so the byte count stays correct.
  const clean = String(base64 || '').replace(/^data:[^,]*,/, '')
  if (!clean) return 0
  return Math.max(0, Math.floor((clean.length * 3) / 4) - (clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0))
}

export async function saveJournalFile({ base64, mimeType = '', fileName = '', fileRef = null, folder = 'misc', extension = '' }) {
  // Strip any data-URL prefix, even when the mime type is empty (iOS can
  // produce blobs with an empty type), so the stored bytes stay intact.
  const clean = String(base64 || '').replace(/^data:[^,]*,/, '')
  if (!clean) throw new Error('No file data to store.')
  const ref = fileRef || newJournalFileRef(folder, extension || (String(fileName).split('.').pop() || ''))
  if (isNative()) {
    await ensureNativeDir(ref)
    await Filesystem.writeFile({
      path: ref,
      data: clean,
      directory: Directory.Data,
      recursive: true
    })
  } else {
    await webPut(ref, { base64: clean, mimeType, fileName, createdAt: new Date().toISOString() })
  }
  return ref
}

export async function readJournalFile(fileRef) {
  if (!fileRef) return null
  if (isNative()) {
    try {
      const result = await Filesystem.readFile({ path: fileRef, directory: Directory.Data })
      const base64 = typeof result.data === 'string' ? result.data : ''
      return base64 ? { base64, fileRef, mimeType: '', fileName: '' } : null
    } catch {
      return null
    }
  }
  const row = await webGet(fileRef)
  if (!row?.base64) return null
  return { base64: row.base64, mimeType: row.mimeType || '', fileName: row.fileName || '', fileRef }
}

export async function deleteJournalFile(fileRef) {
  if (!fileRef) return
  if (isNative()) {
    try { await Filesystem.deleteFile({ path: fileRef, directory: Directory.Data }) } catch { /* already gone */ }
    return
  }
  await webDelete(fileRef)
}

export async function journalFileDataUrl(fileRef, fallbackMime = 'application/octet-stream') {
  const file = await readJournalFile(fileRef)
  if (!file?.base64) return ''
  return `data:${file.mimeType || fallbackMime};base64,${file.base64}`
}
