<template>
  <q-page class="page">
    <PageHeader title="Reminders" subtitle="Gentle nudges, kept on your device.">
      <template #actions>
        <button type="button" class="icon-btn icon-btn--primary" aria-label="Create a reminder" @click="openReminderSheet">
          <Plus :size="21" />
        </button>
      </template>
    </PageHeader>

    <div class="stack">
      <!-- Summary -->
      <div class="stat-grid">
        <StatTile label="Reminders" :value="reminders.length" :icon="Bell" icon-bg="var(--lavender)" />
        <StatTile label="Active" :value="enabledCount" :icon="BellRing" icon-bg="var(--mint)" />
        <StatTile label="Repeating" :value="dailyCount" :icon="Repeat" icon-bg="var(--butter)" />
        <StatTile label="Next up" :value="nextLabel" :icon="Clock" icon-bg="var(--sky)" />
      </div>

      <!-- Permission banner -->
      <ClayCard v-if="permissionChecked && !permissionGranted" tone="butter" padding="md">
        <div class="row-start">
          <span class="icon-bubble icon-bubble--sm" style="background: rgba(255, 255, 255, 0.55); color: var(--tone-ink)">
            <BellOff :size="19" />
          </span>
          <div class="grow">
            <p class="strong" style="font-size: 0.92rem">Notifications are off</p>
            <p class="tiny" style="margin-top: 3px">
              Allow notifications so Dawn Planner can nudge you at the right moment. Your reminders still stay listed here without it.
            </p>
          </div>
        </div>
        <button type="button" class="btn btn-primary btn-sm btn-block" style="margin-top: 11px" :disabled="requestingPermission" @click="requestPermission">
          <LoaderCircle v-if="requestingPermission" :size="16" class="spin" />
          <Bell v-else :size="16" />
          {{ requestingPermission ? 'Asking…' : 'Enable notifications' }}
        </button>
      </ClayCard>

      <!-- Preferences -->
      <ClayCard padding="md">
        <div class="section-head" style="margin: 0 0 4px">
          <h2 class="section-title">Reminder preferences</h2>
          <span class="tiny">{{ settings.notifications.enabled ? 'On' : 'Paused' }}</span>
        </div>

        <div class="switch-row">
          <div class="switch-copy">
            <span class="switch-title">All reminders</span>
            <span class="tiny">Turn every reminder on or off without deleting them.</span>
          </div>
          <button
            type="button"
            class="switch"
            role="switch"
            :aria-checked="Boolean(settings.notifications.enabled)"
            aria-label="Toggle all reminders"
            :disabled="masterBusy"
            @click="toggleMaster"
          ></button>
        </div>

        <div class="divider" style="margin: 8px 0"></div>

        <div v-for="item in notificationModules" :key="item.key" class="module-row">
          <span class="icon-bubble icon-bubble--sm" :style="{ background: item.bg, color: 'var(--tone-ink)' }">
            <component :is="item.icon" :size="17" />
          </span>
          <div class="grow">
            <p class="module-title">{{ item.label }}</p>
            <p class="tiny">{{ item.hint }}</p>
          </div>
          <button
            type="button"
            class="switch"
            role="switch"
            :aria-checked="settings.notifications[item.key] !== false"
            :aria-label="`Toggle ${item.label} reminders`"
            :disabled="!settings.notifications.enabled"
            @click="toggleModule(item.key)"
          ></button>
        </div>

        <label v-if="settings.notifications.water !== false" class="field" style="margin-top: 12px">
          <span class="field-label">Daily water reminder time</span>
          <input :value="settings.waterReminderTime" class="field-input" type="time" @change="updateWaterTime($event.target.value)" />
        </label>

        <button type="button" class="btn btn-soft btn-sm btn-block" style="margin-top: 12px" :disabled="testing" @click="sendTest">
          <LoaderCircle v-if="testing" :size="16" class="spin" />
          <Send v-else :size="16" />
          {{ testing ? 'Sending…' : 'Send a test notification' }}
        </button>
      </ClayCard>

      <!-- List -->
      <div class="section-head" style="margin: 2px 2px 0">
        <h2 class="section-title">Scheduled reminders</h2>
        <span class="tiny">{{ enabledCount }} active</span>
      </div>

      <div v-if="loading && !loaded" class="page-loading">
        <div class="boot-spinner"></div>
        <p class="tiny">Gathering your reminders…</p>
      </div>

      <template v-else>
        <div v-if="reminders.length" class="stack-sm">
          <ClayCard v-for="row in reminders" :key="row.id" padding="md" :class="{ 'is-disabled': !Number(row.enabled) }">
            <div class="reminder-head">
              <span class="icon-bubble icon-bubble--sm" :style="{ background: moduleMeta(row.module).bg, color: 'var(--tone-ink)' }">
                <component :is="moduleMeta(row.module).icon" :size="18" />
              </span>
              <div class="grow">
                <p class="reminder-title">{{ row.title }}</p>
                <p v-if="row.body" class="reminder-body clamp-2">{{ row.body }}</p>
              </div>
              <button
                type="button"
                class="switch"
                role="switch"
                :aria-checked="Boolean(Number(row.enabled))"
                :aria-label="`Toggle ${row.title}`"
                :disabled="toggleBusy === row.id"
                @click="toggleReminder(row)"
              ></button>
            </div>

            <div class="reminder-foot">
              <span class="badge" :class="moduleMeta(row.module).badge">{{ moduleMeta(row.module).label }}</span>
              <span class="reminder-when">
                <Repeat v-if="isRepeating(row)" :size="13" />
                <CalendarDays v-else :size="13" />
                {{ scheduleLabel(row) }}
              </span>
              <span class="grow"></span>
              <button type="button" class="icon-btn icon-btn--sm icon-btn--danger" :aria-label="`Delete ${row.title}`" @click="askDelete(row)">
                <Trash2 :size="16" />
              </button>
            </div>
          </ClayCard>
        </div>

        <ClayCard v-else padding="lg">
          <EmptyState
            :icon="BellOff"
            title="No reminders yet"
            text="Add a custom nudge for anything you want to remember, or turn on a reminder type above and it will appear here."
            action-label="Create a reminder"
            @action="openReminderSheet"
          />
        </ClayCard>
      </template>

      <p class="tiny" style="text-align: center; padding: 0 14px">
        Reminders are stored locally and scheduled on this device. Some phones limit background notifications while battery saver is on.
      </p>
    </div>

    <!-- New reminder sheet -->
    <ClaySheet v-model="reminderOpen" title="New reminder" subtitle="Pick a moment and Dawn will nudge you.">
      <form id="reminder-form" novalidate @submit.prevent="saveReminder">
        <label class="field">
          <span class="field-label">Title</span>
          <input v-model.trim="reminderForm.title" class="field-input" type="text" maxlength="90" placeholder="What should Dawn remind you about?" autocomplete="off" />
        </label>

        <label class="field">
          <span class="field-label">Note (optional)</span>
          <input v-model.trim="reminderForm.body" class="field-input" type="text" maxlength="160" placeholder="A little extra detail" autocomplete="off" />
        </label>

        <div class="field-row">
          <label class="field">
            <span class="field-label">Date</span>
            <input v-model="reminderForm.date" class="field-input" type="date" />
          </label>
          <label class="field">
            <span class="field-label">Time</span>
            <input v-model="reminderForm.time" class="field-input" type="time" />
          </label>
        </div>

        <label class="field">
          <span class="field-label">Repeat</span>
          <select v-model="reminderForm.repeat" class="field-select">
            <option value="none">One time only</option>
            <option value="daily">Every day</option>
          </select>
        </label>

        <p class="form-note">
          <Bell :size="16" style="flex-shrink: 0; margin-top: 1px" />
          <span>A one-time reminder must be in the future. Repeating reminders fire every day at the chosen time.</span>
        </p>
      </form>

      <template #footer>
        <button type="button" class="btn btn-ghost" @click="reminderOpen = false">Cancel</button>
        <button type="submit" class="btn btn-primary" form="reminder-form" :disabled="saving">
          <LoaderCircle v-if="saving" :size="17" class="spin" />
          Schedule reminder
        </button>
      </template>
    </ClaySheet>

    <!-- Confirm delete -->
    <ClaySheet v-model="confirmState.open" :title="confirmState.title" subtitle="The reminder will stop on this device.">
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="confirmState.open = false">Cancel</button>
        <button type="button" class="btn btn-danger" :disabled="confirmBusy" @click="runDelete">
          <LoaderCircle v-if="confirmBusy" :size="17" class="spin" />
          Delete reminder
        </button>
      </template>
    </ClaySheet>
  </q-page>
</template>

<script setup>
import { ref, reactive, computed, onMounted, watch } from 'vue'
import {
  Plus, Bell, BellOff, BellRing, Repeat, Clock, Send, LoaderCircle, Trash2, CalendarDays,
  ListTodo, CalendarClock, Sprout, Target, Droplets, Sparkles, Heart, Utensils, Pill
} from 'lucide-vue-next'
import PageHeader from 'src/components/PageHeader.vue'
import ClayCard from 'src/components/ClayCard.vue'
import ClaySheet from 'src/components/ClaySheet.vue'
import StatTile from 'src/components/StatTile.vue'
import EmptyState from 'src/components/EmptyState.vue'
import { useUiStore } from 'src/stores/ui'
import { useSettingsStore } from 'src/stores/settings'
import { useFormat } from 'src/composables/useFormat'
import { parseLocalDateTime, todayISO } from 'src/utils/dates'
import { WEEKDAYS_SHORT } from 'src/utils/constants'
import { listNotifications } from 'src/database/repositories/notificationRepository'
import {
  checkNotificationPermission, testNotification, scheduleNotification, scheduleWaterReminder,
  enableRecord, disableRecord, cancelRecordById, cancelModule, nextNotificationOccurrence
} from 'src/services/NotificationService'
import { saveReminderConfig } from 'src/services/GratitudeService'

const ui = useUiStore()
const settings = useSettingsStore()
const { date, time } = useFormat()

const notificationModules = [
  { key: 'task', label: 'Tasks', hint: 'Due dates and reminders', icon: ListTodo, bg: 'var(--peach)', badge: 'badge--peach' },
  { key: 'event', label: 'Events', hint: 'Calendar appointments', icon: CalendarClock, bg: 'var(--sky)', badge: 'badge--sky' },
  { key: 'habit', label: 'Habits', hint: 'Your daily rituals', icon: Sprout, bg: 'var(--mint)', badge: 'badge--mint' },
  { key: 'goal', label: 'Goals', hint: 'Milestones and targets', icon: Target, bg: 'var(--butter)', badge: 'badge--butter' },
  { key: 'water', label: 'Water', hint: 'Hydration nudge', icon: Droplets, bg: 'var(--sky)', badge: 'badge--sky' },
  { key: 'gratitude', label: 'Gratitude', hint: 'Daily gratitude nudge', icon: Heart, bg: 'var(--rose)', badge: 'badge--rose' },
  { key: 'meal', label: 'Meals', hint: 'Planned meal reminders', icon: Utensils, bg: 'var(--mint)', badge: 'badge--mint' },
  { key: 'medication', label: 'Medications', hint: 'Medication schedule reminders', icon: Pill, bg: 'var(--lavender)', badge: 'badge--pastel' },
  { key: 'selfCare', label: 'Self-care', hint: 'Routine reminders', icon: Sparkles, bg: 'var(--rose)', badge: 'badge--rose' },
  { key: 'custom', label: 'Custom', hint: 'Anything else', icon: Sparkles, bg: 'var(--rose)', badge: 'badge--rose' }
]

const loading = ref(true)
const loaded = ref(false)
const saving = ref(false)
const masterBusy = ref(false)
const testing = ref(false)
const requestingPermission = ref(false)
const permissionChecked = ref(false)
const permissionGranted = ref(true)
const rows = ref([])
const toggleBusy = ref(null)

const reminderOpen = ref(false)
const reminderForm = reactive({ title: '', body: '', date: todayISO(), time: defaultTime(), repeat: 'none' })

const confirmState = reactive({ open: false, row: null, title: '' })
const confirmBusy = ref(false)

const reminders = computed(() =>
  [...rows.value].sort((a, b) => {
    const enabledDiff = Number(b.enabled) - Number(a.enabled)
    if (enabledDiff) return enabledDiff
    return String(a.schedule_at || '').localeCompare(String(b.schedule_at || ''))
  })
)

const enabledCount = computed(() => rows.value.filter(row => Number(row.enabled)).length)
function isRepeating(row) {
  return row.repeat_rule === 'daily' || /^weekly:[0-6]$/.test(String(row.repeat_rule || ''))
}
const dailyCount = computed(() => rows.value.filter(row => isRepeating(row)).length)

const nextLabel = computed(() => {
  const now = Date.now()
  const upcoming = rows.value
    .filter(row => Number(row.enabled))
    .map(row => {
      if (isRepeating(row)) {
        const parsed = parseLocalDateTime(row.schedule_at)
        if (!parsed) return null
        return nextNotificationOccurrence(parsed, row.repeat_rule, new Date(now)).getTime()
      }
      const parsed = parseLocalDateTime(row.schedule_at)
      return parsed && parsed.getTime() > now ? parsed.getTime() : null
    })
    .filter(Boolean)
  if (!upcoming.length) return '—'
  const next = new Date(Math.min(...upcoming))
  return next.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
})

function defaultTime() {
  const d = new Date(Date.now() + 60 * 60 * 1000)
  const minutes = Math.ceil(d.getMinutes() / 5) * 5
  if (minutes >= 60) {
    d.setHours(d.getHours() + 1)
    d.setMinutes(0, 0, 0)
  } else {
    d.setMinutes(minutes, 0, 0)
  }
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function moduleMeta(module) {
  return notificationModules.find(item => item.key === module) || {
    label: 'Reminder',
    icon: Bell,
    bg: 'var(--surface-muted)',
    badge: 'badge--pastel'
  }
}

function scheduleLabel(row) {
  if (row.repeat_rule === 'daily') return `Daily at ${time(row.schedule_at)}`
  const weekly = String(row.repeat_rule || '').match(/^weekly:([0-6])$/)
  if (weekly) return `${WEEKDAYS_SHORT[Number(weekly[1])]} at ${time(row.schedule_at)}`
  return `${date(row.schedule_at)} · ${time(row.schedule_at)}`
}

function canEnable(row) {
  if (isRepeating(row)) return true
  const parsed = parseLocalDateTime(row.schedule_at)
  return Boolean(parsed && parsed.getTime() > Date.now())
}

async function requestPermission() {
  if (requestingPermission.value) return
  requestingPermission.value = true
  try {
    permissionGranted.value = await checkNotificationPermission(true)
    permissionChecked.value = true
    if (permissionGranted.value) {
      ui.notify('Notifications enabled', 'success')
      await load()
    } else {
      ui.notify('Notifications are still blocked. You can enable them in your device settings.', 'error', 3800)
    }
  } finally {
    requestingPermission.value = false
  }
}

async function sendTest() {
  if (testing.value) return
  testing.value = true
  try {
    const sent = await testNotification()
    permissionGranted.value = await checkNotificationPermission(false)
    permissionChecked.value = true
    if (sent) ui.notify('Test reminder sent — it should arrive in a few seconds.', 'success', 3200)
    else ui.notify('The test reminder could not be sent. Check notification permission for Dawn Planner.', 'error', 3600)
  } catch (err) {
    ui.notify(err?.message || 'Could not send the test reminder.', 'error')
  } finally {
    testing.value = false
  }
}

async function toggleMaster() {
  if (masterBusy.value) return
  masterBusy.value = true
  const enabled = !settings.notifications.enabled
  try {
    await settings.update({ notifications: { enabled } })
    if (!enabled) {
      for (const row of rows.value.filter(item => Number(item.enabled))) {
        await disableRecord(row.id)
      }
    } else {
      for (const row of rows.value.filter(item => !Number(item.enabled))) {
        if (canEnable(row)) await enableRecord(row.id)
      }
    }
    await load()
  } catch (err) {
    ui.notify(err?.message || 'Could not update reminders.', 'error')
  } finally {
    masterBusy.value = false
  }
}

async function toggleModule(key) {
  const next = settings.notifications[key] === false
  try {
    await settings.update({ notifications: { [key]: next } })
    if (key === 'water') {
      if (next) {
        await scheduleWaterReminder(settings.waterReminderTime || '10:00')
      } else {
        await cancelModule('water')
      }
    }
    if (key === 'gratitude') {
      await saveReminderConfig({ enabled: next })
    } else if (key !== 'water') {
      // Stop or restore every scheduled reminder in this module right away.
      const moduleRows = rows.value.filter(row => row.module === key)
      if (!next) {
        for (const row of moduleRows.filter(item => Number(item.enabled))) {
          await disableRecord(row.id)
        }
      } else if (settings.notifications.enabled) {
        for (const row of moduleRows.filter(item => !Number(item.enabled))) {
          if (canEnable(row)) await enableRecord(row.id)
        }
      }
    }
    await load()
  } catch (err) {
    ui.notify(err?.message || 'Could not update this reminder type.', 'error')
  }
}

async function updateWaterTime(value) {
  try {
    await settings.update({ waterReminderTime: value || '10:00' })
    if (settings.notifications.enabled && settings.notifications.water !== false) {
      await scheduleWaterReminder(settings.waterReminderTime)
    }
    await load()
  } catch (err) {
    ui.notify(err?.message || 'Could not update the water reminder time.', 'error')
  }
}

function openReminderSheet() {
  Object.assign(reminderForm, {
    title: '',
    body: '',
    date: todayISO(),
    time: defaultTime(),
    repeat: 'none'
  })
  reminderOpen.value = true
}

async function saveReminder() {
  if (saving.value) return
  if (!reminderForm.title.trim()) {
    ui.notify('Give the reminder a short title.', 'error')
    return
  }
  if (!reminderForm.date || !reminderForm.time) {
    ui.notify('Choose a date and time for the reminder.', 'error')
    return
  }
  saving.value = true
  try {
    const result = await scheduleNotification({
      module: 'custom',
      recordId: Date.now(),
      title: reminderForm.title.trim(),
      body: reminderForm.body.trim(),
      at: `${reminderForm.date}T${reminderForm.time}`,
      repeatRule: reminderForm.repeat
    })
    if (!result) {
      ui.notify('Choose a time in the future for a one-time reminder.', 'error', 3400)
      return
    }
    reminderOpen.value = false
    if (!Number(result.enabled)) {
      ui.notify('Reminder saved, but notifications are blocked on this device.', 'info', 3800)
    } else {
      ui.notify('Reminder scheduled', 'success')
    }
    await load()
  } catch (err) {
    ui.notify(err?.message || 'Could not schedule the reminder.', 'error')
  } finally {
    saving.value = false
  }
}

async function toggleReminder(row) {
  if (toggleBusy.value) return
  toggleBusy.value = row.id
  try {
    if (Number(row.enabled)) {
      await disableRecord(row.id)
    } else {
      if (!canEnable(row)) {
        ui.notify('This one-time reminder is in the past. Create a new reminder instead.', 'error', 3600)
        return
      }
      const result = await enableRecord(row.id)
      if (result && !Number(result.enabled)) {
        ui.notify('Saved, but notifications are blocked on this device.', 'info', 3600)
      }
    }
    await load()
  } catch (err) {
    ui.notify(err?.message || 'Could not update the reminder.', 'error')
  } finally {
    toggleBusy.value = null
  }
}

function askDelete(row) {
  Object.assign(confirmState, {
    open: true,
    row,
    title: `Delete “${row.title}”?`
  })
}

async function runDelete() {
  if (confirmBusy.value || !confirmState.row) return
  confirmBusy.value = true
  try {
    await cancelRecordById(confirmState.row.id)
    confirmState.open = false
    confirmState.row = null
    ui.notify('Reminder removed', 'info')
    await load()
  } catch (err) {
    ui.notify(err?.message || 'Could not delete the reminder.', 'error')
  } finally {
    confirmBusy.value = false
  }
}

async function load() {
  loading.value = true
  try {
    rows.value = await listNotifications()
    loaded.value = true
  } catch (err) {
    ui.notify(err?.message || 'Could not load your reminders.', 'error')
  } finally {
    loading.value = false
  }
}

onMounted(async () => {
  permissionGranted.value = await checkNotificationPermission(false)
  permissionChecked.value = true
  await load()
})

watch(() => ui.tick, load)
</script>

<style scoped>
.stat-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 10px;
}

.module-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 7px 0;
}

.module-title {
  font-size: 0.86rem;
  font-weight: 800;
  color: var(--text);
  line-height: 1.3;
}

.reminder-head {
  display: flex;
  align-items: flex-start;
  gap: 11px;
}

.reminder-title {
  font-size: 0.95rem;
  font-weight: 800;
  line-height: 1.3;
  color: var(--text);
  overflow-wrap: anywhere;
}

.reminder-body {
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--text-soft);
  line-height: 1.45;
  margin-top: 2px;
}

.reminder-foot {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 10px;
  padding-top: 9px;
  border-top: 1px solid var(--border-soft);
}

.reminder-when {
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 0.72rem;
  font-weight: 700;
  color: var(--text-soft);
}

.is-disabled {
  opacity: 0.72;
}

.page-loading {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 36px 16px;
}

.spin {
  animation: spin 0.8s linear infinite;
}
</style>
