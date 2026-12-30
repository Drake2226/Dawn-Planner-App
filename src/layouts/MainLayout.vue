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
        <router-view v-slot="{ Component }">
          <transition name="page" mode="out-in">
            <component :is="Component" />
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
      <ToastHost />
    </q-page-container>
  </q-layout>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { useRoute } from 'vue-router'
import { Capacitor } from '@capacitor/core'
import { App } from '@capacitor/app'
import { Plus, Database, RotateCw } from 'lucide-vue-next'
import LoadingScreen from 'src/components/LoadingScreen.vue'
import BottomNav from 'src/components/BottomNav.vue'
import QuickAddSheet from 'src/components/QuickAddSheet.vue'
import ToastHost from 'src/components/ToastHost.vue'
import AppLock from 'src/components/AppLock.vue'
import { piniaInstance } from 'src/stores'
import { useUiStore } from 'src/stores/ui'
import { useSettingsStore } from 'src/stores/settings'
import { retryBootstrap } from 'src/services/startup'

const route = useRoute()
const ui = useUiStore()
const settings = useSettingsStore()
const retrying = ref(false)

const HIDDEN_FAB_ROUTES = ['settings', 'search', 'reminders', 'achievements', 'weekly', 'reading', 'goals', 'wellness']
const FAB_TYPES = {
  home: 'task',
  planner: 'task',
  habits: 'task',
  journal: 'journal',
  more: 'task',
  calendar: 'event',
  finance: 'expense'
}

const BOOT_MIN_MS = 1400
const bootMinDone = ref(false)
let bootHoldTimer = null

const showFab = computed(() => !HIDDEN_FAB_ROUTES.includes(String(route.name || '')))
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

let nativeListeners = []
let layoutUnmounted = false
let wasHidden = false
let away = false
let graceTimer = null
const GRACE_MS = 30000

function startGrace() {
  if (!(settings.lock.enabled && settings.lock.lockOnResume)) return
  if (ui.locked) return
  if (!ui.lockStartedAt) ui.lockStartedAt = Date.now()
  ui.sessionExpired = false
  away = true
  clearTimeout(graceTimer)
  graceTimer = setTimeout(() => {
    if (away && !ui.locked) ui.lock()
  }, GRACE_MS)
}

function cancelGrace() {
  clearTimeout(graceTimer)
  graceTimer = null
  away = false
  if (!ui.locked) {
    ui.lockStartedAt = 0
    ui.sessionExpired = false
  }
}

function onVisibilityChange() {
  if (document.visibilityState === 'hidden') {
    wasHidden = true
    away = true
    startGrace()
  } else if (wasHidden) {
    wasHidden = false
    away = false
    if (!ui.locked) {
      cancelGrace()
      ui.bump()
    }
  }
}

onMounted(async () => {
  bootHoldTimer = setTimeout(() => {
    bootMinDone.value = true
  }, BOOT_MIN_MS)
  if (!Capacitor.isNativePlatform()) {
    document.addEventListener('visibilitychange', onVisibilityChange)
    return
  }
  try {
    // Use real background/foreground events. `appStateChange` also fires for
    // short system interruptions such as the Face ID sheet, which must not be
    // treated as leaving the app (it refocused the page after unlocking).
    const listeners = await Promise.all([
      App.addListener('pause', () => {
        wasHidden = true
        away = true
        startGrace()
      }),
      App.addListener('resume', () => {
        if (!wasHidden) return
        wasHidden = false
        away = false
        if (!ui.locked) {
          cancelGrace()
          ui.bump()
        }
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
  document.removeEventListener('visibilitychange', onVisibilityChange)
  for (const listener of nativeListeners) {
    try {
      listener.remove()
    } catch {
      // Listener already removed.
    }
  }
  nativeListeners = []
})
</script>
