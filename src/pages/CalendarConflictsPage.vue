<template>
  <q-page class="page">
    <PageHeader title="Scheduling conflicts" subtitle="Overlaps across events, tasks, time blocks and connected calendars.">
      <template #actions>
        <button type="button" class="icon-btn" aria-label="Calendar settings" @click="router.push({ name: 'calendar-settings' })">
          <Settings :size="19" />
        </button>
        <button type="button" class="icon-btn icon-btn--primary" aria-label="Refresh conflicts" :disabled="store.loading" @click="store.refresh()">
          <RefreshCw :size="19" :class="{ spin: store.loading }" />
        </button>
      </template>
    </PageHeader>

    <div v-if="store.loading && !store.lastLoadedAt" class="page-loading">
      <div class="boot-spinner"></div>
      <p class="tiny">Checking your schedule…</p>
    </div>

    <template v-else>
      <p v-if="store.error" class="form-error" role="alert">
        <CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" />
        <span>{{ store.error }}</span>
      </p>

      <div class="stats-grid">
        <button type="button" class="stat-card" :class="{ active: store.filters.status === '' }" @click="store.setFilters({ status: '' })">
          <span class="stat-value">{{ store.stats.total }}</span>
          <span class="stat-label">Total detected</span>
        </button>
        <button type="button" class="stat-card tone-medium" :class="{ active: store.filters.status === 'open' }" @click="store.setFilters({ status: 'open' })">
          <span class="stat-value">{{ store.stats.unresolved }}</span>
          <span class="stat-label">Unresolved</span>
        </button>
        <button type="button" class="stat-card tone-high" :class="{ active: store.filters.severity === 'high' }" @click="store.setFilters({ severity: 'high', status: 'open' })">
          <span class="stat-value">{{ store.stats.highUnresolved }}</span>
          <span class="stat-label">High priority</span>
        </button>
        <button type="button" class="stat-card tone-peach" :class="{ active: store.filters.upcoming }" @click="store.setFilters({ upcoming: !store.filters.upcoming })">
          <span class="stat-value">{{ store.stats.upcomingOpen }}</span>
          <span class="stat-label">Upcoming open</span>
        </button>
        <button type="button" class="stat-card tone-mint" :class="{ active: store.filters.status === 'resolved' }" @click="store.setFilters({ status: 'resolved' })">
          <span class="stat-value">{{ store.stats.resolved }}</span>
          <span class="stat-label">Resolved</span>
        </button>
      </div>

      <ClayCard padding="md">
        <div class="row-between" style="margin-bottom: 8px">
          <div>
            <p class="eyebrow">Filters</p>
            <h2 class="section-title" style="font-size: 1rem">Review conflicts</h2>
          </div>
          <button v-if="store.activeFiltersActive" type="button" class="text-link tiny" @click="resetFilters">Reset</button>
        </div>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Status</span>
            <select class="field-select" :value="store.filters.status" @change="store.setFilters({ status: $event.target.value })">
              <option value="">All statuses</option>
              <option value="open">Unresolved</option>
              <option value="resolved">Resolved</option>
              <option value="dismissed">Dismissed</option>
            </select>
          </label>
          <label class="field">
            <span class="field-label">Severity</span>
            <select class="field-select" :value="store.filters.severity" @change="store.setFilters({ severity: $event.target.value })">
              <option value="">All severities</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
          </label>
        </div>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Calendar source</span>
            <select class="field-select" :value="store.filters.source" @change="store.setFilters({ source: $event.target.value })">
              <option value="">All sources</option>
              <option value="local">Dawn Planner</option>
              <option value="google">Google Calendar</option>
              <option value="microsoft">Outlook Calendar</option>
              <option value="apple">Apple Calendar</option>
              <option value="ics">ICS calendar</option>
            </select>
          </label>
          <label class="field">
            <span class="field-label">From date</span>
            <input class="field-input" type="date" :value="store.filters.from" @change="store.setFilters({ from: $event.target.value })" />
          </label>
        </div>
        <div class="field-row">
          <label class="field">
            <span class="field-label">To date</span>
            <input class="field-input" type="date" :value="store.filters.to" @change="store.setFilters({ to: $event.target.value })" />
          </label>
          <div class="field">
            <span class="field-label">Upcoming only</span>
            <div class="row" style="min-height: 42px">
              <button
                type="button"
                class="switch"
                role="switch"
                :aria-checked="Boolean(store.filters.upcoming)"
                aria-label="Show upcoming conflicts only"
                @click="store.setFilters({ upcoming: !store.filters.upcoming })"
              ></button>
              <span class="tiny">Hide conflicts that ended before today</span>
            </div>
          </div>
        </div>
      </ClayCard>

      <div v-if="!store.conflicts.length" style="margin-top: 14px">
        <ClayCard padding="lg">
          <EmptyState
            :icon="ShieldCheck"
            title="No conflicts to review"
            text="Your events, tasks and connected calendars have room to breathe."
          />
        </ClayCard>
      </div>

      <div v-else class="stack" style="margin-top: 14px">
        <ClayCard v-for="conflict in store.conflicts" :key="conflict.id" padding="md" class="conflict-card">
          <div class="row-between">
            <div class="row">
              <span class="severity-dot" :class="`severity-dot--${conflict.severity}`"></span>
              <div>
                <p class="strong" style="font-size: 0.9rem">{{ conflict.primary_title }} <span class="muted">overlaps</span> {{ conflict.secondary_title }}</p>
                <p class="tiny">{{ dateLabel(conflict.start_at) }} · {{ timeRange(conflict) }} · {{ sourceLabel(conflict.primary_source) }} / {{ sourceLabel(conflict.secondary_source) }}</p>
              </div>
            </div>
            <span class="badge" :class="`badge--${conflict.status}`">{{ statusLabel(conflict.status) }}</span>
          </div>
          <p class="conflict-explain">{{ conflict.explanation }}</p>
          <p class="tiny">
            {{ severityLabel(conflict.severity) }} · {{ reasonLabel(conflict.reason) }}
            <template v-if="conflict.resolved_at"> · {{ conflict.resolution_action || 'resolved' }} {{ formatTimestamp(conflict.resolved_at) }}</template>
          </p>

          <div v-if="conflict.status === 'open'" class="chip-row wrap" style="margin-top: 8px">
            <button type="button" class="btn btn-primary btn-sm" :disabled="busyId === conflict.id" @click="resolveNow(conflict)">
              <Check :size="15" /> Resolve
            </button>
            <button type="button" class="btn btn-soft btn-sm" :disabled="busyId === conflict.id" @click="openSuggestions(conflict)">
              <Clock :size="15" /> Find a new time
            </button>
            <button type="button" class="btn btn-ghost btn-sm" :disabled="busyId === conflict.id" @click="dismiss(conflict)">
              Dismiss
            </button>
            <button type="button" class="btn btn-ghost btn-sm" @click="toggleHistory(conflict)">
              {{ historyId === conflict.id ? 'Hide history' : 'History' }}
            </button>
          </div>
          <div v-else class="chip-row wrap" style="margin-top: 8px">
            <button type="button" class="btn btn-soft btn-sm" :disabled="busyId === conflict.id" @click="reopen(conflict)">
              <RefreshCw :size="15" /> Reopen
            </button>
            <button type="button" class="btn btn-ghost btn-sm" @click="toggleHistory(conflict)">
              {{ historyId === conflict.id ? 'Hide history' : 'History' }}
            </button>
          </div>

          <div v-if="historyId === conflict.id" class="history-panel">
            <p class="field-label">Resolution history</p>
            <p v-if="!store.history.length" class="tiny">No history entries yet.</p>
            <p v-for="entry in store.history" :key="entry.id" class="tiny history-row">
              <strong>{{ entry.action }}</strong> · {{ formatTimestamp(entry.created_at) }}
              <template v-if="entry.note"> · {{ entry.note }}</template>
            </p>
          </div>

          <div v-if="suggestId === conflict.id" class="history-panel">
            <p class="field-label">Suggested open times (chronological)</p>
            <AvailableSlotsList
              :slots="store.suggestions"
              :loading="store.suggesting"
              :error="store.error"
              @select="applySuggestion(conflict, $event)"
            />
            <p class="tiny" style="margin-top: 6px">
              Choosing a slot records the suggestion against this conflict. Existing items are never moved automatically — edit the event or task to use the new time.
            </p>
          </div>
        </ClayCard>
      </div>
    </template>
  </q-page>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  Check, CircleAlert, Clock, RefreshCw, Settings, ShieldCheck
} from 'lucide-vue-next'
import PageHeader from 'src/components/PageHeader.vue'
import ClayCard from 'src/components/ClayCard.vue'
import EmptyState from 'src/components/EmptyState.vue'
import AvailableSlotsList from 'src/components/calendar/AvailableSlotsList.vue'
import { useCalendarConflictsStore } from 'src/stores/calendarConflicts'
import { useUiStore } from 'src/stores/ui'
import { formatLongDate, formatTimestamp, formatShortDate } from 'src/utils/dates'
import { formatTimeLabel } from 'src/utils/calendar/time'

const router = useRouter()
const store = useCalendarConflictsStore()
const ui = useUiStore()
const busyId = ref(null)
const historyId = ref(null)
const suggestId = ref(null)

function dateLabel(value) {
  const date = String(value || '').slice(0, 10)
  return date ? formatLongDate(date, true) : ''
}

function timeRange(conflict) {
  const start = formatTimeLabel(conflict.start_at)
  const end = formatTimeLabel(conflict.end_at)
  return start && end && start !== end ? `${start} – ${end}` : (start || 'All day')
}

function severityLabel(severity) {
  return severity === 'high' ? 'High priority conflict' : severity === 'medium' ? 'Medium conflict' : 'Low-priority warning'
}

function statusLabel(status) {
  return status === 'open' ? 'Unresolved' : status === 'resolved' ? 'Resolved' : 'Dismissed'
}

function sourceLabel(source) {
  if (!source || source === 'local') return 'Dawn Planner'
  if (source === 'google') return 'Google Calendar'
  if (source === 'microsoft') return 'Outlook Calendar'
  if (source === 'apple') return 'Apple Calendar'
  if (source === 'ics') return 'ICS calendar'
  return source
}

function reasonLabel(reason) {
  const map = {
    direct_overlap: 'Direct time overlap',
    task_overlap: 'Task and event overlap',
    external_overlap: 'External calendar overlap',
    recurring_overlap: 'Recurring event overlap',
    short_transition: 'Short transition time',
    buffer: 'Buffer time',
    insufficient_time: 'Insufficient time'
  }
  return map[reason] || reason
}

function resetFilters() {
  store.setFilters({ status: '', severity: '', source: '', from: '', to: '', upcoming: false })
}

async function resolveNow(conflict) {
  busyId.value = conflict.id
  try {
    await store.resolve(conflict.id, { status: 'resolved', action: 'resolved', note: 'Reviewed and resolved' })
    ui.notify('Conflict marked as resolved')
  } catch (error) {
    ui.notify(error?.message || 'Could not resolve the conflict.', 'error')
  } finally {
    busyId.value = null
  }
}

async function dismiss(conflict) {
  busyId.value = conflict.id
  try {
    await store.dismiss(conflict.id, 'Dismissed from conflict dashboard')
    ui.notify('Conflict dismissed', 'info')
  } catch (error) {
    ui.notify(error?.message || 'Could not dismiss the conflict.', 'error')
  } finally {
    busyId.value = null
  }
}

async function reopen(conflict) {
  busyId.value = conflict.id
  try {
    await store.reopen(conflict.id, 'Reopened from conflict dashboard')
  } catch (error) {
    ui.notify(error?.message || 'Could not reopen the conflict.', 'error')
  } finally {
    busyId.value = null
  }
}

async function toggleHistory(conflict) {
  if (historyId.value === conflict.id) {
    historyId.value = null
    return
  }
  historyId.value = conflict.id
  await store.loadHistory(conflict.id)
}

async function openSuggestions(conflict) {
  if (suggestId.value === conflict.id) {
    suggestId.value = null
    return
  }
  suggestId.value = conflict.id
  const primaryType = conflict.primary_item_type === 'task' ? 'task' : 'event'
  const candidate = primaryType === 'task'
    ? {
        item_type: 'task',
        id: conflict.primary_item_id,
        title: conflict.primary_title,
        due_date: String(conflict.start_at || '').slice(0, 10),
        start_time: String(conflict.start_at || '').slice(11, 16) || '09:00',
        end_time: String(conflict.end_at || '').slice(11, 16) || '10:00',
        priority: 'high',
        status: 'pending'
      }
    : {
        item_type: 'event',
        id: conflict.primary_item_id,
        title: conflict.primary_title,
        start_at: conflict.start_at,
        end_at: conflict.end_at,
        all_day: 0,
        source: conflict.primary_source || 'local'
      }
  await store.suggest(candidate, { maxSlots: 6 })
}

async function applySuggestion(conflict, slot) {
  busyId.value = conflict.id
  try {
    await store.resolve(conflict.id, {
      status: 'resolved',
      action: 'resolved',
      note: `Suggested new time: ${dateLabel(slot.start_at)} ${formatTimeLabel(slot.start_at)} – ${formatTimeLabel(slot.end_at)}. Move the item to apply it.`,
      newStartAt: slot.start_at,
      newEndAt: slot.end_at
    })
    suggestId.value = null
    ui.notify(`Suggested ${formatShortDate(slot.date)} ${formatTimeLabel(slot.start_at)} saved to the conflict history`, 'success', 3600)
  } catch (error) {
    ui.notify(error?.message || 'Could not record the suggested time.', 'error')
  } finally {
    busyId.value = null
  }
}

onMounted(() => {
  store.refresh().catch(() => {})
})

watch(
  () => ui.tick,
  () => {
    // Refresh when events/tasks or sync changed conflicts.
    store.refresh().catch(() => {})
  }
)
</script>

<style scoped>
.stats-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(118px, 1fr));
  gap: 10px;
  margin-bottom: 14px;
}

.stat-card {
  border: 0;
  cursor: pointer;
  text-align: left;
  border-radius: 18px;
  padding: 12px;
  background: var(--surface-strong);
  box-shadow: var(--clay-raised);
  display: flex;
  flex-direction: column;
  gap: 3px;
  color: var(--text);
  transition: transform 0.12s ease;
}

.stat-card:active {
  transform: scale(0.98);
}

.stat-card.active {
  box-shadow: 0 0 0 2px var(--clay), var(--clay-raised);
}

.stat-value {
  font-size: 1.35rem;
  font-weight: 900;
  line-height: 1.1;
}

.stat-label {
  font-size: 0.68rem;
  font-weight: 700;
  color: var(--text-soft);
}

.tone-high .stat-value {
  color: var(--danger, #b54848);
}

.tone-medium .stat-value {
  color: var(--warning);
}

.tone-mint .stat-value {
  color: var(--success, #557c61);
}

.conflict-card {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.severity-dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  flex-shrink: 0;
  align-self: flex-start;
  margin-top: 6px;
}

.severity-dot--high {
  background: var(--danger, #c85c5c);
}

.severity-dot--medium {
  background: var(--warning);
}

.severity-dot--low {
  background: var(--success, #6f987b);
}

.badge--open {
  background: rgba(226, 174, 74, 0.2);
  color: var(--warning);
}

.badge--resolved {
  background: rgba(111, 152, 123, 0.18);
  color: var(--success, #557c61);
}

.conflict-explain {
  margin: 4px 0 2px;
  font-size: 0.8rem;
  color: var(--text-soft);
  line-height: 1.45;
}

.history-panel {
  margin-top: 10px;
  border-top: 1px solid rgba(0, 0, 0, 0.06);
  padding-top: 10px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.history-row {
  margin: 0;
}

.spin {
  animation: spin 0.8s linear infinite;
}
</style>
