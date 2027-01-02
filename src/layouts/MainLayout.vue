<template>
  <q-layout view="hHh lpR fFf">
    <q-page-container>
      <!-- First launch / database startup -->
      <Transition name="boot">
        <LoadingScreen v-if="showLoading" />
      </Transition>

      <!-- Graceful database error -->
      <div v-if="ui.dbError" class="boot-screen">
        <div class="icon-bubble" style="width: 76px; height: 76px; border-radius: 26px; background: var(--rose); color: var(--tone-ink)">
          <Database :size="34" />
        </div>
        <p class="eyebrow">Local database</p>
        <h1 class="boot-title" style="font-size: 1.35rem">We could not open your planner</h1>
        <p class="muted" style="max-width: 320px">
          Your records were not changed. Try opening the local database again.
        </p>
        <p class="tiny" style="max-width: 320px; word-break: break-word">{{ ui.dbError }}</p>
        <button type="button" class="btn btn-primary" :disabled="retrying" @click="retry">
          <RotateCw :size="17" :class="{ spin: retrying }" />
          {{ retrying ? 'Trying again…' : 'Try again' }}
        </button>
      </div>

      <!-- PIN lock screen -->
      <AppLock v-else-if="ui.locked && settings.lock.enabled" />

      <!-- Main app -->
      <template v-else-if="ui.dbReady">
        <router-view v-slot="{ Component, route: viewRoute }">
          <transition :name="pageTransitionName" mode="out-in">
            <component :is="Component" :key="viewRoute.path" />
          </transition>
        </router-view>

        <BottomNav />

        <button
          v-if="showFab"
          type="button"
          class="fab"
          aria-label="Quick add"
          @click="openFab"
        >
          <Plus :size="27" :stroke-width="2.7" />
        </button>
      </template>

      <QuickAddSheet />
      <CommandCenter />
      <ToastHost />
      <GamificationCelebration />
    </q-page-container>
  </q-layout>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import { useRoute } from 'vue-router'
import { Capacitor } from '@capacitor/core'
import { App } from '@capacitor/app'
import { Preferences } from '@capacitor/preferences'
import { Plus, Database, RotateCw } from 'lucide-vue-next'
import LoadingScreen from 'src/components/LoadingScreen.vue'
import BottomNav from 'src/components/BottomNav.vue'
import QuickAddSheet from 'src/components/QuickAddSheet.vue'
import CommandCenter from 'src/components/CommandCenter.vue'
import ToastHost from 'src/components/ToastHost.vue'
import AppLock from 'src/components/AppLock.vue'
import GamificationCelebration from 'src/components/gamification/GamificationCelebration.vue'
import { piniaInstance } from 'src/stores'
import { useUiStore } from 'src/stores/ui'
import { useSettingsStore } from 'src/stores/settings'
import { useGamificationStore } from 'src/stores/gamification'
import { retryBootstrap } from 'src/services/startup'
import { runAutoProtection } from 'src/services/StreakProtectionService'
import { initializeCalendarServices, disposeCalendarServices } from 'src/services/calendarBootstrap'

const route = useRoute()
const ui = useUiStore()
const settings = useSettingsStore()
const gamification = useGamificationStore()
const retrying = ref(false)
const pageTransitionName = ref('page')
const journalPillOrder = ['/journal', '/journal/entries', '/journal/year-in-pixels', '/journal/mood-correlation']

function journalPillIndex(path) {
  const normalized = String(path || '').replace(/\/+$/, '') || '/'
  return journalPillOrder.indexOf(normalized)
}

watch(
  () => route.path,
  (to, from) => {
    const toIndex = journalPillIndex(to)
    const fromIndex = journalPillIndex(from)
    if (toIndex !== -1 && fromIndex !== -1 && toIndex !== fromIndex) {
      pageTransitionName.value = toIndex > fromIndex ? 'journal-next' : 'journal-prev'
    } else {
      pageTransitionName.value = 'page'
    }
  },
  { flush: 'sync' }
)

// Apply saved rewards (accent colors etc.) as soon as the database is ready,
// then run optional automatic streak protection for configured streaks.
watch(
  () => ui.dbReady,
  async ready => {
    if (!ready) return
    try {
      const raw = sessionStorage.getItem('dawn.pendingUiToast')
      if (raw) {
        sessionStorage.removeItem('dawn.pendingUiToast')
        const pending = JSON.parse(raw)
        if (pending?.message) ui.notify(pending.message, pending.type || 'success', pending.duration || 3200)
      }
    } catch {
      // The toast is optional; never block startup for it.
    }
    try {
      await gamification.refresh()
    } catch (error) {
      console.warn('[Dawn Planner] Gamification refresh skipped:', error)
    }
    try {
      await runAutoProtection()
    } catch (error) {
      console.warn('[Dawn Planner] Auto protection skipped:', error)
    }
    try {
      await initializeCalendarServices()
    } catch (error) {
      console.warn('[Dawn Planner] Calendar services skipped:', error)
    }
  },
  { immediate: true }
)

const HIDDEN_FAB_ROUTES = ['settings', 'search', 'reminders', 'achievements', 'weekly', 'reading', 'goals', 'wellness', 'finance-shopping', 'ai', 'ai-daily', 'ai-budget', 'ai-habits', 'ai-journal', 'ai-weekly', 'ai-settings']
const FAB_TYPES = {
  home: 'task',
  planner: 'task',
  habits: 'task',
  journal: 'journal',
  more: 'task',
  calendar: 'event',
  finance: 'expense',
  inbox: 'note'
}

function isEditableTarget(target) {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable
}

function onGlobalShortcut(event) {
  // Desktop shortcuts must never interrupt typing in fields or editors.
  if (isEditableTarget(event.target)) return
  const key = String(event.key || '').toLowerCase()
  const mod = event.ctrlKey || event.metaKey
  if (mod && !event.shiftKey && !event.altKey && key === 'k') {
    event.preventDefault()
    ui.toggleCommandCenter()
    return
  }
  if ((event.altKey && !mod && key === 'q') || (mod && event.shiftKey && event.code === 'Space')) {
    event.preventDefault()
    ui.openCommandCenter()
    ui.closeCommandCenter()
    const type = FAB_TYPES[String(route.name || 'home')] || 'task'
    ui.quickAdd(type)
  }
}

const BOOT_MIN_MS = 1400
const bootMinDone = ref(false)
let bootHoldTimer = null

const showFab = computed(() => {
  const name = String(route.name || '')
  return !name.startsWith('wellness') && !HIDDEN_FAB_ROUTES.includes(name)
})
const showLoading = computed(() =>
  !bootMinDone.value || ui.booting || (!ui.dbReady && !ui.dbError)
)

function openFab() {
  const type = FAB_TYPES[String(route.name || 'home')] || 'task'
  ui.quickAdd(type)
}

async function retry() {
  if (retrying.value) return
  retrying.value = true
  try {
    await retryBootstrap(piniaInstance)
  } finally {
    retrying.value = false
  }
}

const GRACE_KEY = 'lockGraceStartedAt'
const GRACE_MS = 30000

let nativeListeners = []
let layoutUnmounted = false
let wasHidden = false
let away = false
let graceTimer = null

async function readGraceStart() {
  try {
    const { value } = await Preferences.get({ key: GRACE_KEY })
    const n = Number(value)
    return Number.isFinite(n) && n > 0 ? n : 0
  } catch {
    return 0
  }
}

async function writeGraceStart(ts) {
  try {
    if (ts) await Preferences.set({ key: GRACE_KEY, value: String(ts) })
    else await Preferences.remove({ key: GRACE_KEY })
  } catch {
    // Ignore storage errors; in-memory state still works.
  }
}

function armTimer(graceStart) {
  clearTimeout(graceTimer)
  const remaining = Math.max(0, GRACE_MS - (Date.now() - graceStart))
  graceTimer = setTimeout(() => {
    if (away && !ui.locked) ui.lock()
  }, remaining)
}

async function beginGrace() {
  if (!(settings.lock.enabled && settings.lock.lockOnResume)) return
  if (ui.locked) return
  if (ui.lockStartedAt) return
  const graceStart = Date.now()
  ui.lockStartedAt = graceStart
  ui.sessionExpired = false
  away = true
  await writeGraceStart(graceStart)
  armTimer(graceStart)
}

async function endGrace() {
  clearTimeout(graceTimer)
  graceTimer = null
  away = false
  if (!ui.locked) {
    ui.lockStartedAt = 0
    ui.sessionExpired = false
    await writeGraceStart(0)
    ui.bump()
  }
}

function refreshAfterResume() {
  // iOS WKWebView can drop touch events after backgrounding; force a reflow.
  try {
    const el = document.documentElement
    const prev = el.style.display
    el.style.display = 'none'
    // eslint-disable-next-line no-unused-expressions
    el.offsetHeight
    el.style.display = prev || ''
  } catch {
    // Ignore reflow errors.
  }
  // Remove any stuck body-pin class Quasar may have left behind.
  try {
    document.body.classList.remove('q-document--pin-body')
    document.documentElement.classList.remove('q-document--pin-body')
  } catch {
    // Ignore.
  }
  window.scrollTo(0, 0)
}

function onVisibilityChange() {
  if (document.visibilityState === 'hidden') {
    wasHidden = true
    away = true
    beginGrace()
  } else if (wasHidden) {
    wasHidden = false
    away = false
    if (!ui.locked) {
      // Check elapsed in case the timer was suspended while backgrounded.
      const elapsed = ui.lockStartedAt ? Date.now() - ui.lockStartedAt : GRACE_MS
      if (elapsed >= GRACE_MS) {
        ui.lock()
      } else {
        endGrace()
      }
    }
    // Always refresh the view after returning to the foreground.
    setTimeout(refreshAfterResume, 50)
  }
}

onMounted(async () => {
  bootHoldTimer = setTimeout(() => {
    bootMinDone.value = true
  }, BOOT_MIN_MS)
  document.addEventListener('keydown', onGlobalShortcut)
  if (!Capacitor.isNativePlatform()) {
    document.addEventListener('visibilitychange', onVisibilityChange)
    return
  }
  try {
    const listeners = await Promise.all([
      App.addListener('pause', () => {
        wasHidden = true
        away = true
        beginGrace()
      }),
      App.addListener('resume', async () => {
        if (!wasHidden) return
        wasHidden = false
        away = false
        if (!ui.locked) {
          const elapsed = ui.lockStartedAt ? Date.now() - ui.lockStartedAt : GRACE_MS
          if (elapsed >= GRACE_MS) {
            ui.lock()
          } else {
            await endGrace()
          }
        }
        setTimeout(refreshAfterResume, 50)
      })
    ])
    if (layoutUnmounted) {
      for (const listener of listeners) listener.remove()
      return
    }
    nativeListeners = listeners
  } catch {
    // App state events are optional; the app still works without them.
  }
})

onBeforeUnmount(() => {
  layoutUnmounted = true
  clearTimeout(bootHoldTimer)
  clearTimeout(graceTimer)
  document.removeEventListener('visibilitychange', onVisibilityChange)
  document.removeEventListener('keydown', onGlobalShortcut)
  for (const nativeListener of nativeListeners) {
    try {
      nativeListener.remove()
    } catch {
      // Listener already removed.
    }
  }
  nativeListeners = []
  try {
    disposeCalendarServices()
  } catch {
    // Calendar listeners may already be gone.
  }
})
</script>
