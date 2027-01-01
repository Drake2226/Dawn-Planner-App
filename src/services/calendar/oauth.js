// OAuth 2.0 PKCE helpers for Google Calendar and Microsoft Graph. Client ids
// and redirect URIs come from build-time Vite env variables; no client secrets
// or account passwords are stored in the app.

const DEFAULT_REDIRECT = 'dawnplanner://oauth/callback'

function envValue(key, fallback = '') {
  try {
    const env = (import.meta && import.meta.env) || {}
    return env[key] !== undefined && env[key] !== '' ? String(env[key]) : fallback
  } catch {
    return fallback
  }
}

export function oauthConfig(provider, overrides = {}) {
  const name = String(provider || '').toLowerCase()
  if (name === 'google') {
    return {
      provider: 'google',
      clientId: overrides.clientId ?? envValue('VITE_GOOGLE_CLIENT_ID', ''),
      redirectUri: overrides.redirectUri ?? envValue('VITE_GOOGLE_REDIRECT_URI', DEFAULT_REDIRECT),
      scopes: overrides.scopes ?? [
        'openid',
        'email',
        'profile',
        'https://www.googleapis.com/auth/calendar.events',
        'https://www.googleapis.com/auth/calendar.readonly'
      ],
      authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
      tokenUrl: 'https://oauth2.googleapis.com/token',
      revokeUrl: 'https://oauth2.googleapis.com/revoke',
      extraAuthParams: { access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true' }
    }
  }
  if (name === 'microsoft') {
    const tenant = overrides.tenant ?? envValue('VITE_MICROSOFT_TENANT', 'common')
    return {
      provider: 'microsoft',
      clientId: overrides.clientId ?? envValue('VITE_MICROSOFT_CLIENT_ID', ''),
      redirectUri: overrides.redirectUri ?? envValue('VITE_MICROSOFT_REDIRECT_URI', DEFAULT_REDIRECT),
      tenant,
      scopes: overrides.scopes ?? [
        'openid',
        'email',
        'profile',
        'offline_access',
        'User.Read',
        'Calendars.ReadWrite'
      ],
      authorizeUrl: `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/authorize`,
      tokenUrl: `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/token`,
      revokeUrl: '',
      extraAuthParams: { response_mode: 'query' }
    }
  }
  throw new Error('OAuth is not supported for this calendar provider.')
}

export function isOAuthConfigured(provider, overrides = {}) {
  try {
    const config = oauthConfig(provider, overrides)
    return Boolean(config.clientId)
  } catch {
    return false
  }
}

function bytesToBase64Url(bytes) {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  const base64 = typeof btoa === 'function' ? btoa(binary) : Buffer.from(binary, 'binary').toString('base64')
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function randomBytes(length = 32) {
  const bytes = new Uint8Array(length)
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes)
  else for (let i = 0; i < length; i += 1) bytes[i] = Math.floor(Math.random() * 256)
  return bytes
}

export function base64UrlEncode(value) {
  const encoder = new TextEncoder()
  return bytesToBase64Url(encoder.encode(String(value)))
}

export async function codeChallengeFor(verifier) {
  const encoder = new TextEncoder()
  if (globalThis.crypto?.subtle) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', encoder.encode(verifier))
    return bytesToBase64Url(new Uint8Array(digest))
  }
  return base64UrlEncode(verifier)
}

export async function createPkcePair() {
  const codeVerifier = bytesToBase64Url(randomBytes(64))
  const codeChallenge = await codeChallengeFor(codeVerifier)
  return { codeVerifier, codeChallenge }
}

export function randomState() {
  return bytesToBase64Url(randomBytes(24))
}

export async function buildAuthorizationRequest(provider, overrides = {}) {
  const config = oauthConfig(provider, overrides)
  if (!config.clientId) throw new Error('Add the provider client id in the build configuration before connecting.')
  const { codeVerifier, codeChallenge } = await createPkcePair()
  const state = randomState()
  const params = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: 'code',
    scope: config.scopes.join(' '),
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    ...(config.extraAuthParams || {})
  })
  return {
    url: `${config.authorizeUrl}?${params.toString()}`,
    state,
    codeVerifier,
    redirectUri: config.redirectUri,
    config
  }
}

async function parseTokenResponse(response) {
  let data = null
  try {
    data = await response.json()
  } catch {
    data = null
  }
  if (!response.ok || data?.error) {
    const error = new Error(
      data?.error_description || data?.error?.message || data?.error || `Sign-in failed (${response.status}).`
    )
    error.status = Number(response.status) || 400
    error.code = data?.error?.code || data?.error || (response.status === 401 ? 'auth_expired' : 'oauth_error')
    error.retryAfter = response.headers?.get?.('Retry-After') || null
    throw error
  }
  const expiresIn = Number(data.expires_in) || 3600
  return {
    access_token: data.access_token || '',
    refresh_token: data.refresh_token || '',
    token_expires_at: new Date(Date.now() + expiresIn * 1000).toISOString(),
    scopes: data.scope || '',
    token_type: data.token_type || 'Bearer'
  }
}

async function postToken(url, body, fetchImpl = fetch) {
  const response = await fetchImpl(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams(body).toString()
  })
  return parseTokenResponse(response)
}

export async function exchangeAuthorizationCode(provider, overrides = {}, { code, codeVerifier, redirectUri } = {}, fetchImpl = fetch) {
  const config = oauthConfig(provider, overrides)
  if (!config.clientId) throw new Error('The calendar provider is not configured.')
  const body = {
    client_id: config.clientId,
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri || config.redirectUri,
    code_verifier: codeVerifier
  }
  if (config.provider === 'microsoft') body.scope = config.scopes.join(' ')
  return postToken(config.tokenUrl, body, fetchImpl)
}

export async function refreshOAuthTokens(provider, overrides = {}, refreshToken, fetchImpl = fetch) {
  const config = oauthConfig(provider, overrides)
  if (!config.clientId) throw new Error('The calendar provider is not configured.')
  if (!refreshToken) {
    const error = new Error('Authentication expired. Reconnect this calendar account.')
    error.code = 'invalid_grant'
    error.status = 401
    throw error
  }
  const body = {
    client_id: config.clientId,
    grant_type: 'refresh_token',
    refresh_token: refreshToken
  }
  if (config.provider === 'microsoft') body.scope = config.scopes.join(' ')
  return postToken(config.tokenUrl, body, fetchImpl)
}

export async function revokeOAuthToken(provider, overrides = {}, token, fetchImpl = fetch) {
  const config = oauthConfig(provider, overrides)
  if (!config.revokeUrl || !token) return false
  try {
    const response = await fetchImpl(`${config.revokeUrl}?token=${encodeURIComponent(token)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
    })
    return Boolean(response.ok)
  } catch {
    return false
  }
}

export function parseOAuthCallback(callbackUrl) {
  try {
    const url = new URL(callbackUrl)
    const error = url.searchParams.get('error')
    if (error) {
      return {
        error,
        errorDescription: url.searchParams.get('error_description') || 'Sign-in was cancelled or denied.',
        state: url.searchParams.get('state') || '',
        code: '',
        codeVerifier: ''
      }
    }
    return {
      error: '',
      errorDescription: '',
      state: url.searchParams.get('state') || '',
      code: url.searchParams.get('code') || '',
      codeVerifier: ''
    }
  } catch {
    return { error: 'invalid_callback', errorDescription: 'The sign-in callback could not be read.', state: '', code: '' }
  }
}

export { DEFAULT_REDIRECT }
