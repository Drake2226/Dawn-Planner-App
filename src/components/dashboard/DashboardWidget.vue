<template>
  <article
    class="clay-card dash-widget"
    :class="[
      `dash-widget--${widget.size}`,
      { 'is-editing': editing, 'is-compact': widget.config?.compact, 'is-hidden-widget': widget.hidden }
    ]"
  >
    <header class="dash-widget__head">
      <div class="dash-widget__heading">
        <span class="icon-bubble icon-bubble--sm dash-widget__icon">
          <AppIcon :name="definition?.icon || 'sparkles'" :size="17" />
        </span>
        <div class="dash-widget__titles">
          <h3 class="dash-widget__title">{{ definition?.title || widget.type }}</h3>
          <p v-if="definition?.category" class="dash-widget__category">{{ categoryLabel }}</p>
        </div>
      </div>
      <div v-if="editing" class="dash-widget__controls">
        <button type="button" class="drag-handle" aria-label="Drag to reorder" title="Drag to reorder">
          <GripVertical :size="16" />
        </button>
        <button type="button" class="mini-icon-btn" aria-label="Move up" :disabled="!canMoveUp" @click="$emit('move', -1)">
          <ChevronUp :size="15" />
        </button>
        <button type="button" class="mini-icon-btn" aria-label="Move down" :disabled="!canMoveDown" @click="$emit('move', 1)">
          <ChevronDown :size="15" />
        </button>
        <button type="button" class="mini-icon-btn" aria-label="Widget settings" @click="$emit('configure')">
          <Settings2 :size="15" />
        </button>
        <button
          v-if="definition?.supportedSizes?.length > 1"
          type="button"
          class="mini-icon-btn"
          :aria-label="widget.size === 'wide' ? 'Make widget small' : 'Make widget wide'"
          :title="widget.size === 'wide' ? 'Make small' : 'Make wide'"
          @click="$emit('resize')"
        >
          <Minimize2 v-if="widget.size === 'wide'" :size="15" />
          <Maximize2 v-else :size="15" />
        </button>
        <button
          type="button"
          class="mini-icon-btn"
          :aria-label="widget.hidden ? 'Show widget' : 'Hide widget'"
          :title="widget.hidden ? 'Show widget' : 'Hide widget'"
          @click="$emit('toggle-hidden')"
        >
          <Eye v-if="widget.hidden" :size="15" />
          <EyeOff v-else :size="15" />
        </button>
        <button type="button" class="mini-icon-btn mini-icon-btn--danger" aria-label="Remove widget" @click="$emit('remove')">
          <X :size="15" />
        </button>
      </div>
    </header>

    <div class="dash-widget__body">
      <div v-if="widget.hidden && !editing" class="dash-widget__hidden-note">Hidden</div>
      <div v-else-if="loading && !data" class="dash-skeleton" aria-label="Loading widget">
        <span class="dash-skeleton__line dash-skeleton__line--lg"></span>
        <span class="dash-skeleton__line"></span>
        <span class="dash-skeleton__line dash-skeleton__line--sm"></span>
      </div>
      <div v-else-if="data?.error" class="dash-widget__message">
        <p class="tiny">{{ data.error }}</p>
        <button type="button" class="btn btn-sm" @click="load">Try again</button>
      </div>

      <template v-else-if="data?.pomodoro">
        <div class="pomodoro">
          <p class="pomodoro__time">{{ pomodoroDisplay }}</p>
          <p class="tiny">
            {{ data.pomodoro.active ? (data.pomodoro.active.status === 'paused' ? 'Paused' : 'Focus in progress') : 'Pomodoro timer' }}
          </p>
          <div class="pomodoro__actions">
            <template v-if="!data.pomodoro.active">
              <button type="button" class="btn btn-primary btn-sm" :disabled="busy" @click="startPomodoro">
                <Play :size="15" /> Start focus
              </button>
            </template>
            <template v-else-if="data.pomodoro.active.status === 'running'">
              <button type="button" class="btn btn-sm" :disabled="busy" @click="pausePomodoro">
                <Pause :size="15" /> Pause
              </button>
              <button type="button" class="btn btn-sm" :disabled="busy" @click="completePomodoro">
                <Check :size="15" /> Finish
              </button>
            </template>
            <template v-else>
              <button type="button" class="btn btn-primary btn-sm" :disabled="busy" @click="resumePomodoro">
                <Play :size="15" /> Resume
              </button>
              <button type="button" class="btn btn-sm" :disabled="busy" @click="cancelPomodoro">Stop</button>
            </template>
          </div>
          <button type="button" class="text-link pomodoro__link" @click="router.push('/productivity')">Open Productivity Center</button>
        </div>
      </template>

      <template v-else-if="data">
        <div v-if="data.metrics?.length" class="dash-metrics">
          <div v-for="metric in data.metrics" :key="metric.label" class="dash-metric" :class="metric.tone ? `tone-${metric.tone}` : ''">
            <p class="dash-metric__label">{{ metric.label }}</p>
            <p class="dash-metric__value">{{ metric.value }}</p>
            <p v-if="metric.hint" class="dash-metric__hint">{{ metric.hint }}</p>
          </div>
        </div>

        <div v-if="data.progress?.length" class="dash-progress-list">
          <div v-for="row in data.progress" :key="row.label" class="dash-progress-row">
            <div class="row-between">
              <span class="dash-progress-row__label">{{ row.label }}</span>
              <span v-if="row.meta" class="dash-progress-row__meta">{{ row.meta }}</span>
              <span v-else class="dash-progress-row__meta">{{ Math.round(row.percent || 0) }}%</span>
            </div>
            <ProgressBar :value="row.percent || 0" :height="8" :aria-label="`${row.label} progress`" />
          </div>
        </div>

        <div v-if="data.bars?.length" class="dash-bars">
          <template v-if="widget.config?.chartType === 'list'">
            <div v-for="bar in data.bars" :key="bar.label" class="dash-bar-row">
              <span class="truncate">{{ bar.label }}</span>
              <span class="strong">{{ bar.display ?? bar.value }}</span>
            </div>
          </template>
          <template v-else>
            <div v-for="bar in data.bars" :key="bar.label" class="dash-bar">
              <div class="dash-bar__top">
                <span class="truncate">{{ bar.label }}</span>
                <span class="dash-bar__value">{{ bar.display ?? bar.value }}</span>
              </div>
              <div class="dash-bar__track">
                <div class="dash-bar__fill" :style="{ width: barWidth(bar) }"></div>
              </div>
            </div>
          </template>
        </div>

        <div v-if="data.items?.length" class="dash-items">
          <component
            :is="item.path ? 'button' : 'div'"
            v-for="(item, index) in visibleItems(data.items)"
            :key="`${item.title}-${index}`"
            :type="item.path ? 'button' : undefined"
            class="dash-item"
            :class="{ 'dash-item--static': !item.path }"
            @click="item.path ? openItem(item) : null"
          >
            <span class="dash-item__dot" :class="item.tone ? `tone-${item.tone}` : ''"></span>
            <span class="dash-item__main">
              <span class="dash-item__title truncate">{{ item.title }}</span>
              <span v-if="item.subtitle" class="dash-item__sub truncate">{{ item.subtitle }}</span>
              <span v-if="item.meta" class="dash-item__meta">{{ item.meta }}</span>
            </span>
            <span v-if="item.badge" class="badge dash-item__badge">{{ item.badge }}</span>
            <ChevronRight v-if="item.path" :size="15" class="dash-item__chevron" />
          </component>
        </div>

        <p v-if="data.text" class="dash-widget__text">{{ data.text }}</p>

        <button v-if="data.action?.path" type="button" class="text-link dash-widget__action" @click="openItem(data.action)">
          {{ data.action.label || 'Open' }} <ChevronRight :size="14" />
        </button>

        <p v-if="showEmpty" class="dash-widget__empty">{{ data.empty }}</p>
      </template>
    </div>
  </article>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  GripVertical, ChevronUp, ChevronDown, Settings2, Minimize2, Maximize2, Eye, EyeOff, X,
  ChevronRight, Play, Pause, Check
} from 'lucide-vue-next'
import AppIcon from 'src/components/AppIcon.vue'
import ProgressBar from 'src/components/ProgressBar.vue'
import { WIDGET_CATEGORIES, WIDGET_MAP } from 'src/utils/dashboardRegistry'
import { loadWidgetData } from 'src/services/DashboardWidgetData'
import {
  loadFocusConfig, startSession, pauseSession, resumeSession, completeSession, cancelSession
} from 'src/services/FocusService'
import { parseLocalDateTime } from 'src/utils/dates'
import { useUiStore } from 'src/stores/ui'
import { useSettingsStore } from 'src/stores/settings'
import { piniaInstance } from 'src/stores'

const props = defineProps({
  widget: { type: Object, required: true },
  editing: { type: Boolean, default: false },
  index: { type: Number, default: 0 },
  total: { type: Number, default: 1 }
})
defineEmits(['configure', 'remove', 'resize', 'toggle-hidden', 'move'])

const router = useRouter()
const ui = useUiStore()
const settings = useSettingsStore(piniaInstance)

const definition = computed(() => WIDGET_MAP[props.widget.type] || null)
const categoryLabel = computed(() => {
  const category = WIDGET_CATEGORIES.find(item => item.id === definition.value?.category)
  return category?.label || ''
})
const canMoveUp = computed(() => props.index > 0)
const canMoveDown = computed(() => props.index < props.total - 1)

const data = ref(null)
const loading = ref(false)
const busy = ref(false)
const now = ref(Date.now())
let tickTimer = null
let finishing = false

async function load() {
  loading.value = true
  try {
    data.value = await loadWidgetData(props.widget)
  } finally {
    loading.value = false
  }
}

function visibleItems(items) {
  const limit = Number(props.widget.config?.limit)
  return Number.isFinite(limit) && limit > 0 ? items.slice(0, limit) : items
}

function barWidth(bar) {
  const values = (data.value?.bars || []).map(item => Number(item.value) || 0)
  const max = Math.max(1, ...values)
  return `${Math.max(3, Math.round((Number(bar.value) / max) * 100))}%`
}

function showEmpty() {
  const value = data.value
  if (!value?.empty) return false
  const hasMetrics = value.metrics?.length
  const hasProgress = value.progress?.length
  const hasBars = value.bars?.length
  const hasItems = value.items?.length
  return !hasMetrics && !hasProgress && !hasBars && !hasItems && !value.text
}

function openItem(item) {
  if (!item?.path) return
  router.push(item.query ? { path: item.path, query: item.query } : item.path)
}

// ----- Pomodoro timer -----
const pomodoroDisplay = computed(() => {
  const active = data.value?.pomodoro?.active
  let seconds
  if (!active) {
    seconds = (Number(data.value?.pomodoro?.minutes) || 25) * 60
  } else if (active.status === 'running') {
    const target = parseLocalDateTime(active.target_end_at)
    seconds = target ? Math.max(0, Math.round((target.getTime() - now.value) / 1000)) : (Number(active.remaining_seconds) || 0)
  } else {
    seconds = Number(active.remaining_seconds) || 0
  }
  const mins = Math.floor(seconds / 60)
  const secs = seconds % 60
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
})

function tick() {
  const active = data.value?.pomodoro?.active
  if (!active || active.status !== 'running') {
    now.value = active ? now.value : Date.now()
    return
  }
  now.value = Date.now()
  if (pomodoroDisplay.value === '00:00' && !finishing) {
    finishing = true
    completePomodoro().finally(() => { finishing = false })
  }
}

async function focusAction(action, successMessage) {
  if (busy.value) return
  busy.value = true
  try {
    await action()
    if (successMessage) ui.notify(successMessage)
    ui.bump()
    await load()
  } catch (error) {
    ui.notify(error?.message || 'Focus timer could not be updated.', 'error')
  } finally {
    busy.value = false
  }
}

function startPomodoro() {
  const minutes = Math.min(120, Math.max(1, Number(props.widget.config?.focusMinutes) || 25))
  return focusAction(async () => {
    const cfg = await loadFocusConfig()
    await startSession({
      plannedSeconds: minutes * 60,
      config: { ...cfg, notifications: Boolean(props.widget.config?.notify) }
    })
  }, 'Focus session started')
}

function pausePomodoro() {
  return focusAction(() => pauseSession(data.value.pomodoro.active.id))
}

function resumePomodoro() {
  return focusAction(() => resumeSession(data.value.pomodoro.active.id))
}

function completePomodoro() {
  return focusAction(() => completeSession(data.value.pomodoro.active.id), 'Focus session complete')
}

function cancelPomodoro() {
  return focusAction(() => cancelSession(data.value.pomodoro.active.id), 'Focus session stopped')
}

onMounted(() => {
  load()
  tickTimer = setInterval(tick, 1000)
})

onBeforeUnmount(() => {
  clearInterval(tickTimer)
})

watch(
  () => JSON.stringify(props.widget.config || {}),
  () => load()
)
watch(() => ui.tick, () => {
  if (!props.editing) load()
})
watch(() => settings.currency, () => load())
</script>

<style scoped>
.dash-widget {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px 15px;
  border-radius: 22px;
  min-width: 0;
  transition: opacity 0.18s ease, box-shadow 0.18s ease, transform 0.18s ease;
}

.dash-widget--wide {
  grid-column: span 2;
}

.dash-widget.is-editing {
  box-shadow: var(--clay-inset), 0 0 0 2px rgba(169, 120, 98, 0.18);
}

.dash-widget.is-hidden-widget {
  opacity: 0.6;
}

.dash-widget__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}

.dash-widget__heading {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
}

.dash-widget__icon {
  flex-shrink: 0;
  background: var(--surface-strong);
  color: var(--tone-ink);
}

.dash-widget__titles {
  min-width: 0;
}

.dash-widget__title {
  margin: 0;
  font-size: 0.9rem;
  font-weight: 800;
  line-height: 1.2;
  color: var(--text);
}

.dash-widget__category {
  margin: 2px 0 0;
  font-size: 0.66rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--text-soft);
}

.dash-widget__controls {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 4px;
  flex-shrink: 0;
}

.mini-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 27px;
  height: 27px;
  border: 0;
  border-radius: 9px;
  background: var(--surface-strong);
  color: var(--text-soft);
  cursor: pointer;
}

.mini-icon-btn:disabled {
  opacity: 0.35;
  cursor: default;
}

.mini-icon-btn--danger {
  color: var(--danger, #c25b5b);
}

.drag-handle {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 27px;
  border: 0;
  background: transparent;
  color: var(--text-faint);
  cursor: grab;
  touch-action: none;
}

.dash-widget__body {
  min-width: 0;
}

.dash-widget__message {
  display: flex;
  flex-direction: column;
  gap: 6px;
  align-items: flex-start;
}

.dash-metrics {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(96px, 1fr));
  gap: 8px;
}

.dash-metric {
  padding: 9px 10px;
  border-radius: 15px;
  background: var(--surface-strong);
  min-width: 0;
}

.dash-metric.tone-mint { background: color-mix(in srgb, var(--mint) 38%, transparent); }
.dash-metric.tone-sky { background: color-mix(in srgb, var(--sky) 38%, transparent); }
.dash-metric.tone-lavender { background: color-mix(in srgb, var(--lavender) 38%, transparent); }
.dash-metric.tone-butter { background: color-mix(in srgb, var(--butter) 42%, transparent); }
.dash-metric.tone-rose { background: color-mix(in srgb, var(--rose) 38%, transparent); }

.dash-metric__label {
  margin: 0;
  font-size: 0.66rem;
  font-weight: 700;
  color: var(--text-soft);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dash-metric__value {
  margin: 3px 0 0;
  font-size: 1.02rem;
  font-weight: 800;
  color: var(--text);
  font-variant-numeric: tabular-nums;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dash-metric__hint {
  margin: 2px 0 0;
  font-size: 0.66rem;
  color: var(--text-soft);
}

.dash-progress-list,
.dash-bars,
.dash-items {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.dash-progress-list {
  margin-top: 10px;
}

.dash-progress-row {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.dash-progress-row__label {
  font-size: 0.78rem;
  font-weight: 700;
  color: var(--text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dash-progress-row__meta {
  font-size: 0.68rem;
  color: var(--text-soft);
  flex-shrink: 0;
}

.dash-bar-row {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  font-size: 0.78rem;
  color: var(--text);
}

.dash-bar {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.dash-bar__top {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  font-size: 0.74rem;
  color: var(--text-soft);
}

.dash-bar__value {
  font-weight: 700;
  color: var(--text);
  flex-shrink: 0;
}

.dash-bar__track {
  height: 8px;
  border-radius: 999px;
  background: var(--input-bg);
  overflow: hidden;
}

.dash-bar__fill {
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--lavender), var(--sky));
  transition: width 0.3s ease;
}

.dash-items {
  margin-top: 2px;
}

.dash-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 7px 6px;
  border: 0;
  border-radius: 12px;
  background: transparent;
  text-align: left;
  color: var(--text);
  font: inherit;
  cursor: pointer;
  transition: background 0.15s ease;
}

.dash-item:not(.dash-item--static):hover,
.dash-item:not(.dash-item--static):focus-visible {
  background: var(--surface-strong);
  outline: none;
}

.dash-item--static {
  cursor: default;
}

.dash-item__dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--lavender);
  flex-shrink: 0;
}

.dash-item__dot.tone-mint { background: #8fcfae; }
.dash-item__dot.tone-sky { background: #9cc4ec; }
.dash-item__dot.tone-lavender { background: #b9a9e6; }
.dash-item__dot.tone-butter { background: #e6c877; }
.dash-item__dot.tone-rose { background: #e6a0a0; }

.dash-item__main {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1;
}

.dash-item__title {
  font-size: 0.79rem;
  font-weight: 700;
}

.dash-item__sub,
.dash-item__meta {
  font-size: 0.68rem;
  color: var(--text-soft);
}

.dash-item__badge {
  flex-shrink: 0;
  max-width: 45%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dash-item__chevron {
  color: var(--text-faint);
  flex-shrink: 0;
}

.dash-widget__text {
  margin: 8px 0 0;
  font-size: 0.76rem;
  color: var(--text-soft);
  line-height: 1.4;
}

.dash-widget__action {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  margin-top: 8px;
  padding: 0;
  border: 0;
  background: transparent;
  font: inherit;
  font-size: 0.76rem;
  font-weight: 700;
  color: var(--tone-ink, var(--text));
  cursor: pointer;
}

.dash-widget__empty {
  margin: 6px 0 0;
  font-size: 0.74rem;
  color: var(--text-soft);
}

.dash-widget__hidden-note {
  font-size: 0.72rem;
  color: var(--text-faint);
}

.dash-skeleton {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 4px 0;
}

.dash-skeleton__line {
  display: block;
  height: 10px;
  width: 82%;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--surface-strong), var(--input-bg), var(--surface-strong));
  background-size: 200% 100%;
  animation: dash-shimmer 1.2s linear infinite;
}

.dash-skeleton__line--lg { height: 22px; width: 55%; }
.dash-skeleton__line--sm { width: 40%; }

@keyframes dash-shimmer {
  from { background-position: 200% 0; }
  to { background-position: -200% 0; }
}

.pomodoro {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 4px 0 2px;
  text-align: center;
}

.pomodoro__time {
  margin: 0;
  font-size: 2rem;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.02em;
  color: var(--text);
}

.pomodoro__actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 6px;
  margin-top: 6px;
}

.pomodoro__link {
  margin-top: 4px;
  border: 0;
  background: transparent;
  font: inherit;
  font-size: 0.72rem;
  font-weight: 700;
  cursor: pointer;
}

.is-compact .dash-widget__category {
  display: none;
}

.is-compact .dash-items {
  gap: 3px;
}

.is-compact .dash-item {
  padding: 4px 4px;
}

@media (max-width: 640px) {
  .dash-widget--wide {
    grid-column: span 1;
  }
}
</style>
