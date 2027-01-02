// On-device export file storage. Files never leave the device until the user
// downloads or shares them. Native uses Capacitor Filesystem; web uses IndexedDB
// with a localStorage fallback.
import { Capacitor } from '@capacitor/core'
import { Directory, Filesystem } from '@capacitor/filesystem'

const DB_NAME = 'dawn_planner_exports'
const STORE_NAME = 'files'
const LS_PREFIX = 'dawn.export.'

function isNative() {
  return Capacitor.isNativePlatform()
}

function randomToken() {
  try {
    if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  } catch { /* ignore */ }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

function cleanExtension(ext = '') {
  return String(ext || '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 8)
}

export function newExportFileRef(extension = '') {
  const ext = cleanExtension(extension)
  return `exports/${randomToken()}${ext ? `.${ext}` : ''}`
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
    request.onerror = () => reject(request.error || new Error('Could not open export storage'))
  })
}

async function webPut(key, value) {
  try {
    const db = await openWebDb()
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      tx.objectStore(STORE_NAME).put(value, key)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error || new Error('Could not save export file'))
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
      req.onerror = () => reject(req.error || new Error('Could not read export file'))
    })
    db.close()
    if (value) return value
  } catch { /* fall through */ }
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
      tx.onerror = () => reject(tx.error || new Error('Could not delete export file'))
    })
    db.close()
  } catch { /* ignore */ }
  try {
    localStorage.removeItem(`${LS_PREFIX}${key}`)
  } catch { /* ignore */ }
}

async function ensureNativeDir() {
  try {
    await Filesystem.mkdir({ path: 'exports', directory: Directory.Data, recursive: true })
  } catch {
    // Directory already exists.
  }
}

export async function saveExportFile({ base64, mimeType = '', fileName = '', extension = '' }) {
  const clean = String(base64 || '').replace(/^data:[^;]+;base64,/, '')
  if (!clean) throw new Error('No export data to store.')
  const ref = newExportFileRef(extension)
  if (isNative()) {
    await ensureNativeDir()
    await Filesystem.writeFile({
      path: ref,
      data: clean,
      directory: Directory.Data,
      recursive: true
    })
  } else {
    await webPut(ref, {
      base64: clean,
      mimeType,
      fileName,
      createdAt: new Date().toISOString()
    })
  }
  return ref
}

export async function readExportFile(fileRef) {
  if (!fileRef) return null
  if (isNative()) {
    try {
      const result = await Filesystem.readFile({ path: fileRef, directory: Directory.Data })
      const base64 = typeof result.data === 'string' ? result.data : ''
      return base64 ? { base64, fileRef } : null
    } catch {
      return null
    }
  }
  const row = await webGet(fileRef)
  if (!row?.base64) return null
  return { base64: row.base64, fileRef, mimeType: row.mimeType || '', fileName: row.fileName || '' }
}

export async function deleteExportFile(fileRef) {
  if (!fileRef) return
  if (isNative()) {
    try {
      await Filesystem.deleteFile({ path: fileRef, directory: Directory.Data })
    } catch {
      // Already gone.
    }
    return
  }
  await webDelete(fileRef)
}
