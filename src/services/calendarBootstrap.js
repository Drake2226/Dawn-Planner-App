// Lifecycle wiring for Batch 7: notification actions, location monitoring
// restore, OAuth deep-link callbacks and online/resume calendar sync.
import { App } from '@capacitor/app'
import { Network } from '@capacitor/network'
import { piniaInstance } from 'src/stores'
import { useSettingsStore } from 'src/stores/settings'
import { useUiStore } from 'src/stores/ui'
import {
  initLocationActionHandling,
  restoreLocationMonitoring
} from 'src/services/LocationReminderService'
import {
  syncAll,
  completeOAuthCallback,
  isOnline
} from 'src/services/ExternalCalendarService'

let initialized = false
let listeners = []
let networkListener = null
let syncing = false
let pendingCallbackUrl = ''

function uiRef() {
  return useUiStore(piniaInstance)
}

function settingsRef() {
  return useSettingsStore(piniaInstance)
}

async function runAutoSync(trigger = 'auto') {
  if (syncing) return
  const settings = settingsRef()
  if (!settings.calendarSyncEnabled || !settings.calendarAutoSync) return
  if (!isOnline()) return
  syncing = true
  try {
    await syncAll({ trigger, silent: true })
  } catch (error) {
    console.warn('[Dawn Planner] Background calendar sync failed:', error)
  } finally {
    syncing = false
  }
}

async function handleOAuthUrl(url) {
  if (!url || !/code=|error=/.test(String(url))) return false
  try {
    await completeOAuthCallback(url)
    return true
  } catch (error) {
    uiRef().notify(error?.message || 'Calendar sign-in failed.', 'error', 4200)
    return true
  }
}

export async function handleOAuthReturnUrl(url) {
  if (await handleOAuthUrl(url)) return true
  return false
}

export function setPendingOAuthCallback(url) {
  pendingCallbackUrl = url || ''
}

export async function initializeCalendarServices() {
  if (initialized) return
  initialized = true
  try {
    await initLocationActionHandling()
  } catch (error) {
    console.warn('[Dawn Planner] Location notification actions unavailable:', error)
  }
  try {
    await restoreLocationMonitoring()
  } catch (error) {
    console.warn('[Dawn Planner] Location monitoring restore skipped:', error)
  }

  // Handle an OAuth redirect on web or a cold-start deep link.
  try {
    if (typeof window !== 'undefined') {
      const href = window.location.href
      if (/[?&](code|error)=/.test(href) && /state=/.test(href)) {
        await handleOAuthUrl(href)
        try {
          window.history.replaceState({}, document.title, window.location.pathname + window.location.hash)
        } catch {
          // URL cleanup is best-effort.
        }
      } else if (pendingCallbackUrl) {
        await handleOAuthUrl(pendingCallbackUrl)
        pendingCallbackUrl = ''
      }
    }
  } catch (error) {
    console.warn('[Dawn Planner] OAuth callback handling failed:', error)
  }

  // Reconnect when internet returns.
  if (typeof window !== 'undefined') {
    const onOnline = () => {
      runAutoSync('network')
    }
    window.addEventListener('online', onOnline)
    listeners.push(() => window.removeEventListener('online', onOnline))
  }
  try {
    const listener = await Network.addListener('networkStatusChange', status => {
      if (status?.connected) runAutoSync('network')
    })
    networkListener = listener
  } catch {
    networkListener = null
  }

  try {
    const appListener = await App.addListener('appStateChange', state => {
      if (!state?.isActive) return
      runAutoSync('resume')
      restoreLocationMonitoring().catch(() => {})
    })
    listeners.push(() => appListener.remove())
  } catch {
    // App state events are native-only.
  }
  try {
    const urlListener = await App.addListener('appUrlOpen', event => {
      if (event?.url) handleOAuthUrl(event.url)
    })
    listeners.push(() => urlListener.remove())
  } catch {
    // Deep-link listener is native-only.
  }

  runAutoSync('startup')
}

export async function disposeCalendarServices() {
  for (const remove of listeners) {
    try {
      remove()
    } catch {
      // ignore
    }
  }
  listeners = []
  if (networkListener?.remove) {
    try {
      await networkListener.remove()
    } catch {
      // ignore
    }
  }
  networkListener = null
  initialized = false
}
