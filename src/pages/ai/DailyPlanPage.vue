<template>
  <q-page class="page">
    <PageHeader eyebrow="Dawn AI" title="Daily Planning Assistant" subtitle="A realistic plan built around your real tasks, events and habits." />

    <div class="stack">
      <AiSectionNav />

      <!-- Date controls -->
      <AiPeriodNavigator v-model="selectedDate" :current-value="today" kind="day" />

      <!-- Actions -->
      <ClayCard padding="md" class="ai-plan-actions">
        <div class="row-start" style="gap: 10px">
          <span class="icon-bubble" style="background: var(--peach); color: var(--tone-ink); flex-shrink: 0">
            <Sun :size="20" />
          </span>
          <div class="grow">
            <p class="strong" style="font-size: 0.9rem">Plan for {{ selectedDateLabel }}</p>
            <p class="tiny" style="margin-top: 2px; line-height: 1.45">
              Nothing is added automatically. Accept each suggestion to schedule it in Tasks or Time Blocks.
            </p>
          </div>
        </div>
        <div class="ai-plan-actions__buttons">
          <button type="button" class="btn btn-primary btn-sm" :disabled="generating || loading" @click="generate">
            <LoaderCircle v-if="generating" :size="15" class="spin" />
            <Sparkles v-else :size="15" />
            {{ generating ? 'Building plan…' : plan ? 'Generate new plan' : 'Generate plan' }}
          </button>
          <button type="button" class="btn btn-ghost btn-sm" :disabled="generating || loading" @click="loadPlan">
            <RefreshCw :size="15" /> Reload
          </button>
        </div>
        <p v-if="!ai.hasProvider || !ai.preferences?.ai_enabled" class="ai-local-hint">
          <Info :size="14" /> AI gateway is not active, so Dawn AI builds a deterministic local plan. It is labeled as local analysis below.
        </p>
      </ClayCard>

      <p v-if="error" class="form-error" role="alert">
        <CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" />
        <span>{{ error }}</span>
      </p>

      <div v-if="loading" class="ai-loading">
        <div class="boot-spinner"></div>
        <p class="tiny">Loading plan…</p>
      </div>

      <template v-else-if="plan">
        <!-- Summary -->
        <ClayCard padding="md" :tone="plan.context_summary?.source === 'ai' ? 'lavender' : 'sky'">
          <div class="row-between" style="align-items: flex-start; gap: 8px; flex-wrap: wrap">
            <div class="row-center" style="gap: 6px; flex-wrap: wrap">
              <AiSourceBadge :source="plan.context_summary?.source || 'local'" :label="sourceLabel" />
              <span v-if="plan.context_summary?.usedFallback" class="tiny">{{ fallbackLabel }}</span>
            </div>
            <span class="tiny">{{ formatGenerated(plan.created_at) }}</span>
          </div>
          <p class="ai-plan-summary">{{ plan.summary }}</p>

          <div v-if="plan.context_summary?.counts" class="ai-count-grid">
            <div class="ai-count">
              <span class="ai-count__value">{{ plan.context_summary.counts.tasksConsidered || 0 }}</span>
              <span class="ai-count__label">Tasks considered</span>
            </div>
            <div class="ai-count">
              <span class="ai-count__value">{{ plan.context_summary.counts.events || 0 }}</span>
              <span class="ai-count__label">Events today</span>
            </div>
            <div class="ai-count">
              <span class="ai-count__value">{{ plan.context_summary.counts.habitsDue || 0 }}</span>
              <span class="ai-count__label">Habits due</span>
            </div>
            <div class="ai-count">
              <span class="ai-count__value">{{ plan.context_summary.counts.scheduled || 0 }}</span>
              <span class="ai-count__label">Timed items</span>
            </div>
          </div>
          <div v-if="(plan.context_summary?.warnings || []).length" class="ai-warnings">
            <p v-for="(warning, index) in plan.context_summary.warnings" :key="index" class="ai-warning">
              <TriangleAlert :size="14" /> {{ warning }}
            </p>
          </div>
        </ClayCard>

        <!-- Fixed commitments -->
        <section v-if="fixedItems.length">
          <div class="section-head" style="margin: 4px 2px 9px">
            <h2 class="section-title">Fixed commitments</h2>
            <span class="tiny">{{ fixedItems.length }} kept in place</span>
          </div>
          <div class="stack-sm">
            <ClayCard v-for="item in fixedItems" :key="item.id" padding="sm" class="ai-plan-item ai-plan-item--fixed">
              <div class="row-between" style="align-items: flex-start; gap: 8px">
                <div class="grow">
                  <div class="row-center" style="gap: 6px; flex-wrap: wrap; margin-bottom: 4px">
                    <span class="badge badge--pastel">{{ typeLabel(item.item_type) }}</span>
                    <span class="ai-lock"><Lock :size="12" /> Fixed</span>
                  </div>
                  <p class="ai-plan-item__title">{{ item.title }}</p>
                </div>
                <span v-if="item.proposed_start" class="ai-time-pill">{{ timeRange(item) }}</span>
              </div>
              <p v-if="item.rationale" class="ai-plan-item__why">{{ item.rationale }}</p>
            </ClayCard>
          </div>
        </section>

        <!-- Scheduled suggestions -->
        <section v-if="scheduledItems.length">
          <div class="section-head" style="margin: 4px 2px 9px">
            <h2 class="section-title">Proposed schedule</h2>
            <span class="tiny">{{ acceptedCount }} accepted</span>
          </div>
          <div class="stack-sm">
            <ClayCard v-for="item in scheduledItems" :key="item.id" padding="sm" class="ai-plan-item" :class="{ 'ai-plan-item--accepted': item.status === 'accepted', 'ai-plan-item--dismissed': item.status === 'dismissed' }">
              <div class="row-between" style="align-items: flex-start; gap: 8px">
                <div class="grow">
                  <div class="row-center" style="gap: 6px; flex-wrap: wrap; margin-bottom: 4px">
                    <span class="badge badge--pastel">{{ typeLabel(item.item_type) }}</span>
                    <span class="badge" :class="bucketBadge(item.bucket)">{{ bucketLabel(item.bucket) }}</span>
                    <span v-if="item.status === 'accepted'" class="ai-accepted"><CheckCircle2 :size="12" /> Accepted</span>
                    <span v-else-if="item.status === 'edited'" class="badge badge--pastel">Edited</span>
                    <span v-else-if="item.status === 'dismissed'" class="badge badge--pastel">Dismissed</span>
                  </div>
                  <p class="ai-plan-item__title">{{ item.title }}</p>
                </div>
                <div class="ai-plan-item__time">
                  <span class="ai-time-pill">{{ timeRange(item) }}</span>
                  <span v-if="item.proposed_end && item.proposed_start" class="tiny">{{ durationLabel(item) }}</span>
                </div>
              </div>
              <p v-if="item.rationale" class="ai-plan-item__why">{{ item.rationale }}</p>

              <!-- Edit time -->
              <div v-if="editingId === item.id" class="ai-edit-time">
                <label class="field" style="margin: 0">
                  <span class="field-label">Start</span>
                  <input v-model="editStart" class="field-input" type="time" min="05:00" max="23:00" />
                </label>
                <label class="field" style="margin: 0">
                  <span class="field-label">End</span>
                  <input v-model="editEnd" class="field-input" type="time" min="05:05" max="23:59" />
                </label>
                <div class="ai-edit-time__buttons">
                  <button type="button" class="btn btn-ghost btn-sm" @click="cancelEdit">Cancel</button>
                  <button type="button" class="btn btn-soft btn-sm" :disabled="itemBusyId === item.id" @click="saveEdit(item)">Save time</button>
                </div>
              </div>

              <p v-if="itemErrors[item.id]" class="form-error" role="alert" style="margin-top: 8px">
                <CircleAlert :size="15" style="flex-shrink: 0; margin-top: 1px" />
                <span>{{ itemErrors[item.id] }}</span>
              </p>

              <div v-if="item.editable && !['accepted', 'completed'].includes(item.status) && editingId !== item.id" class="ai-plan-item__actions">
                <button type="button" class="btn btn-primary btn-sm" :disabled="itemBusyId === item.id" @click="acceptItem(item)">
                  <LoaderCircle v-if="itemBusyId === item.id" :size="14" class="spin" />
                  <Check v-else :size="14" />
                  {{ itemBusyId === item.id ? 'Saving…' : item.proposed_start ? 'Accept & schedule' : 'Accept' }}
                </button>
                <button type="button" class="btn btn-soft btn-sm" :disabled="itemBusyId === item.id" @click="startEdit(item)">
                  <Clock3 :size="14" /> {{ item.proposed_start ? 'Change time' : 'Set time' }}
                </button>
                <button type="button" class="btn btn-ghost btn-sm" :disabled="itemBusyId === item.id" @click="dismissItem(item)">
                  Dismiss
                </button>
              </div>
              <p v-else-if="item.status === 'accepted'" class="tiny" style="margin-top: 8px">
                Added to {{ item.item_type === 'task' ? 'your task schedule' : 'Time Blocks' }}. Edit it in its module.
              </p>
            </ClayCard>
          </div>
        </section>

        <!-- Unscheduled priorities -->
        <section v-if="unscheduledItems.length">
          <div class="section-head" style="margin: 4px 2px 9px">
            <h2 class="section-title">Priorities without a proposed time</h2>
            <span class="tiny">{{ unscheduledItems.length }}</span>
          </div>
          <div class="stack-sm">
            <ClayCard v-for="item in unscheduledItems" :key="item.id" padding="sm" class="ai-plan-item" :class="{ 'ai-plan-item--dismissed': item.status === 'dismissed' }">
              <div class="row-between" style="align-items: flex-start; gap: 8px">
                <div class="grow">
                  <div class="row-center" style="gap: 6px; flex-wrap: wrap; margin-bottom: 4px">
                    <span class="badge badge--pastel">{{ typeLabel(item.item_type) }}</span>
                    <span class="badge" :class="bucketBadge(item.bucket)">{{ bucketLabel(item.bucket) }}</span>
                    <span v-if="item.status === 'dismissed'" class="badge badge--pastel">Dismissed</span>
                  </div>
                  <p class="ai-plan-item__title">{{ item.title }}</p>
                </div>
              </div>
              <p v-if="item.rationale" class="ai-plan-item__why">{{ item.rationale }}</p>

              <div v-if="editingId === item.id" class="ai-edit-time">
                <label class="field" style="margin: 0">
                  <span class="field-label">Start</span>
                  <input v-model="editStart" class="field-input" type="time" min="05:00" max="23:00" />
                </label>
                <label class="field" style="margin: 0">
                  <span class="field-label">End</span>
                  <input v-model="editEnd" class="field-input" type="time" min="05:05" max="23:59" />
                </label>
                <div class="ai-edit-time__buttons">
                  <button type="button" class="btn btn-ghost btn-sm" @click="cancelEdit">Cancel</button>
                  <button type="button" class="btn btn-soft btn-sm" :disabled="itemBusyId === item.id" @click="saveEdit(item)">Save time</button>
                </div>
              </div>

              <p v-if="itemErrors[item.id]" class="form-error" role="alert" style="margin-top: 8px">
                <CircleAlert :size="15" style="flex-shrink: 0; margin-top: 1px" />
                <span>{{ itemErrors[item.id] }}</span>
              </p>

              <div v-if="item.editable && !['accepted', 'completed'].includes(item.status) && editingId !== item.id" class="ai-plan-item__actions">
                <button type="button" class="btn btn-soft btn-sm" :disabled="itemBusyId === item.id" @click="startEdit(item)">
                  <Clock3 :size="14" /> Set time
                </button>
                <button type="button" class="btn btn-primary btn-sm" :disabled="itemBusyId === item.id" @click="acceptItem(item)">
                  <Check :size="14" /> Accept
                </button>
                <button type="button" class="btn btn-ghost btn-sm" :disabled="itemBusyId === item.id" @click="dismissItem(item)">
                  Dismiss
                </button>
              </div>
            </ClayCard>
          </div>
        </section>

        <p v-if="!scheduledItems.length && !fixedItems.length && !unscheduledItems.length" class="tiny" style="text-align: center; padding: 12px">
          This plan has no items yet. Try generating again.
        </p>

        <ClayCard padding="sm">
          <div class="row-start" style="gap: 8px">
            <Info :size="16" class="muted" style="flex-shrink: 0; margin-top: 1px" />
            <p class="tiny" style="line-height: 1.5">
              Accepting a task checks live conflict rules in TaskService first. Other items become Time Blocks. Existing events and timed tasks stay fixed and are never moved automatically.
            </p>
          </div>
        </ClayCard>
      </template>

      <EmptyState
        v-else
        :icon="Sun"
        title="No plan for this day yet"
        text="Generate a plan to see prioritized tasks, fixed commitments and suggested focus blocks."
        action-label="Generate plan"
        :show-plus="false"
        @action="generate"
      />
    </div>
  </q-page>
</template>

<script setup>
import { ref, computed, watch, onMounted } from 'vue'
import {
  Sun, Sparkles, LoaderCircle, RefreshCw, Info, CircleAlert, TriangleAlert,
  Lock, Check, CheckCircle2, Clock3
} from 'lucide-vue-next'
import PageHeader from 'src/components/PageHeader.vue'
import ClayCard from 'src/components/ClayCard.vue'
import EmptyState from 'src/components/EmptyState.vue'
import AiSectionNav from 'src/components/ai/AiSectionNav.vue'
import AiPeriodNavigator from 'src/components/ai/AiPeriodNavigator.vue'
import AiSourceBadge from 'src/components/ai/AiSourceBadge.vue'
import { useFormat } from 'src/composables/useFormat'
import { useUiStore } from 'src/stores/ui'
import { useAiStore } from 'src/stores/ai'
import { formatTime, isValidISO, todayISO } from 'src/utils/dates'
import {
  acceptDailyPlanItem, dismissDailyPlanItem, editDailyPlanItem, generateDailyPlan, getLatestPlan
} from 'src/services/ai/dailyPlanService'

const ui = useUiStore()
const ai = useAiStore()
const { date: formatDate } = useFormat()

const today = todayISO()
const selectedDate = ref(today)
const plan = ref(null)
const loading = ref(false)
const generating = ref(false)
const error = ref('')
const editingId = ref(null)
const editStart = ref('09:00')
const editEnd = ref('09:30')
const itemBusyId = ref(null)
const itemErrors = ref({})

const selectedDateLabel = computed(() => formatDate(selectedDate.value) || selectedDate.value)

const items = computed(() => plan.value?.items || [])
const liveItems = computed(() => items.value.filter(item => item.status !== 'dismissed'))
const fixedItems = computed(() => liveItems.value
  .filter(item => !item.editable)
  .sort((a, b) => String(a.proposed_start || '').localeCompare(String(b.proposed_start || '')) || a.sort_order - b.sort_order))
const scheduledItems = computed(() => liveItems.value
  .filter(item => item.editable && item.proposed_start)
  .sort((a, b) => String(a.proposed_start).localeCompare(String(b.proposed_start)) || a.sort_order - b.sort_order))
const unscheduledItems = computed(() => liveItems.value
  .filter(item => item.editable && !item.proposed_start)
  .sort((a, b) => (priorityRank(a.bucket) - priorityRank(b.bucket)) || a.sort_order - b.sort_order))
const acceptedCount = computed(() => items.value.filter(item => item.status === 'accepted').length)

const sourceLabel = computed(() => {
  const summary = plan.value?.context_summary || {}
  if (summary.source === 'ai') return 'AI suggestion'
  return 'Local deterministic plan'
})
const fallbackLabel = computed(() => {
  const reason = plan.value?.context_summary?.fallbackReason
  if (reason === 'ai_disabled') return 'AI is off in settings'
  if (reason === 'sharing_disabled') return 'Task or calendar sharing is off'
  if (reason === 'no_provider') return 'No AI gateway configured'
  if (reason === 'local') return ''
  return reason ? 'Built on this device' : ''
})


function priorityRank(bucket) {
  return { must: 0, should: 1, could: 2, optional: 3 }[bucket] ?? 9
}
function typeLabel(type) {
  return { task: 'Task', event: 'Event', break: 'Break', habit: 'Habit', goal: 'Goal', routine: 'Routine', review: 'Review' }[type] || type
}
function bucketLabel(bucket) {
  return { must: 'Must', should: 'Should', could: 'Could', optional: 'Optional' }[bucket] || bucket
}
function bucketBadge(bucket) {
  if (bucket === 'must') return 'badge--peach'
  if (bucket === 'should') return 'badge--butter'
  if (bucket === 'could') return 'badge--sky'
  return 'badge--pastel'
}
function timeRange(item) {
  if (!item.proposed_start) return ''
  const start = String(item.proposed_start).slice(11, 16)
  const end = item.proposed_end ? String(item.proposed_end).slice(11, 16) : ''
  return end ? `${formatTime(start, '12h')} – ${formatTime(end, '12h')}` : formatTime(start, '12h')
}
function durationLabel(item) {
  try {
    const start = new Date(item.proposed_start).getTime()
    const end = new Date(item.proposed_end).getTime()
    const minutes = Math.max(0, Math.round((end - start) / 60000))
    if (minutes < 60) return `${minutes} min`
    const hours = Math.floor(minutes / 60)
    const rest = minutes % 60
    return rest ? `${hours}h ${rest}m` : `${hours}h`
  } catch {
    return ''
  }
}
function formatGenerated(value) {
  if (!value) return ''
  try {
    const date = new Date(value)
    return `Saved ${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} · ${date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`
  } catch {
    return ''
  }
}

async function loadPlan() {
  loading.value = true
  error.value = ''
  itemErrors.value = {}
  editingId.value = null
  try {
    const date = isValidISO(selectedDate.value) ? selectedDate.value : today
    plan.value = await getLatestPlan(date)
  } catch (err) {
    error.value = String(err?.message || 'Could not load the plan.')
    plan.value = null
  } finally {
    loading.value = false
  }
}

async function generate() {
  if (generating.value) return
  generating.value = true
  error.value = ''
  try {
    const date = isValidISO(selectedDate.value) ? selectedDate.value : today
    plan.value = await generateDailyPlan({ date })
    ai.refresh(true).catch(() => {})
    ui.notify(plan.value?.context_summary?.source === 'ai' ? 'AI plan draft ready' : 'Local plan ready', 'success')
  } catch (err) {
    error.value = String(err?.message || 'Could not generate a plan.')
  } finally {
    generating.value = false
  }
}

function startEdit(item) {
  itemErrors.value = { ...itemErrors.value, [item.id]: '' }
  editingId.value = item.id
  editStart.value = item.proposed_start ? String(item.proposed_start).slice(11, 16) : '09:00'
  editEnd.value = item.proposed_end ? String(item.proposed_end).slice(11, 16) : '09:30'
}
function cancelEdit() {
  editingId.value = null
}

async function saveEdit(item) {
  itemBusyId.value = item.id
  itemErrors.value = { ...itemErrors.value, [item.id]: '' }
  try {
    if (!editStart.value || !editEnd.value) throw new Error('Choose both a start and end time.')
    await editDailyPlanItem(item.id, { proposed_start: editStart.value, proposed_end: editEnd.value })
    editingId.value = null
    await loadPlan()
    ui.notify('Time updated in the draft plan', 'success')
  } catch (err) {
    itemErrors.value = { ...itemErrors.value, [item.id]: String(err?.message || 'Could not update the time.') }
  } finally {
    itemBusyId.value = null
  }
}

async function acceptItem(item) {
  if (itemBusyId.value) return
  if (!item.proposed_start) {
    startEdit(item)
    itemErrors.value = { ...itemErrors.value, [item.id]: 'Choose a start and end time before accepting this task.' }
    return
  }
  itemBusyId.value = item.id
  itemErrors.value = { ...itemErrors.value, [item.id]: '' }
  try {
    await acceptDailyPlanItem(item.id)
    await loadPlan()
    ui.notify('Added to your schedule', 'success')
  } catch (err) {
    itemErrors.value = { ...itemErrors.value, [item.id]: String(err?.message || 'Could not schedule this item.') }
  } finally {
    itemBusyId.value = null
  }
}

async function dismissItem(item) {
  if (itemBusyId.value) return
  itemBusyId.value = item.id
  itemErrors.value = { ...itemErrors.value, [item.id]: '' }
  try {
    await dismissDailyPlanItem(item.id)
    await loadPlan()
  } catch (err) {
    itemErrors.value = { ...itemErrors.value, [item.id]: String(err?.message || 'Could not dismiss this item.') }
  } finally {
    itemBusyId.value = null
  }
}

watch(selectedDate, value => {
  if (!isValidISO(value)) return
  loadPlan()
})

onMounted(() => {
  ai.refresh(true)
  loadPlan()
})
</script>

<style scoped>
.ai-plan-actions__buttons {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
}
.ai-local-hint {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin-top: 10px;
  font-size: 0.72rem;
  line-height: 1.45;
  color: var(--text-soft);
  background: var(--surface-muted);
  padding: 8px 10px;
  border-radius: 12px;
}
.ai-loading {
  display: grid;
  justify-items: center;
  gap: 10px;
  padding: 28px 0;
}
.ai-plan-summary {
  font-size: 0.88rem;
  line-height: 1.55;
  margin-top: 9px;
  color: var(--tone-ink, var(--text));
}
.ai-count-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 7px;
  margin-top: 12px;
}
.ai-count {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 8px 4px;
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.32);
  text-align: center;
}
.ai-count__value {
  font-size: 0.98rem;
  font-weight: 800;
  line-height: 1.1;
  color: var(--tone-ink, var(--text));
}
.ai-count__label {
  font-size: 0.6rem;
  font-weight: 700;
  line-height: 1.25;
  color: var(--tone-ink-soft, var(--text-soft));
}
.ai-warnings {
  margin-top: 10px;
  display: grid;
  gap: 5px;
}
.ai-warning {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  font-size: 0.72rem;
  font-weight: 600;
  line-height: 1.45;
  color: var(--tone-ink, var(--text));
  background: rgba(255, 255, 255, 0.3);
  padding: 7px 9px;
  border-radius: 12px;
}
.ai-plan-item {
  border-radius: 20px;
}
.ai-plan-item--fixed {
  background: var(--surface) !important;
}
.ai-plan-item--accepted {
  box-shadow: var(--clay-shadow-sm), 0 0 0 2px var(--mint);
}
.ai-plan-item--dismissed {
  opacity: 0.6;
}
.ai-plan-item__title {
  font-size: 0.88rem;
  font-weight: 800;
  line-height: 1.3;
  overflow-wrap: anywhere;
}
.ai-plan-item__why {
  font-size: 0.76rem;
  line-height: 1.5;
  color: var(--text-soft);
  margin-top: 6px;
}
.ai-plan-item__time {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 3px;
  flex-shrink: 0;
}
.ai-time-pill {
  display: inline-block;
  padding: 4px 9px;
  border-radius: 999px;
  background: var(--surface-muted);
  font-size: 0.68rem;
  font-weight: 800;
  white-space: nowrap;
  color: var(--text);
}
.ai-lock {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 3px 7px;
  border-radius: 999px;
  background: var(--surface-muted);
  color: var(--text-soft);
  font-size: 0.63rem;
  font-weight: 800;
}
.ai-accepted {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 3px 7px;
  border-radius: 999px;
  background: var(--mint);
  color: var(--tone-ink);
  font-size: 0.63rem;
  font-weight: 800;
}
.ai-plan-item__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
  margin-top: 10px;
}
.ai-edit-time {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  margin-top: 10px;
  padding: 10px;
  border-radius: 16px;
  background: var(--surface-muted);
}
.ai-edit-time__buttons {
  grid-column: 1 / -1;
  display: flex;
  justify-content: flex-end;
  gap: 7px;
}
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
@media (max-width: 380px) {
  .ai-count-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
