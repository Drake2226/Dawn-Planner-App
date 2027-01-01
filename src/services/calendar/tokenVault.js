// Small encrypted token vault using WebCrypto AES-GCM. OAuth tokens are
// encrypted at rest; the per-install key lives in Capacitor Preferences. No
// account passwords are ever stored.
import { Preferences } from '@capacitor/preferences'

const KEY_NAME = 'dawn.calendar.vaultKey'
const PREFIX = 'vault:v1:'

function bytesToBase64(bytes) {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

function base64ToBytes(base64) {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

let cachedKey = null

async function getVaultKey() {
  if (cachedKey) return cachedKey
  if (!globalThis.crypto?.subtle) return null
  let raw = null
  try {
    const stored = await Preferences.get({ key: KEY_NAME })
    if (stored?.value) raw = base64ToBytes(stored.value)
  } catch {
    raw = null
  }
  if (!raw || raw.length !== 32) {
    raw = new Uint8Array(32)
    globalThis.crypto.getRandomValues(raw)
    try {
      await Preferences.set({ key: KEY_NAME, value: bytesToBase64(raw) })
    } catch {
      // If preferences are unavailable the key stays in memory for this session.
    }
  }
  cachedKey = await globalThis.crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])
  return cachedKey
}

export async function encryptSecret(value) {
  const text = String(value ?? '')
  if (!text) return ''
  if (text.startsWith(PREFIX)) return text
  const key = await getVaultKey()
  if (!key) return text
  try {
    const iv = new Uint8Array(12)
    globalThis.crypto.getRandomValues(iv)
    const encoded = new TextEncoder().encode(text)
    const encrypted = new Uint8Array(await globalThis.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded))
    return `${PREFIX}${bytesToBase64(iv)}:${bytesToBase64(encrypted)}`
  } catch {
    return text
  }
}

export async function decryptSecret(value) {
  const text = String(value ?? '')
  if (!text || !text.startsWith(PREFIX)) return text
  const key = await getVaultKey()
  if (!key) return ''
  try {
    const [, , ivPart, dataPart] = text.split(':')
    const iv = base64ToBytes(ivPart)
    const data = base64ToBytes(dataPart)
    const decrypted = await globalThis.crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data)
    return new TextDecoder().decode(decrypted)
  } catch {
    return ''
  }
}

// Used by the sync module to decrypt the account copy before provider calls.
export async function decryptAccountTokens(account = {}) {
  return {
    access_token: await decryptSecret(account.access_token),
    refresh_token: await decryptSecret(account.refresh_token)
  }
}

// Used by the sync module to encrypt refreshed tokens before they are stored.
export async function encryptAccountTokens(tokens = {}) {
  const result = {}
  if (tokens.access_token !== undefined) result.access_token = await encryptSecret(tokens.access_token)
  if (tokens.refresh_token !== undefined) result.refresh_token = await encryptSecret(tokens.refresh_token)
  for (const key of ['token_expires_at', 'scopes', 'auth_status']) {
    if (tokens[key] !== undefined) result[key] = tokens[key]
  }
  return result
}
