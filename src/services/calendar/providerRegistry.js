// Resolves a provider adapter for an external calendar account. Credentials
// are read from build-time Vite env variables; ICS feeds need no credentials.
import { createGoogleProvider } from './googleProvider'
import { createMicrosoftProvider } from './microsoftProvider'
import { createIcsProvider } from './icsProvider'
import { oauthConfig } from './oauth'

export function createProviderForAccount(account, overrides = {}) {
  const provider = String(account?.provider || '').toLowerCase()
  if (provider === 'google') {
    const config = oauthConfig('google', overrides.google || {})
    return createGoogleProvider({ config, fetchImpl: overrides.fetchImpl })
  }
  if (provider === 'microsoft') {
    const config = oauthConfig('microsoft', overrides.microsoft || {})
    return createMicrosoftProvider({ config, fetchImpl: overrides.fetchImpl })
  }
  if (provider === 'ics' || provider === 'apple') {
    return createIcsProvider({ fetchImpl: overrides.fetchImpl })
  }
  throw new Error('Unsupported calendar provider.')
}

export function providerSupportsOAuth(provider) {
  return ['google', 'microsoft'].includes(String(provider || '').toLowerCase())
}
