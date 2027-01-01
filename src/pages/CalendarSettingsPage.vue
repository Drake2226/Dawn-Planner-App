<template>
  <q-page class="page">
    <PageHeader title="Calendar & reminders" subtitle="Connected calendars, conflict preferences and location-based reminders.">
      <template #actions>
        <button type="button" class="icon-btn" aria-label="Back to calendar" @click="router.push({ name: 'calendar' })">
          <CalendarDays :size="19" />
        </button>
        <button type="button" class="icon-btn" aria-label="Refresh" :disabled="integration.loading" @click="refreshAll">
          <RefreshCw :size="19" :class="{ spin: integration.loading }" />
        </button>
      </template>
    </PageHeader>

    <div v-if="integration.loading && !integration.lastLoadedAt" class="page-loading">
      <div class="boot-spinner"></div>
      <p class="tiny">Opening calendar settings…</p>
    </div>

    <template v-else>
      <p v-if="integration.error" class="form-error" role="alert">
        <CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" />
        <span>{{ integration.error }}</span>
      </p>

      <!-- Sync & scheduling preferences -->
      <h2 class="section-title">Scheduling preferences</h2>
      <ClayCard padding="md">
        <div class="switch-row">
          <div class="switch-copy">
            <span class="switch-title">Calendar synchronization</span>
            <span class="tiny">Allow syncing connected external calendars. Local calendar features keep working offline.</span>
          </div>
          <button type="button" class="switch" role="switch" :aria-checked="Boolean(settings.calendarSyncEnabled)" aria-label="Enable calendar synchronization" @click="updateSetting('calendarSyncEnabled', !settings.calendarSyncEnabled)"></button>
        </div>
        <div class="switch-row">
          <div class="switch-copy">
            <span class="switch-title">Background sync</span>
            <span class="tiny">Sync automatically on app start, resume and when internet returns.</span>
          </div>
          <button type="button" class="switch" role="switch" :aria-checked="Boolean(settings.calendarAutoSync)" aria-label="Enable automatic sync" @click="updateSetting('calendarAutoSync', !settings.calendarAutoSync)"></button>
        </div>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Transition buffer (minutes)</span>
            <input class="field-input" type="number" min="0" max="120" step="5" :value="settings.conflictBufferMinutes" @change="updateNumberSetting('conflictBufferMinutes', $event.target.value)" />
            <span class="field-hint">Warns when appointments are closer than this gap.</span>
          </label>
          <label class="field">
            <span class="field-label">Default task duration (minutes)</span>
            <input class="field-input" type="number" min="5" max="480" step="5" :value="settings.defaultTaskMinutes" @change="updateNumberSetting('defaultTaskMinutes', $event.target.value)" />
            <span class="field-hint">Used when a task has a start time but no end time.</span>
          </label>
        </div>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Working hours start</span>
            <input class="field-input" type="time" :value="settings.workingHoursStart" @change="updateSetting('workingHoursStart', $event.target.value)" />
          </label>
          <label class="field">
            <span class="field-label">Working hours end</span>
            <input class="field-input" type="time" :value="settings.workingHoursEnd" @change="updateSetting('workingHoursEnd', $event.target.value)" />
          </label>
        </div>
        <div class="field">
          <span class="field-label">Working days</span>
          <div class="chip-row wrap" role="group" aria-label="Working days">
            <button
              v-for="day in weekdayOptions"
              :key="day.value"
              type="button"
              class="chip"
              :class="{ 'chip--active': settings.workingHoursDays.includes(day.value) }"
              :aria-pressed="settings.workingHoursDays.includes(day.value)"
              @click="toggleWorkingDay(day.value)"
            >
              {{ day.label }}
            </button>
          </div>
          <span class="field-hint">Time suggestions stay inside these hours and skip non-working days.</span>
        </div>
        <button type="button" class="btn btn-soft btn-sm" style="margin-top: 8px" @click="router.push({ name: 'calendar-conflicts' })">
          <TriangleAlert :size="15" /> Open conflict dashboard
        </button>
      </ClayCard>

      <!-- Connected accounts -->
      <div class="section-head" style="margin-top: 16px">
        <h2 class="section-title">Connected calendars</h2>
        <span class="tiny">{{ integration.connectedAccounts.length }} connected</span>
      </div>
      <ClayCard padding="md">
        <p class="tiny" style="margin-bottom: 8px">
          Connect official calendar providers with OAuth 2.0. Dawn Planner never stores passwords; access tokens are encrypted on this device.
        </p>
        <div class="row wrap" style="gap: 8px; margin-bottom: 10px">
          <button type="button" class="btn btn-soft btn-sm" :disabled="connecting === 'google'" @click="connectProvider('google')">
            <LoaderCircle v-if="connecting === 'google'" :size="15" class="spin" />
            <Globe v-else :size="15" />
            Connect Google Calendar
          </button>
          <button type="button" class="btn btn-soft btn-sm" :disabled="connecting === 'microsoft'" @click="connectProvider('microsoft')">
            <LoaderCircle v-if="connecting === 'microsoft'" :size="15" class="spin" />
            <Globe v-else :size="15" />
            Connect Outlook Calendar
          </button>
        </div>
        <p v-if="oauthSetup.google && !oauthSetup.google.configured" class="form-note">
          <Info :size="15" style="flex-shrink: 0; margin-top: 1px" />
          <span>Google sign-in needs a build-time client id (<code>VITE_GOOGLE_CLIENT_ID</code>) and redirect URI (<code>VITE_GOOGLE_REDIRECT_URI</code>). See docs/calendar-setup.md.</span>
        </p>
        <p v-if="oauthSetup.microsoft && !oauthSetup.microsoft.configured" class="form-note" style="margin-top: 6px">
          <Info :size="15" style="flex-shrink: 0; margin-top: 1px" />
          <span>Outlook sign-in needs <code>VITE_MICROSOFT_CLIENT_ID</code>, <code>VITE_MICROSOFT_TENANT</code> and <code>VITE_MICROSOFT_REDIRECT_URI</code>.</span>
        </p>

        <div class="feed-form">
          <p class="field-label">Add an ICS or Apple Calendar feed (read-only)</p>
          <div class="field-row">
            <label class="field">
              <span class="field-label">Feed name</span>
              <input v-model.trim="feedForm.name" class="field-input" type="text" maxlength="120" placeholder="Family calendar" />
            </label>
            <label class="field">
              <span class="field-label">Feed type</span>
              <select v-model="feedForm.provider" class="field-select">
                <option value="ics">ICS / webcal feed</option>
                <option value="apple">Apple Calendar feed</option>
              </select>
            </label>
          </div>
          <label class="field">
            <span class="field-label">ICS feed URL</span>
            <input v-model.trim="feedForm.url" class="field-input" type="url" maxlength="500" placeholder="https://calendar.example.com/team.ics" />
            <span class="field-hint">Apple Calendar and many services publish a read-only ICS feed URL. For device calendars, export an ICS file and import it below.</span>
          </label>
          <p v-if="feedError" class="form-error" role="alert"><CircleAlert :size="15" /><span>{{ feedError }}</span></p>
          <button type="button" class="btn btn-primary btn-sm" :disabled="feedBusy || !feedForm.url" @click="addFeed">
            <LoaderCircle v-if="feedBusy" :size="15" class="spin" />
            <Link v-else :size="15" />
            Add feed
          </button>
        </div>

        <p v-if="!integration.accounts.length" class="tiny" style="margin-top: 10px">
          No external calendars connected yet. Your local Dawn Planner events still work fully offline.
        </p>

        <div v-else class="stack-sm" style="margin-top: 12px">
          <div v-for="account in integration.accounts" :key="account.id" class="account-card">
            <div class="row-between">
              <div class="grow">
                <p class="strong" style="font-size: 0.92rem">
                  {{ providerLabel(account.provider) }}
                  <span class="badge" :class="`account-badge--${account.auth_status}`">{{ accountStatusLabel(account) }}</span>
                </p>
                <p class="tiny">{{ account.display_name }}<template v-if="account.email && account.email !== account.display_name"> · {{ account.email }}</template></p>
                <p class="tiny">
                  Last sync: {{ account.last_sync_at ? formatTimestamp(account.last_sync_at, settings.dateFormat, settings.timeFormat) : 'Never' }}
                  <template v-if="account.last_success_at"> · Last success: {{ formatTimestamp(account.last_success_at, settings.dateFormat, settings.timeFormat) }}</template>
                </p>
                <p v-if="account.last_sync_error" class="tiny account-error">{{ account.last_sync_error }}</p>
              </div>
              <button
                type="button"
                class="switch"
                role="switch"
                :aria-checked="Boolean(account.sync_enabled)"
                :aria-label="`Sync ${account.display_name}`"
                @click="integration.setAccountSync(account.id, !account.sync_enabled).catch(showError)"
              ></button>
            </div>

            <div class="chip-row wrap" style="margin-top: 8px">
              <button type="button" class="btn btn-soft btn-sm" :disabled="integration.syncing" @click="syncAccount(account)">
                <LoaderCircle v-if="syncingId === account.id" :size="15" class="spin" />
                <RefreshCw v-else :size="15" />
                Sync now
              </button>
              <button v-if="account.auth_status === 'needs_reauth' || account.auth_status === 'revoked'" type="button" class="btn btn-primary btn-sm" @click="connectProvider(account.provider)">
                <ShieldAlert :size="15" /> Reconnect
              </button>
              <button type="button" class="btn btn-ghost btn-sm" @click="disconnectId = disconnectId === account.id ? null : account.id">
                Disconnect
              </button>
            </div>

            <div v-if="disconnectId === account.id" class="confirm-panel">
              <p class="tiny">Disconnect {{ account.display_name || providerLabel(account.provider) }}?</p>
              <label class="row" style="gap: 6px; align-items: center">
                <input v-model="removeImported" type="checkbox" />
                <span class="tiny">Also remove events imported from this account (otherwise they are kept as local events)</span>
              </label>
              <div class="row" style="gap: 8px; margin-top: 6px">
                <button type="button" class="btn btn-ghost btn-sm" @click="disconnectId = null">Cancel</button>
                <button type="button" class="btn btn-danger btn-sm" :disabled="disconnectingId === account.id" @click="disconnect(account)">
                  <LoaderCircle v-if="disconnectingId === account.id" :size="15" class="spin" />
                  Disconnect
                </button>
              </div>
            </div>

            <div v-if="calendarsFor(account.id).length" class="calendar-list">
              <p class="field-label" style="margin-bottom: 4px">Calendars to synchronize</p>
              <div v-for="calendar in calendarsFor(account.id)" :key="calendar.id" class="calendar-row">
                <span class="calendar-dot" :style="{ background: calendar.color || '#C9E1FA' }"></span>
                <div class="grow">
                  <p class="strong" style="font-size: 0.82rem">{{ calendar.name }}</p>
                  <p class="tiny">
                    {{ calendar.can_write ? 'Writable' : 'Read-only' }}
                    <template v-if="calendar.last_synced_at"> · Synced {{ formatTimestamp(calendar.last_synced_at, settings.dateFormat, settings.timeFormat) }}</template>
                  </p>
                </div>
                <div class="calendar-controls">
                  <label class="mini-toggle">
                    <input type="checkbox" :checked="Boolean(calendar.sync_enabled)" @change="integration.setCalendarSelection(calendar.id, { sync_enabled: $event.target.checked }).catch(showError)" />
                    <span class="tiny">Sync</span>
                  </label>
                  <label class="mini-toggle">
                    <input type="checkbox" :checked="Boolean(calendar.visible)" @change="integration.setCalendarVisibility(calendar.id, $event.target.checked).catch(showError)" />
                    <span class="tiny">Show</span>
                  </label>
                  <select
                    v-if="calendar.can_write"
                    class="field-select mini-select"
                    :value="calendar.sync_direction"
                    aria-label="Sync direction"
                    @change="integration.setCalendarSelection(calendar.id, { sync_direction: $event.target.value }).catch(showError)"
                  >
                    <option value="read">Import only</option>
                    <option value="two_way">Two-way</option>
                  </select>
                </div>
              </div>
            </div>
            <p v-else class="tiny" style="margin-top: 8px">No calendars found yet. Sync this account to discover calendars.</p>
          </div>
        </div>
      </ClayCard>

      <!-- Sync conflicts -->
      <template v-if="integration.openSyncConflicts.length">
        <h2 class="section-title" style="margin-top: 16px">Sync conflicts</h2>
        <ClayCard padding="md">
          <p class="tiny" style="margin-bottom: 8px">These events changed both in Dawn Planner and in the external calendar. Nothing has been overwritten.</p>
          <div class="stack-sm">
            <div v-for="conflict in integration.openSyncConflicts" :key="conflict.id" class="conflict-mini">
              <p class="strong" style="font-size: 0.84rem">{{ conflict.external_event_id }}</p>
              <p class="tiny">Local: {{ snapshotTitle(conflict.local_snapshot) }} · External: {{ snapshotTitle(conflict.remote_snapshot) }}</p>
              <div class="row" style="gap: 8px; margin-top: 6px">
                <button type="button" class="btn btn-soft btn-sm" @click="resolveConflict(conflict, 'local')">Keep local</button>
                <button type="button" class="btn btn-soft btn-sm" @click="resolveConflict(conflict, 'remote')">Keep external</button>
              </div>
            </div>
          </div>
        </ClayCard>
      </template>

      <!-- Sync history -->
      <ClayCard v-if="integration.history.length" padding="md" style="margin-top: 12px">
        <p class="eyebrow">Recent synchronization</p>
        <div class="stack-sm" style="margin-top: 6px">
          <div v-for="entry in integration.history.slice(0, 8)" :key="entry.id" class="history-row">
            <span class="row" style="gap: 6px; flex-wrap: wrap">
              <span class="badge" :class="`sync-status--${entry.status}`">{{ entry.status }}</span>
              <span class="tiny">{{ formatTimestamp(entry.started_at, settings.dateFormat, settings.timeFormat) }} · {{ entry.trigger }}</span>
            </span>
            <span class="tiny">
              {{ entry.imported_count }} imported · {{ entry.updated_count }} updated · {{ entry.exported_count }} exported · {{ entry.deleted_count }} removed<template v-if="entry.conflicts_count"> · {{ entry.conflicts_count }} conflicts</template>
            </span>
            <span v-if="entry.error_message" class="tiny account-error">{{ entry.error_message }}</span>
          </div>
        </div>
      </ClayCard>

      <!-- ICS import / export -->
      <h2 class="section-title" style="margin-top: 16px">Import & export ICS</h2>
      <ClayCard padding="md">
        <div class="row-between" style="margin-bottom: 8px">
          <div class="grow">
            <p class="strong" style="font-size: 0.88rem">Import an ICS file</p>
            <p class="tiny">Works offline. Duplicate files update matching events by UID instead of creating copies.</p>
          </div>
          <button type="button" class="btn btn-soft btn-sm" :disabled="importing" @click="importIcs">
            <LoaderCircle v-if="importing" :size="15" class="spin" />
            <Upload v-else :size="15" />
            Choose .ics
          </button>
        </div>
        <p v-if="importMessage" class="form-note"><Info :size="15" style="flex-shrink: 0; margin-top: 1px" /><span>{{ importMessage }}</span></p>
        <div class="field-row" style="margin-top: 10px">
          <label class="field">
            <span class="field-label">Export from</span>
            <input v-model="exportForm.from" class="field-input" type="date" />
          </label>
          <label class="field">
            <span class="field-label">Export to</span>
            <input v-model="exportForm.to" class="field-input" type="date" />
          </label>
        </div>
        <div class="switch-row">
          <div class="switch-copy">
            <span class="switch-title">Include external events in export</span>
            <span class="tiny">Exports read-only copies of synced events as well as your local events.</span>
          </div>
          <button type="button" class="switch" role="switch" :aria-checked="exportForm.includeExternal" aria-label="Include external events" @click="exportForm.includeExternal = !exportForm.includeExternal"></button>
        </div>
        <button type="button" class="btn btn-primary btn-sm" style="margin-top: 8px" :disabled="exporting" @click="exportIcs">
          <LoaderCircle v-if="exporting" :size="15" class="spin" />
          <Download v-else :size="15" />
          Export ICS
        </button>
      </ClayCard>

      <!-- Location reminders -->
      <div class="section-head" style="margin-top: 16px">
        <h2 class="section-title">Location reminders</h2>
        <button type="button" class="btn btn-soft btn-sm" @click="openReminderEditor(null)">
          <Plus :size="15" /> Add reminder
        </button>
      </div>
      <ClayCard padding="md">
        <p v-if="store.permission.background?.message" class="form-note">
          <Info :size="15" style="flex-shrink: 0; margin-top: 1px" />
          <span>{{ store.permission.background.message }}</span>
        </p>
        <p class="tiny" style="margin-top: 6px">
          Location permission: <strong>{{ permissionLabel }}</strong>
          <template v-if="store.monitoring"> · monitoring is active while the app is open</template>
        </p>
        <div class="chip-row wrap" style="margin-top: 8px">
          <button v-if="!store.permission.granted" type="button" class="btn btn-soft btn-sm" @click="requestPermission">
            <LocateFixed :size="15" /> Allow location
          </button>
          <button v-if="!store.monitoring" type="button" class="btn btn-soft btn-sm" :disabled="!store.enabledReminders.length" @click="startMonitoring">
            <Navigation :size="15" /> Start monitoring
          </button>
          <button v-else type="button" class="btn btn-ghost btn-sm" @click="store.stopMonitoring()">Stop monitoring</button>
          <button type="button" class="btn btn-soft btn-sm" :disabled="store.checking || !store.enabledReminders.length" @click="checkLocationNow">
            <LoaderCircle v-if="store.checking" :size="15" class="spin" />
            <LocateFixed v-else :size="15" />
            Check now
          </button>
        </div>
        <p v-if="locationError" class="form-error" role="alert" style="margin-top: 8px"><CircleAlert :size="15" /><span>{{ locationError }}</span></p>
        <p v-if="store.monitoringError" class="form-note" style="margin-top: 8px"><Info :size="15" style="flex-shrink: 0; margin-top: 1px" /><span>{{ store.monitoringError }}</span></p>

        <div class="switch-row" style="margin-top: 10px">
          <div class="switch-copy">
            <span class="switch-title">Location reminder notifications</span>
            <span class="tiny">Uses the existing notification settings for location alerts.</span>
          </div>
          <button type="button" class="switch" role="switch" :aria-checked="Boolean(settings.locationRemindersEnabled)" aria-label="Location notifications" @click="updateSetting('locationRemindersEnabled', !settings.locationRemindersEnabled)"></button>
        </div>

        <div v-if="store.loading && !store.reminders.length" class="row tiny" style="margin-top: 10px"><LoaderCircle :size="15" class="spin" /> Loading reminders…</div>
        <p v-else-if="!store.reminders.length" class="tiny" style="margin-top: 10px">
          No location reminders yet. Add one for arriving at the supermarket, leaving work or being near the gym.
        </p>
        <div v-else class="stack-sm" style="margin-top: 10px">
          <div v-for="reminder in store.reminders" :key="reminder.id" class="reminder-row">
            <div class="grow">
              <p class="strong" style="font-size: 0.86rem">{{ reminder.title }}</p>
              <p class="tiny">
                <MapPin :size="12" style="vertical-align: -1px" />
                {{ triggerLabel(reminder.trigger_type) }} {{ reminder.location_name || reminder.address || `${Number(reminder.latitude).toFixed(3)}, ${Number(reminder.longitude).toFixed(3)}` }} · {{ reminder.radius_m }} m
              </p>
              <p class="tiny">
                Linked: {{ linkedLabel(reminder) }} · cooldown {{ Math.round((Number(reminder.cooldown_seconds) || 0) / 60) }} min
              </p>
            </div>
            <div class="row" style="gap: 4px; align-items: center">
              <button type="button" class="switch" role="switch" :aria-checked="Boolean(Number(reminder.enabled))" :aria-label="`Enable ${reminder.title}`" @click="store.toggleReminder(reminder.id, !Number(reminder.enabled)).catch(showError)"></button>
              <button type="button" class="icon-btn icon-btn--sm" aria-label="Edit reminder" @click="openReminderEditor(reminder)"><Pencil :size="15" /></button>
              <button type="button" class="icon-btn icon-btn--sm icon-btn--danger" aria-label="Delete reminder" @click="removeReminder(reminder)"><Trash2 :size="15" /></button>
            </div>
          </div>
        </div>
      </ClayCard>

      <ClayCard padding="md" style="margin-top: 12px">
        <SavedLocationsPanel />
      </ClayCard>
    </template>

    <LocationReminderEditorSheet
      v-model="reminderEditorOpen"
      :reminder="editingReminder"
      @saved="onReminderSaved"
    />
  </q-page>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import {
  CalendarDays, CircleAlert, Download, Globe, Info, Link, LoaderCircle, LocateFixed, MapPin,
  Navigation, Pencil, Plus, RefreshCw, ShieldAlert, Trash2, TriangleAlert, Upload
} from 'lucide-vue-next'
import PageHeader from 'src/components/PageHeader.vue'
import ClayCard from 'src/components/ClayCard.vue'
import LocationReminderEditorSheet from 'src/components/calendar/LocationReminderEditorSheet.vue'
import SavedLocationsPanel from 'src/components/calendar/SavedLocationsPanel.vue'
import { useCalendarIntegrationStore } from 'src/stores/calendarIntegration'
import { useLocationRemindersStore } from 'src/stores/locationReminders'
import { useSettingsStore } from 'src/stores/settings'
import { useUiStore } from 'src/stores/ui'
import {
  getOAuthSetup,
  importIcsFileText,
  exportEventsToIcs
} from 'src/services/ExternalCalendarService'
import { pickTextFile } from 'src/utils/files'
import { addDays, formatTimestamp, todayISO } from 'src/utils/dates'

const router = useRouter()
const integration = useCalendarIntegrationStore()
const store = useLocationRemindersStore()
const settings = useSettingsStore()
const ui = useUiStore()

const weekdayOptions = [
  { value: 1, label: 'Mon' },
  { value: 2, label: 'Tue' },
  { value: 3, label: 'Wed' },
  { value: 4, label: 'Thu' },
  { value: 5, label: 'Fri' },
  { value: 6, label: 'Sat' },
  { value: 0, label: 'Sun' }
]

const oauthSetup = reactive({ google: null, microsoft: null })
const connecting = ref('')
const feedForm = reactive({ name: '', url: '', provider: 'ics' })
const feedBusy = ref(false)
const feedError = ref('')
const disconnectId = ref(null)
const disconnectingId = ref(null)
const removeImported = ref(false)
const syncingId = ref(null)
const importing = ref(false)
const importMessage = ref('')
const exporting = ref(false)
const exportForm = reactive({ from: todayISO(), to: addDays(todayISO(), 30), includeExternal: false })
const reminderEditorOpen = ref(false)
const editingReminder = ref(null)
const locationError = ref('')

const permissionLabel = computed(() => {
  const status = store.permission.status
  if (store.permission.granted || status === 'granted') return 'Allowed'
  if (status === 'denied') return 'Denied — enable in system settings'
  return 'Not requested yet'
})

function providerLabel(provider) {
  if (provider === 'google') return 'Google Calendar'
  if (provider === 'microsoft') return 'Microsoft Outlook'
  if (provider === 'apple') return 'Apple Calendar feed'
  if (provider === 'ics') return 'ICS calendar feed'
  return provider || 'Calendar'
}

function accountStatusLabel(account) {
  if (!Number(account.sync_enabled)) return 'Sync paused'
  if (account.auth_status === 'needs_reauth') return 'Reconnect needed'
  if (account.auth_status === 'revoked') return 'Access revoked'
  if (account.auth_status === 'disconnected') return 'Disconnected'
  if (account.last_sync_status === 'error') return 'Sync error'
  if (account.last_sync_status === 'offline') return 'Offline'
  if (account.last_sync_status === 'success') return 'Connected'
  return 'Connected'
}

function calendarsFor(accountId) {
  return integration.calendars.filter(calendar => Number(calendar.account_id) === Number(accountId))
}

function snapshotTitle(snapshot) {
  try {
    const data = typeof snapshot === 'string' ? JSON.parse(snapshot) : snapshot
    if (data?.deleted) return 'Deleted in external calendar'
    return data?.title || 'Untitled'
  } catch {
    return 'Changed'
  }
}

function triggerLabel(trigger) {
  if (trigger === 'depart') return 'When leaving'
  if (trigger === 'nearby') return 'When near'
  return 'When arriving at'
}

function linkedLabel(reminder) {
  if (!reminder.linked_type) return 'None'
  if (reminder.linked_type === 'event') return `Event #${reminder.linked_id}`
  if (reminder.linked_type === 'task') return `Task #${reminder.linked_id}`
  if (reminder.linked_type === 'reminder') return `Reminder #${reminder.linked_id}`
  return reminder.linked_type
}

function showError(error) {
  ui.notify(error?.message || 'Something went wrong.', 'error', 3600)
}

async function refreshAll() {
  await Promise.allSettled([
    integration.refresh(),
    store.refresh(),
    loadOAuthSetup()
  ])
}

async function loadOAuthSetup() {
  oauthSetup.google = await getOAuthSetup('google')
  oauthSetup.microsoft = await getOAuthSetup('microsoft')
}

async function updateSetting(key, value) {
  try {
    await settings.update({ [key]: value })
    if (key === 'locationRemindersEnabled' && value === false) store.stopMonitoring()
  } catch (error) {
    showError(error)
  }
}

async function updateNumberSetting(key, raw) {
  const number = Number(raw)
  if (!Number.isFinite(number)) return
  await updateSetting(key, number)
}

async function toggleWorkingDay(day) {
  const current = Array.isArray(settings.workingHoursDays) ? settings.workingHoursDays : []
  const next = current.includes(day) ? current.filter(value => value !== day) : [...current, day]
  if (!next.length) {
    ui.notify('Keep at least one working day.', 'info')
    return
  }
  await updateSetting('workingHoursDays', next)
}

async function connectProvider(provider) {
  if (!['google', 'microsoft'].includes(provider)) {
    ui.notify('Use an ICS or Apple feed for this provider.', 'info')
    return
  }
  connecting.value = provider
  try {
    await integration.beginConnect(provider)
  } catch (error) {
    showError(error)
  } finally {
    connecting.value = ''
  }
}

async function addFeed() {
  feedError.value = ''
  if (!/^https?:\/\//i.test(feedForm.url.trim())) {
    feedError.value = 'Enter a valid ICS feed URL starting with http:// or https://.'
    return
  }
  feedBusy.value = true
  try {
    await integration.connectFeed({ name: feedForm.name, url: feedForm.url, provider: feedForm.provider })
    feedForm.name = ''
    feedForm.url = ''
    await store.refresh()
  } catch (error) {
    feedError.value = error?.message || 'The feed could not be added.'
  } finally {
    feedBusy.value = false
  }
}

async function syncAccount(account) {
  syncingId.value = account.id
  try {
    await integration.syncAccount(account.id, { trigger: 'manual' })
  } catch (error) {
    showError(error)
  } finally {
    syncingId.value = null
  }
}

async function disconnect(account) {
  disconnectingId.value = account.id
  try {
    await integration.disconnect(account.id, { removeImported: removeImported.value })
    disconnectId.value = null
    removeImported.value = false
  } catch (error) {
    showError(error)
  } finally {
    disconnectingId.value = null
  }
}

async function resolveConflict(conflict, choice) {
  try {
    await integration.resolveConflict(conflict.id, choice)
  } catch (error) {
    showError(error)
  }
}

async function importIcs() {
  importMessage.value = ''
  importing.value = true
  try {
    const file = await pickTextFile('.ics,text/calendar')
    if (!file) return
    const result = await importIcsFileText(file.text)
    importMessage.value = `${file.name}: imported ${result.created} new event${result.created === 1 ? '' : 's'}${result.updated ? ` and updated ${result.updated}` : ''}.`
    await integration.refresh()
  } catch (error) {
    importMessage.value = error?.message || 'The ICS file could not be imported.'
  } finally {
    importing.value = false
  }
}

async function exportIcs() {
  exporting.value = true
  try {
    await exportEventsToIcs({
      rangeStart: exportForm.from || null,
      rangeEnd: exportForm.to || null,
      includeExternal: exportForm.includeExternal
    })
  } catch (error) {
    ui.notify(error?.message || 'The calendar could not be exported.', 'error', 3600)
  } finally {
    exporting.value = false
  }
}

async function requestPermission() {
  locationError.value = ''
  try {
    const result = await store.startMonitoring({ requestPermission: true })
    if (!result.monitoring && result.error) locationError.value = result.error
  } catch (error) {
    locationError.value = error?.message || 'Location permission could not be requested.'
  }
}

async function startMonitoring() {
  locationError.value = ''
  try {
    const result = await store.startMonitoring({ requestPermission: true })
    if (!result.monitoring) locationError.value = result.error || 'Monitoring could not start.'
  } catch (error) {
    locationError.value = error?.message || 'Monitoring could not start.'
  }
}

async function checkLocationNow() {
  locationError.value = ''
  try {
    const result = await store.checkNow()
    if (!result.triggered.length) ui.notify('Checked your location — no reminders triggered.', 'info')
    else ui.notify(`${result.triggered.length} location reminder${result.triggered.length === 1 ? '' : 's'} triggered`)
  } catch (error) {
    locationError.value = error?.message || 'Your location could not be checked.'
  }
}

function openReminderEditor(reminder) {
  editingReminder.value = reminder || null
  reminderEditorOpen.value = true
}

async function onReminderSaved() {
  await store.refresh()
  if (store.permission.granted) store.startMonitoring({ requestPermission: false }).catch(() => {})
}

async function removeReminder(reminder) {
  try {
    await store.removeReminder(reminder.id)
    ui.notify('Location reminder removed', 'info')
  } catch (error) {
    showError(error)
  }
}

onMounted(() => {
  refreshAll()
})
</script>

<style scoped>
.feed-form {
  margin-top: 12px;
  border-radius: 16px;
  background: var(--surface-muted);
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.account-card {
  border-radius: 18px;
  background: var(--surface-muted);
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.account-badge--connected {
  background: rgba(111, 152, 123, 0.18);
  color: var(--success, #557c61);
}

.account-badge--needs_reauth,
.account-badge--revoked {
  background: rgba(224, 122, 122, 0.2);
  color: var(--danger, #b54848);
}

.account-error {
  color: var(--danger, #b54848);
}

.confirm-panel {
  border-radius: 14px;
  background: var(--surface-strong);
  padding: 10px;
  margin-top: 8px;
}

.calendar-list {
  margin-top: 10px;
  border-top: 1px solid rgba(0, 0, 0, 0.06);
  padding-top: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.calendar-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
}

.calendar-dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  margin-top: 5px;
  flex-shrink: 0;
}

.calendar-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  justify-content: flex-end;
}

.mini-toggle {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
}

.mini-select {
  min-height: 32px;
  padding: 4px 8px;
  font-size: 0.72rem;
  width: auto;
}

.conflict-mini,
.reminder-row {
  border-radius: 14px;
  background: var(--surface-muted);
  padding: 10px;
  display: flex;
  gap: 8px;
  align-items: flex-start;
  justify-content: space-between;
}

.conflict-mini {
  flex-direction: column;
}

.history-row {
  display: flex;
  flex-direction: column;
  gap: 2px;
  border-bottom: 1px solid rgba(0, 0, 0, 0.05);
  padding-bottom: 6px;
}

.sync-status--success {
  background: rgba(111, 152, 123, 0.18);
  color: var(--success, #557c61);
}

.sync-status--partial {
  background: rgba(226, 174, 74, 0.2);
  color: var(--warning);
}

.sync-status--error {
  background: rgba(224, 122, 122, 0.2);
  color: var(--danger, #b54848);
}

.spin {
  animation: spin 0.8s linear infinite;
}
</style>
