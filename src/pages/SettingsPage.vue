<template>
  <q-page class="page">
    <PageHeader title="Settings" subtitle="Make Dawn Planner feel like yours." />

    <div class="stack">
      <!-- Profile -->
      <ClayCard tone="peach" padding="lg" class="profile-card">
        <span class="profile-blob" aria-hidden="true"></span>
        <div class="profile-top">
          <span class="avatar" aria-hidden="true">{{ profileInitial }}</span>
          <div class="grow">
            <p class="eyebrow">Your planner</p>
            <h2 class="profile-name">{{ profileName.trim() || 'Hello, friend' }}</h2>
            <p class="tiny">Private, offline, and always yours.</p>
          </div>
        </div>

        <form class="profile-form" @submit.prevent="saveProfile">
          <label class="field grow" style="margin-bottom: 0">
            <span class="field-label">Display name</span>
            <input v-model="profileName" class="field-input" type="text" maxlength="50" placeholder="What should we call you?" autocomplete="name" />
          </label>
          <button type="submit" class="btn btn-primary btn-sm" :disabled="profileSaving || profileName.trim() === settings.name">
            <LoaderCircle v-if="profileSaving" :size="16" class="spin" />
            <Save v-else :size="16" />
            Save
          </button>
        </form>

        <div class="profile-sex">
          <span class="field-label">I am</span>
          <SegmentedControl
            :model-value="settings.sex || 'unset'"
            :options="sexOptions"
            aria-label="Sex, used for cycle tracking"
            @update:model-value="updateSetting('sex', $event === 'unset' ? '' : $event)"
          />
          <p class="tiny">Cycle tracking appears in Wellness for female users. Switching never deletes logged days.</p>
        </div>
      </ClayCard>

      <!-- Appearance -->
      <div class="section-head" style="margin: 2px 2px 0">
        <h2 class="section-title">Appearance</h2>
      </div>
      <ClayCard padding="md">
        <p class="field-label" style="margin-bottom: 8px">Theme</p>
        <SegmentedControl :model-value="settings.theme" :options="themeOptions" aria-label="Theme" @update:model-value="setTheme" />

        <p class="field-label" style="margin: 14px 0 8px">Text size</p>
        <SegmentedControl :model-value="settings.textSize" :options="textSizeOptions" aria-label="Text size" @update:model-value="setTextSize" />

        <div class="divider" style="margin: 14px 0 6px"></div>

        <div class="switch-row">
          <div class="switch-copy">
            <span class="switch-title">Gamification</span>
            <span class="tiny">Earn XP, levels and badges as you use the planner.</span>
          </div>
          <button
            type="button"
            class="switch"
            role="switch"
            :aria-checked="Boolean(settings.gamification)"
            aria-label="Toggle gamification"
            @click="toggleGamification"
          ></button>
        </div>
      </ClayCard>

      <!-- Regional -->
      <div class="section-head" style="margin: 2px 2px 0">
        <h2 class="section-title">Regional & format</h2>
      </div>
      <ClayCard padding="md">
        <div class="field-row">
          <label class="field">
            <span class="field-label">Currency</span>
            <select class="field-select" :value="settings.currency" @change="updateSetting('currency', $event.target.value)">
              <option v-for="code in CURRENCY_CODES" :key="code" :value="code">{{ code }}</option>
            </select>
          </label>
          <label class="field">
            <span class="field-label">Locale</span>
            <select class="field-select" :value="settings.locale" @change="updateSetting('locale', $event.target.value)">
              <option v-for="option in localeOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
            </select>
          </label>
        </div>

        <div class="field-row">
          <label class="field">
            <span class="field-label">Date format</span>
            <select class="field-select" :value="settings.dateFormat" @change="updateSetting('dateFormat', $event.target.value)">
              <option v-for="option in dateFormatOptions" :key="option" :value="option">{{ option }}</option>
            </select>
          </label>
          <label class="field">
            <span class="field-label">Time format</span>
            <select class="field-select" :value="settings.timeFormat" @change="updateSetting('timeFormat', $event.target.value)">
              <option value="12h">12-hour</option>
              <option value="24h">24-hour</option>
            </select>
          </label>
        </div>

        <label class="field">
          <span class="field-label">Week starts on</span>
          <select class="field-select" :value="Number(settings.weekStart)" @change="updateSetting('weekStart', Number($event.target.value))">
            <option :value="0">Sunday</option>
            <option :value="1">Monday</option>
            <option :value="6">Saturday</option>
          </select>
        </label>

        <p class="form-note">
          <Info :size="16" style="flex-shrink: 0; margin-top: 1px" />
          <span>Example: {{ money(1234.5) }} on {{ date(todayISO()) }} at {{ time('14:30') }}.</span>
        </p>
      </ClayCard>

      <!-- Notifications -->
      <div class="section-head" style="margin: 2px 2px 0">
        <h2 class="section-title">Notifications</h2>
      </div>
      <ClayCard padding="md">
        <div class="switch-row">
          <div class="switch-copy">
            <span class="switch-title">Reminders</span>
            <span class="tiny">Allow task, event, habit, goal and water reminders.</span>
          </div>
          <button
            type="button"
            class="switch"
            role="switch"
            :aria-checked="Boolean(settings.notifications.enabled)"
            aria-label="Toggle notifications"
            @click="toggleNotifications"
          ></button>
        </div>
        <button type="button" class="btn btn-soft btn-sm btn-block" style="margin-top: 10px" @click="router.push('/reminders')">
          <Bell :size="16" /> Manage reminders and test delivery
        </button>
        <button type="button" class="btn btn-ghost btn-sm btn-block" style="margin-top: 8px" @click="router.push('/ai/settings')">
          <Sparkles :size="16" /> Dawn AI reminders, sharing &amp; privacy
        </button>
      </ClayCard>

      <!-- App lock -->
      <div class="section-head" style="margin: 2px 2px 0">
        <h2 class="section-title">Privacy & app lock</h2>
      </div>
      <ClayCard padding="md">
        <div class="switch-row">
          <div class="switch-copy">
            <span class="switch-title">App lock</span>
            <span class="tiny">
              {{ lockSummary }}
            </span>
          </div>
          <button
            type="button"
            class="switch"
            role="switch"
            :aria-checked="Boolean(settings.lock.enabled)"
            aria-label="Toggle app lock"
            @click="openLockSheet(settings.lock.enabled ? 'disable' : 'set')"
          ></button>
        </div>

        <div class="divider" style="margin: 10px 0 6px"></div>
        <div class="switch-row">
          <div class="switch-copy">
            <span class="switch-title">Unlock with {{ biometric.label }}</span>
            <span class="tiny">{{ biometricNote }}</span>
          </div>
          <button
            type="button"
            class="switch"
            role="switch"
            :aria-checked="Boolean(settings.lock.biometric)"
            :aria-label="`Toggle unlock with ${biometric.label}`"
            :disabled="biometricDisabled"
            @click="toggleBiometric"
          ></button>
        </div>

        <template v-if="settings.lock.enabled">
          <div class="divider" style="margin: 10px 0 6px"></div>
          <div class="switch-row">
            <div class="switch-copy">
              <span class="switch-title">Lock when leaving the app</span>
              <span class="tiny">Ask for the PIN again when you come back.</span>
            </div>
            <button
              type="button"
              class="switch"
              role="switch"
              :aria-checked="Boolean(settings.lock.lockOnResume)"
              aria-label="Toggle lock on resume"
              @click="toggleLockOnResume"
            ></button>
          </div>
          <button type="button" class="btn btn-soft btn-sm btn-block" style="margin-top: 10px" @click="openLockSheet(settings.lock.pinHash ? 'change' : 'set')">
            <KeyRound :size="16" /> {{ settings.lock.pinHash ? 'Change PIN' : 'Set PIN' }}
          </button>
        </template>

        <p class="form-note" style="margin-top: 12px; margin-bottom: 0">
          <Lock :size="16" style="flex-shrink: 0; margin-top: 1px" />
          <span>Your PIN is hashed and stored only on this device. There is no cloud account and no recovery server.</span>
        </p>
      </ClayCard>

      <!-- Calendar -->
      <div class="section-head" style="margin: 2px 2px 0">
        <h2 class="section-title">Calendar & reminders</h2>
      </div>
      <ClayCard padding="sm">
        <button type="button" class="action-row" @click="router.push({ name: 'calendar-settings' })">
          <span class="icon-bubble icon-bubble--sm" style="background: var(--sky); color: var(--tone-ink)"><CalendarDays :size="17" /></span>
          <span class="grow">
            <span class="action-title">Calendar connections & location reminders</span>
            <span class="tiny">Sync Google, Outlook or ICS calendars, manage saved places and conflict settings.</span>
          </span>
          <ChevronRight :size="17" class="muted" />
        </button>
        <button type="button" class="action-row" @click="router.push({ name: 'calendar-conflicts' })">
          <span class="icon-bubble icon-bubble--sm" style="background: var(--butter); color: var(--tone-ink)"><TriangleAlert :size="17" /></span>
          <span class="grow">
            <span class="action-title">Scheduling conflicts</span>
            <span class="tiny">Review overlaps and resolved conflict history.</span>
          </span>
          <ChevronRight :size="17" class="muted" />
        </button>
      </ClayCard>

      <!-- Data -->
      <div class="section-head" style="margin: 2px 2px 0">
        <h2 class="section-title">Your data</h2>
        <span class="tiny">{{ number(counts.total) }} records</span>
      </div>
      <ClayCard padding="sm">
        <button type="button" class="action-row" @click="backupOpen = true">
          <span class="icon-bubble icon-bubble--sm" style="background: var(--mint); color: var(--tone-ink)"><Download :size="17" /></span>
          <span class="grow">
            <span class="action-title">Create a backup</span>
            <span class="tiny">Save a full copy of your planner.</span>
          </span>
          <ChevronRight :size="17" class="muted" />
        </button>

        <button type="button" class="action-row" @click="restoreOpen = true">
          <span class="icon-bubble icon-bubble--sm" style="background: var(--sky); color: var(--tone-ink)"><Upload :size="17" /></span>
          <span class="grow">
            <span class="action-title">Restore from backup</span>
            <span class="tiny">Replace this device's records with a backup file.</span>
          </span>
          <ChevronRight :size="17" class="muted" />
        </button>

        <button type="button" class="action-row" @click="exportOpen = true">
          <span class="icon-bubble icon-bubble--sm" style="background: var(--butter); color: var(--tone-ink)"><FileDown :size="17" /></span>
          <span class="grow">
            <span class="action-title">Export one module</span>
            <span class="tiny">Share just journal, finance, tasks, reading or goals.</span>
          </span>
          <ChevronRight :size="17" class="muted" />
        </button>

        <button type="button" class="action-row action-row--danger" @click="clearSheetOpen = true">
          <span class="icon-bubble icon-bubble--sm" style="background: var(--rose); color: var(--tone-ink)"><Trash2 :size="17" /></span>
          <span class="grow">
            <span class="action-title">Clear all data</span>
            <span class="tiny">Delete every record on this device.</span>
          </span>
          <ChevronRight :size="17" class="muted" />
        </button>
      </ClayCard>

      <!-- About -->
      <div class="section-head" style="margin: 2px 2px 0">
        <h2 class="section-title">About</h2>
      </div>
      <ClayCard padding="md">
        <div class="about-row">
          <BrandMark :size="46" />
          <div class="grow">
            <p class="strong" style="font-size: 0.9rem">Dawn Planner</p>
            <p class="tiny">Version {{ APP_VERSION }} · Offline-first</p>
          </div>
          <span class="badge badge--mint">Local</span>
        </div>
        <div class="divider" style="margin: 10px 0"></div>
        <div class="about-row">
          <span class="icon-bubble icon-bubble--sm" style="background: var(--surface-muted); color: var(--text-soft)"><Database :size="17" /></span>
          <div class="grow">
            <p class="strong" style="font-size: 0.86rem">On-device storage</p>
            <p class="tiny">{{ number(counts.total) }} records in your local SQLite database.</p>
          </div>
        </div>
        <div class="divider" style="margin: 10px 0"></div>
        <div class="about-row">
          <span class="icon-bubble icon-bubble--sm" style="background: var(--surface-muted); color: var(--text-soft)"><ShieldCheck :size="17" /></span>
          <div class="grow">
            <p class="strong" style="font-size: 0.86rem">No account, no tracking</p>
            <p class="tiny">Dawn Planner works without internet, sign-in, ads or analytics.</p>
          </div>
        </div>
      </ClayCard>

      <p class="tiny" style="text-align: center; padding: 0 18px 8px">
        Made for quiet mornings and honest progress. Your data never leaves this device unless you export it.
      </p>
    </div>

    <!-- App lock sheet -->
    <ClaySheet v-model="lockSheet.open" :title="lockTitle" :subtitle="lockSubtitle">
      <form id="lock-form" novalidate @submit.prevent="submitLock">
        <label v-if="lockSheet.mode !== 'set' && settings.lock.pinHash" class="field">
          <span class="field-label">Current PIN</span>
          <input v-model="lockSheet.currentPin" class="field-input" type="password" inputmode="numeric" maxlength="6" autocomplete="current-password" />
        </label>

        <p v-if="lockSheet.mode === 'disable' && !settings.lock.pinHash" class="form-note">
          <Lock :size="16" style="flex-shrink: 0; margin-top: 1px" />
          <span>Confirm with {{ biometric.label }} to turn off app lock.</span>
        </p>

        <template v-if="lockSheet.mode !== 'disable'">
          <label class="field">
            <span class="field-label">{{ lockSheet.mode === 'change' ? 'New PIN' : 'PIN' }}</span>
            <input v-model="lockSheet.pin" class="field-input" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password" placeholder="4 to 6 digits" />
          </label>
          <label class="field">
            <span class="field-label">Confirm PIN</span>
            <input v-model="lockSheet.confirmPin" class="field-input" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password" />
          </label>
        </template>

        <p class="form-note">
          <Lock :size="16" style="flex-shrink: 0; margin-top: 1px" />
          <span>Use 4 to 6 digits you will remember. Dawn Planner cannot recover a forgotten PIN.</span>
        </p>
      </form>

      <template #footer>
        <button type="button" class="btn btn-ghost" @click="lockSheet.open = false">Cancel</button>
        <button type="submit" class="btn btn-primary" form="lock-form" :disabled="lockSheet.busy">
          <LoaderCircle v-if="lockSheet.busy" :size="17" class="spin" />
          {{ lockSheet.mode === 'disable' ? 'Turn off lock' : lockSheet.mode === 'change' ? 'Change PIN' : 'Set PIN' }}
        </button>
      </template>
    </ClaySheet>

    <!-- Backup sheet -->
    <ClaySheet v-model="backupOpen" title="Create a backup" subtitle="Keep a full copy of your planner somewhere safe.">
      <form id="backup-form" novalidate @submit.prevent="runBackup">
        <div class="count-summary">
          <span class="icon-bubble icon-bubble--sm" style="background: var(--mint); color: var(--tone-ink)"><Database :size="17" /></span>
          <div class="grow">
            <p class="strong" style="font-size: 0.88rem">{{ number(counts.total) }} records</p>
            <p class="tiny">Tasks, habits, journal, finance, reading, goals and more.</p>
          </div>
        </div>

        <label class="field">
          <span class="field-label">Passphrase (optional)</span>
          <input v-model="backupForm.passphrase" class="field-input" type="password" autocomplete="new-password" placeholder="Encrypt this backup" />
        </label>
        <label v-if="backupForm.passphrase" class="field">
          <span class="field-label">Confirm passphrase</span>
          <input v-model="backupForm.confirm" class="field-input" type="password" autocomplete="new-password" />
        </label>

        <p class="form-note">
          <ShieldCheck :size="16" style="flex-shrink: 0; margin-top: 1px" />
          <span>With a passphrase the file is encrypted with AES-GCM. Without one it is readable JSON. Either way, keep it private.</span>
        </p>
      </form>

      <template #footer>
        <button type="button" class="btn btn-ghost" @click="backupOpen = false">Cancel</button>
        <button type="submit" class="btn btn-primary" form="backup-form" :disabled="busy === 'backup'">
          <LoaderCircle v-if="busy === 'backup'" :size="17" class="spin" />
          <Download v-else :size="17" />
          Create backup
        </button>
      </template>
    </ClaySheet>

    <!-- Restore sheet -->
    <ClaySheet v-model="restoreOpen" title="Restore from backup" subtitle="This replaces the records currently on this device.">
      <form id="restore-form" novalidate @submit.prevent="runRestore">
        <button type="button" class="file-picker" @click="chooseRestoreFile">
          <span class="icon-bubble icon-bubble--sm" style="background: var(--sky); color: var(--tone-ink)"><Upload :size="17" /></span>
          <span class="grow">
            <span class="action-title">{{ restoreFile?.name || 'Choose a backup file' }}</span>
            <span class="tiny">{{ restoreFile ? (restoreEncrypted ? 'Encrypted Dawn backup' : 'Dawn backup file') : '.json or .dawnbackup' }}</span>
          </span>
          <FileDown :size="17" class="muted" />
        </button>

        <label v-if="restoreEncrypted" class="field">
          <span class="field-label">Passphrase</span>
          <input v-model="restoreForm.passphrase" class="field-input" type="password" autocomplete="off" placeholder="The passphrase used for this backup" />
        </label>

        <p class="form-note" style="background: var(--butter); color: var(--tone-ink)">
          <Info :size="16" style="flex-shrink: 0; margin-top: 1px" />
          <span>Your current records will be replaced. Create a backup first if you might want them back.</span>
        </p>
      </form>

      <template #footer>
        <button type="button" class="btn btn-ghost" @click="restoreOpen = false">Cancel</button>
        <button type="submit" class="btn btn-primary" form="restore-form" :disabled="busy === 'restore' || !restoreFile">
          <LoaderCircle v-if="busy === 'restore'" :size="17" class="spin" />
          Restore backup
        </button>
      </template>
    </ClaySheet>

    <!-- Export sheet -->
    <ClaySheet v-model="exportOpen" title="Export one module" subtitle="Share only the part of your planner you choose.">
      <form id="export-form" novalidate @submit.prevent="runExport">
        <label class="field">
          <span class="field-label">What to export</span>
          <select v-model="exportForm.module" class="field-select">
            <option v-for="item in MODULE_EXPORTS" :key="item.key" :value="item.key">{{ item.label }}</option>
          </select>
        </label>
        <p class="form-note">
          <FileDown :size="16" style="flex-shrink: 0; margin-top: 1px" />
          <span>The file uses the same backup format, so it can also be restored later.</span>
        </p>
      </form>

      <template #footer>
        <button type="button" class="btn btn-ghost" @click="exportOpen = false">Cancel</button>
        <button type="submit" class="btn btn-primary" form="export-form" :disabled="busy === 'export'">
          <LoaderCircle v-if="busy === 'export'" :size="17" class="spin" />
          <FileDown v-else :size="17" />
          Export
        </button>
      </template>
    </ClaySheet>

    <!-- Clear sheet -->
    <ClaySheet v-model="clearSheetOpen" title="Clear all data?" subtitle="This cannot be undone.">
      <div class="count-summary" style="background: var(--rose)">
        <span class="icon-bubble icon-bubble--sm" style="background: rgba(255, 255, 255, 0.55); color: var(--tone-ink)"><Trash2 :size="17" /></span>
        <div class="grow">
          <p class="strong" style="font-size: 0.88rem">{{ number(counts.total) }} records will be deleted</p>
          <p class="tiny">All settings will also be reset, including your display name and app lock.</p>
        </div>
      </div>

      <form id="clear-form" novalidate @submit.prevent="runClear">
        <label class="field">
          <span class="field-label">Type DELETE to confirm</span>
          <input v-model="clearPhrase" class="field-input" type="text" autocomplete="off" placeholder="DELETE" />
        </label>
      </form>

      <template #footer>
        <button type="button" class="btn btn-ghost" @click="clearSheetOpen = false">Cancel</button>
        <button type="submit" class="btn btn-danger" form="clear-form" :disabled="busy === 'clear' || clearPhrase.trim().toUpperCase() !== 'DELETE'">
          <LoaderCircle v-if="busy === 'clear'" :size="17" class="spin" />
          Clear everything
        </button>
      </template>
    </ClaySheet>
  </q-page>
</template>

<script setup>
import { ref, reactive, computed, onMounted, onBeforeUnmount } from 'vue'
import { useRouter } from 'vue-router'
import { Preferences } from '@capacitor/preferences'
import {
  Save, Info, Bell, Lock, KeyRound, Database, Download, Upload, FileDown, Trash2,
  ChevronRight, ShieldCheck, LoaderCircle, CalendarDays, TriangleAlert, Sparkles
} from 'lucide-vue-next'
import BrandMark from 'src/components/BrandMark.vue'
import PageHeader from 'src/components/PageHeader.vue'
import SegmentedControl from 'src/components/SegmentedControl.vue'
import ClayCard from 'src/components/ClayCard.vue'
import ClaySheet from 'src/components/ClaySheet.vue'
import { useUiStore } from 'src/stores/ui'
import { useSettingsStore } from 'src/stores/settings'
import { useFormat } from 'src/composables/useFormat'
import { todayISO } from 'src/utils/dates'
import { CURRENCY_CODES, TEXT_SIZE_OPTIONS } from 'src/utils/constants'
import { pickTextFile, saveTextFile } from 'src/utils/files'
import {
  createBackup, restoreBackup, isEncryptedBackup, clearAllUserData, countAllRecords,
  MODULE_EXPORTS, exportModuleData
} from 'src/services/BackupService'
import { enrollBiometric, getBiometricAvailability, verifyBiometric } from 'src/services/BiometricService'

const APP_VERSION = '1.0.0'
const RELOAD_TOAST_KEY = 'dawn.pendingUiToast'
const EXTRA_PREFERENCE_KEYS = [
  'lockGraceStartedAt',
  'dawn.focus.config.v1',
  'dawn.ai.gatewayToken.v1',
  'dawn.calendar.oauthPending',
  'dawn.calendar.vaultKey'
]

const router = useRouter()
const ui = useUiStore()
const settings = useSettingsStore()
const { money, date, time, number } = useFormat()

const themeOptions = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' }
]

const textSizeOptions = TEXT_SIZE_OPTIONS

const localeOptions = [
  { value: 'en-PH', label: 'English (PH)' },
  { value: 'en-US', label: 'English (US)' },
  { value: 'en-GB', label: 'English (UK)' },
  { value: 'fil-PH', label: 'Filipino' }
]

const dateFormatOptions = ['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD', 'D MMM YYYY']

const sexOptions = [
  { value: 'unset', label: 'Not set' },
  { value: 'female', label: 'Female' },
  { value: 'male', label: 'Male' }
]

const profileName = ref(settings.name)
const profileSaving = ref(false)

const counts = ref({ total: 0, counts: {} })
const busy = ref('')

const backupOpen = ref(false)
const backupForm = reactive({ passphrase: '', confirm: '' })

const restoreOpen = ref(false)
const restoreFile = ref(null)
const restoreForm = reactive({ passphrase: '' })

const exportOpen = ref(false)
const exportForm = reactive({ module: MODULE_EXPORTS[0]?.key || 'journal' })

const clearSheetOpen = ref(false)
const clearPhrase = ref('')

const lockSheet = reactive({
  open: false,
  mode: 'set',
  currentPin: '',
  pin: '',
  confirmPin: '',
  busy: false
})

const biometric = reactive({
  available: false,
  busy: false,
  kind: 'biometric',
  label: 'Biometrics',
  reason: '',
  message: ''
})

const biometricDisabled = computed(() => (
  biometric.busy || !biometric.available
))

const hasPin = computed(() => Boolean(settings.lock.pinHash))

const biometricOnly = computed(() => (
  settings.lock.enabled && settings.lock.biometric && !hasPin.value
))

const lockSummary = computed(() => {
  if (!settings.lock.enabled) return 'Require a PIN or Face ID when Dawn Planner opens.'
  if (hasPin.value) return `A ${settings.lock.pinLength}-digit PIN protects your planner.`
  return `${biometric.label} protects your planner.`
})

const biometricNote = computed(() => {
  const label = biometric.label || 'Biometrics'
  if (!biometric.available) {
    return biometric.message || 'Biometric unlock is not available on this device.'
  }
  if (biometricOnly.value) {
    return `${label} unlocks Dawn Planner. No app PIN is set.`
  }
  if (!settings.lock.enabled) {
    return `Turn on to lock Dawn Planner with ${label} only.`
  }
  if (biometric.kind === 'web') {
    return `Use this device's screen lock (face, fingerprint or PIN). Your planner PIN always works as a backup.`
  }
  return `Skip typing your PIN when ${label} is available. Your PIN always works as a backup.`
})

const profileInitial = computed(() => {
  const name = String(profileName.value || settings.name || '').trim()
  return name ? name.charAt(0).toUpperCase() : 'D'
})

const restoreEncrypted = computed(() => Boolean(restoreFile.value && isEncryptedBackup(restoreFile.value.text)))

const lockTitle = computed(() => {
  if (lockSheet.mode === 'disable') return 'Turn off app lock'
  if (lockSheet.mode === 'change') return 'Change your PIN'
  return settings.lock.enabled ? 'Set a PIN' : 'Set an app lock'
})

const lockSubtitle = computed(() => {
  if (lockSheet.mode === 'disable') {
    return hasPin.value
      ? 'Enter your current PIN to remove the lock.'
      : `Confirm with ${biometric.label} to remove the lock.`
  }
  if (lockSheet.mode === 'change') return 'Confirm your current PIN, then choose a new one.'
  return settings.lock.enabled
    ? `Choose a PIN as a backup for ${biometric.label}.`
    : 'Choose a PIN that protects your private planner.'
})

async function updateSetting(key, value) {
  try {
    await settings.update({ [key]: value })
  } catch (err) {
    ui.notify(err?.message || 'Could not save that setting.', 'error')
  }
}

async function setTheme(value) {
  await updateSetting('theme', value)
}

async function setTextSize(value) {
  await updateSetting('textSize', value)
}

async function toggleGamification() {
  await updateSetting('gamification', !settings.gamification)
}

async function refreshBiometricAvailability() {
  try {
    const info = await getBiometricAvailability()
    biometric.available = Boolean(info.available)
    biometric.kind = info.kind || 'biometric'
    biometric.label = info.label || 'Biometrics'
    biometric.reason = info.reason || ''
    biometric.message = info.message || ''
  } catch {
    biometric.available = false
    biometric.reason = 'unavailable'
    biometric.message = 'Could not check biometric unlock on this device.'
  }
}

async function toggleBiometric() {
  if (biometric.busy || !biometric.available) return
  const label = biometric.label || 'Biometrics'
  biometric.busy = true
  try {
    if (settings.lock.biometric) {
      if (!hasPin.value) {
        await settings.update({ lock: { enabled: false, biometric: false, biometricId: '' } })
        ui.notify(`${label} unlock and app lock turned off`, 'info')
      } else {
        await settings.update({ lock: { biometric: false, biometricId: '' } })
        ui.notify(`${label} unlock turned off`, 'info')
      }
    } else {
      const credentialId = await enrollBiometric()
      await settings.update({ lock: { enabled: true, biometric: true, biometricId: credentialId || '' } })
      ui.notify(`${label} unlock is on`, 'success')
    }
  } catch (err) {
    ui.notify(err?.message || 'Could not update biometric unlock.', 'error')
  } finally {
    biometric.busy = false
    await refreshBiometricAvailability()
  }
}

async function toggleNotifications() {
  await updateSetting('notifications', { enabled: !settings.notifications.enabled })
  try {
    const { syncAiReminders } = await import('src/services/ai/gatewayService')
    await syncAiReminders()
  } catch {
    // Dawn AI reminders are best-effort and never block the toggle.
  }
}

async function toggleLockOnResume() {
  try {
    await settings.update({ lock: { lockOnResume: !settings.lock.lockOnResume } })
  } catch (err) {
    ui.notify(err?.message || 'Could not update the lock setting.', 'error')
  }
}

async function saveProfile() {
  if (profileSaving.value) return
  profileSaving.value = true
  try {
    await settings.update({ name: profileName.value.trim() })
    ui.notify('Profile saved', 'success')
  } catch (err) {
    ui.notify(err?.message || 'Could not save your name.', 'error')
  } finally {
    profileSaving.value = false
  }
}

function openLockSheet(mode) {
  Object.assign(lockSheet, {
    open: true,
    mode,
    currentPin: '',
    pin: '',
    confirmPin: '',
    busy: false
  })
}

async function submitLock() {
  if (lockSheet.busy) return
  lockSheet.busy = true
  try {
    if (lockSheet.mode === 'disable') {
      if (hasPin.value) {
        await settings.disableLock(lockSheet.currentPin)
      } else {
        const result = await verifyBiometric({ credentialId: settings.lock.biometricId })
        if (!result.ok) throw new Error(result.message || 'Biometric check failed.')
        await settings.update({ lock: { enabled: false, pinHash: '', salt: '', pinLength: 0, biometric: false, biometricId: '' } })
      }
      lockSheet.open = false
      await refreshBiometricAvailability()
      ui.notify('App lock turned off', 'info')
      return
    }

    if (lockSheet.mode === 'change') {
      const valid = await settings.verifyLockPin(lockSheet.currentPin)
      if (!valid) throw new Error('That PIN is not correct.')
    }

    if (!/^\d{4,6}$/.test(lockSheet.pin)) {
      throw new Error('Use a PIN with 4 to 6 digits.')
    }
    if (lockSheet.pin !== lockSheet.confirmPin) {
      throw new Error('The PINs do not match.')
    }

    await settings.setLockPin(lockSheet.pin)
    lockSheet.open = false
    await refreshBiometricAvailability()
    ui.notify(lockSheet.mode === 'change' ? 'PIN changed' : 'App lock is on', 'success')
  } catch (err) {
    ui.notify(err?.message || 'Could not update the app lock.', 'error')
  } finally {
    lockSheet.busy = false
  }
}

async function refreshCounts() {
  try {
    counts.value = await countAllRecords()
  } catch {
    // The count is informational only.
  }
}

async function runBackup() {
  if (busy.value) return
  if (backupForm.passphrase && backupForm.passphrase !== backupForm.confirm) {
    ui.notify('The passphrases do not match.', 'error')
    return
  }
  busy.value = 'backup'
  try {
    const backup = await createBackup({ passphrase: backupForm.passphrase })
    await saveTextFile(backup.filename, backup.content)
    backupOpen.value = false
    Object.assign(backupForm, { passphrase: '', confirm: '' })
    ui.notify(
      backup.encrypted ? 'Encrypted backup created' : 'Backup created',
      'success',
      3200
    )
  } catch (err) {
    ui.notify(err?.message || 'Could not create the backup.', 'error')
  } finally {
    busy.value = ''
  }
}

async function chooseRestoreFile() {
  try {
    const file = await pickTextFile()
    if (!file) return
    restoreFile.value = file
    restoreForm.passphrase = ''
  } catch (err) {
    ui.notify(err?.message || 'Could not read that file.', 'error')
  }
}

async function reloadAfterDataChange(message, type = 'success', { preserveLockGrace = false } = {}) {
  if (preserveLockGrace && settings.lock.enabled) {
    try {
      await Preferences.set({ key: 'lockGraceStartedAt', value: String(Date.now()) })
    } catch {
      // The app still reloads if the grace timestamp cannot be saved.
    }
  }
  try {
    sessionStorage.setItem(RELOAD_TOAST_KEY, JSON.stringify({ message, type, duration: 3600 }))
  } catch {
    // A missing toast should not block the reload.
  }
  window.location.reload()
}

async function runRestore() {
  if (busy.value || !restoreFile.value) return
  busy.value = 'restore'
  try {
    const result = await restoreBackup(restoreFile.value.text, { passphrase: restoreForm.passphrase })
    restoreOpen.value = false
    restoreFile.value = null
    restoreForm.passphrase = ''
    await reloadAfterDataChange(
      `Restored ${number(result.totalRecords)} records`,
      'success',
      { preserveLockGrace: true }
    )
  } catch (err) {
    ui.notify(err?.message || 'Could not restore this backup.', 'error', 3800)
  } finally {
    busy.value = ''
  }
}

async function runExport() {
  if (busy.value) return
  busy.value = 'export'
  try {
    const data = await exportModuleData(exportForm.module)
    await saveTextFile(data.filename, data.content)
    exportOpen.value = false
    ui.notify('Export ready', 'success')
  } catch (err) {
    ui.notify(err?.message || 'Could not export this module.', 'error')
  } finally {
    busy.value = ''
  }
}

async function runClear() {
  if (busy.value || clearPhrase.value.trim().toUpperCase() !== 'DELETE') return
  busy.value = 'clear'
  try {
    await clearAllUserData()
    await settings.resetAll()
    await Promise.allSettled(EXTRA_PREFERENCE_KEYS.map(key => Preferences.remove({ key })))
    clearSheetOpen.value = false
    clearPhrase.value = ''
    profileName.value = ''
    ui.locked = false
    ui.lockStartedAt = 0
    ui.sessionExpired = false
    await reloadAfterDataChange('All records and settings cleared', 'info')
  } catch (err) {
    ui.notify(err?.message || 'Could not clear your data.', 'error')
  } finally {
    busy.value = ''
  }
}

function onVisibilityChange() {
  if (document.visibilityState === 'visible') void refreshBiometricAvailability()
}

onMounted(() => {
  void refreshCounts()
  void refreshBiometricAvailability()
  document.addEventListener('visibilitychange', onVisibilityChange)
})

onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', onVisibilityChange)
})
</script>

<style scoped>
.profile-card {
  position: relative;
  overflow: hidden;
}

.profile-blob {
  position: absolute;
  width: 170px;
  height: 170px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.34);
  top: -70px;
  right: -45px;
  pointer-events: none;
}

.profile-top {
  position: relative;
  display: flex;
  align-items: center;
  gap: 14px;
}

.avatar {
  width: 58px;
  height: 58px;
  border-radius: 20px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  background: rgba(255, 255, 255, 0.55);
  color: var(--tone-ink);
  font-size: 1.4rem;
  font-weight: 800;
  box-shadow: 4px 5px 14px rgba(169, 120, 98, 0.18);
}

.profile-name {
  font-size: 1.16rem;
  font-weight: 800;
  line-height: 1.2;
  margin-top: 2px;
  overflow-wrap: anywhere;
}

.profile-form {
  position: relative;
  display: flex;
  align-items: flex-end;
  gap: 9px;
  margin-top: 15px;
  padding-top: 13px;
  border-top: 1px solid rgba(169, 120, 98, 0.18);
}

.profile-form .btn {
  flex-shrink: 0;
  height: 44px;
}

.profile-sex {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 7px;
  margin-top: 13px;
  padding-top: 13px;
  border-top: 1px solid rgba(169, 120, 98, 0.18);
}

.action-row {
  display: flex;
  align-items: center;
  gap: 11px;
  width: 100%;
  border: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  text-align: left;
  padding: 10px 7px;
  border-radius: 16px;
  cursor: pointer;
}

.action-row:active {
  background: var(--surface-muted);
}

.action-title {
  display: block;
  font-size: 0.86rem;
  font-weight: 800;
  line-height: 1.3;
}

.action-row--danger .action-title {
  color: var(--danger-ink);
}

.about-row {
  display: flex;
  align-items: center;
  gap: 11px;
}

.count-summary {
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 12px;
  border-radius: 18px;
  background: var(--mint);
  color: var(--tone-ink);
  margin-bottom: 14px;
}

.count-summary .tiny {
  color: var(--tone-ink-soft);
}

.file-picker {
  display: flex;
  align-items: center;
  gap: 11px;
  width: 100%;
  border: 0;
  background: var(--surface-muted);
  color: var(--text);
  font: inherit;
  text-align: left;
  padding: 12px;
  border-radius: 18px;
  cursor: pointer;
  box-shadow: var(--clay-inset);
  margin-bottom: 14px;
}

.spin {
  animation: spin 0.8s linear infinite;
}
</style>
