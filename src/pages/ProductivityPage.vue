<template>
  <q-page class="page page--with-fab">
    <PageHeader title="Productivity Center" subtitle="Focus, prioritize, schedule and create tasks." />

    <SegmentedControl v-model="tab" :options="tabOptions" aria-label="Productivity sections" class="productivity-tabs" />

    <!-- FOCUS -->
    <section v-if="tab === 'focus'" class="stack">
      <ClayCard padding="md" class="focus-card">
        <div class="focus-ring">
          <p class="focus-time">{{ formatTime(displayRemaining) }}</p>
          <p class="focus-type">{{ sessionTypeLabel }}</p>
          <p class="focus-progress">{{ completedSessions }} sessions done</p>
        </div>

        <div class="focus-actions">
          <button v-if="!activeSession" type="button" class="btn btn-primary focus-main-action" @click="startFocus">Start focus</button>
          <button v-else-if="activeSession.status === 'running'" type="button" class="btn btn-soft focus-main-action" @click="pauseFocus">Pause</button>
          <button v-else-if="activeSession.status === 'paused'" type="button" class="btn btn-primary focus-main-action" @click="resumeFocus">Resume</button>
          <button v-if="activeSession" type="button" class="btn btn-ghost" @click="skipFocus">Skip</button>
          <button v-if="activeSession" type="button" class="btn btn-ghost" @click="stopFocus">Stop</button>
        </div>

        <label class="field focus-task-field">
          <span class="field-label">Associated task (optional)</span>
          <select v-model="selectedTaskId" class="field-select" :disabled="!!activeSession">
            <option value="">None</option>
            <option v-for="t in tasks" :key="t.id" :value="t.id">{{ t.title }}</option>
          </select>
        </label>

        <button
          type="button"
          class="settings-toggle"
          :aria-expanded="sessionSettingsOpen"
          aria-controls="focus-settings"
          @click="sessionSettingsOpen = !sessionSettingsOpen"
        >
          <span class="settings-toggle__label">
            <SlidersHorizontal :size="16" />
            Session settings
          </span>
          <ChevronDown :size="17" :class="{ 'is-open': sessionSettingsOpen }" />
        </button>

        <div v-show="sessionSettingsOpen" id="focus-settings" class="focus-settings">
          <div class="focus-settings__grid">
            <label class="field">
              <span class="field-label">Focus (min)</span>
              <input v-model.number="cfg.focusMinutes" type="number" min="1" max="120" class="field-input" />
            </label>
            <label class="field">
              <span class="field-label">Short break</span>
              <input v-model.number="cfg.shortBreakMinutes" type="number" min="1" max="60" class="field-input" />
            </label>
            <label class="field">
              <span class="field-label">Long break</span>
              <input v-model.number="cfg.longBreakMinutes" type="number" min="1" max="60" class="field-input" />
            </label>
          </div>
          <button type="button" class="btn btn-soft btn-sm" @click="saveCfg">Save settings</button>
        </div>
      </ClayCard>
    </section>

    <!-- TASKS -->
    <section v-else-if="tab === 'tasks'" class="stack">
      <div class="task-toolbar">
        <SegmentedControl v-model="taskView" :options="taskViewOptions" aria-label="Task view" class="task-view-tabs" />
        <button type="button" class="btn btn-soft btn-sm quick-task-btn" @click="openQuickTask">
          <Wand2 :size="15" /> Quick task
        </button>
      </div>

      <!-- MATRIX -->
      <div v-if="taskView === 'matrix'" class="matrix-grid">
        <ClayCard
          v-for="q in quadrants"
          :key="q.key"
          :tone="q.tone"
          padding="sm"
          flat
          class="matrix-quadrant"
          @dragover.prevent
          @drop="onDrop($event, q.key)"
        >
          <div class="matrix-head">
            <span class="matrix-dot" :style="{ background: q.color }"></span>
            <strong>{{ q.label }}</strong>
            <span class="badge">{{ matrixCounts[q.key] || 0 }}</span>
          </div>
          <p class="tiny muted matrix-description">{{ q.description }}</p>
          <div class="matrix-tasks">
            <ClayCard
              v-for="t in matrixTasksByQuadrant(q.key)"
              :key="t.id"
              padding="sm"
              flat
              class="matrix-card"
              draggable="true"
              @dragstart="onDragStart($event, t)"
            >
              <div class="matrix-card__head">
                <span class="strong clamp-2">{{ t.title }}</span>
                <span class="badge" :class="`badge--${t.priority}`">{{ t.priority }}</span>
              </div>
              <p v-if="taskMeta(t)" class="tiny muted task-meta">{{ taskMeta(t) }}</p>
              <div class="matrix-flags">
                <button
                  type="button"
                  class="matrix-flag"
                  :class="{ 'is-active': t._urgent }"
                  :aria-pressed="!!t._urgent"
                  @click="toggleUrgent(t)"
                >
                  <Check v-if="t._urgent" :size="12" /> Urgent
                </button>
                <button
                  type="button"
                  class="matrix-flag"
                  :class="{ 'is-active': t._important }"
                  :aria-pressed="!!t._important"
                  @click="toggleImportant(t)"
                >
                  <Check v-if="t._important" :size="12" /> Important
                </button>
              </div>
            </ClayCard>
            <EmptyState
              v-if="!matrixTasksByQuadrant(q.key).length"
              class="compact-empty"
              :icon="Grid3x3"
              title="No tasks"
              text="Drop tasks here."
            />
          </div>
        </ClayCard>
      </div>

      <!-- KANBAN -->
      <template v-else>
        <div class="kanban-board hide-scrollbar">
          <ClayCard
            v-for="col in kanbanColumns"
            :key="col.id"
            padding="md"
            :tone="col.tone || 'sky'"
            class="kanban-column"
            @dragover.prevent
            @drop="onKanbanDrop($event, col.id)"
          >
            <div class="kanban-col-head">
              <span class="kanban-dot" :style="{ background: col.color }"></span>
              <strong>{{ col.name }}</strong>
              <span class="badge">{{ (col.tasks || []).length }}</span>
            </div>
            <div class="kanban-cards">
              <ClayCard
                v-for="t in col.tasks"
                :key="t.id"
                padding="sm"
                flat
                class="kanban-card"
                draggable="true"
                @dragstart="onKanbanDragStart($event, t)"
              >
                <p class="strong clamp-2">{{ t.title }}</p>
                <p v-if="taskMeta(t)" class="tiny muted task-meta">{{ taskMeta(t) }}</p>
                <p v-if="t.description" class="tiny muted clamp-2">{{ t.description.slice(0, 60) }}</p>
                <div class="kanban-card__badges">
                  <span class="badge" :class="`badge--${t.priority}`">{{ t.priority }}</span>
                  <span v-if="t.due_date && t.due_date < today" class="badge badge--rose">Overdue</span>
                </div>
              </ClayCard>
              <EmptyState
                v-if="!(col.tasks || []).length"
                class="compact-empty"
                :icon="Columns3"
                title="Empty"
                text="Drop tasks here."
              />
            </div>
          </ClayCard>

          <ClayCard padding="md" class="kanban-new-column">
            <p class="eyebrow">New list</p>
            <p class="list-title kanban-new-column__title">Add a column</p>
            <input
              v-model="newColumnName"
              class="field-input"
              placeholder="Column name"
              aria-label="New column name"
              @keyup.enter="addColumn"
            />
            <button type="button" class="btn btn-soft btn-sm btn-block" :disabled="!newColumnName.trim()" @click="addColumn">
              <Plus :size="15" /> Add column
            </button>
          </ClayCard>
        </div>
        <div v-if="kanbanColumns.length > 2" class="kanban-scroll-hint">
          <ChevronRight :size="14" /> Swipe sideways to see every column
        </div>
      </template>
    </section>

    <!-- SCHEDULE -->
    <section v-else-if="tab === 'schedule'" class="stack">
      <div class="view-head">
        <div>
          <p class="eyebrow">Today</p>
          <h2 class="section-title">Time blocks</h2>
        </div>
        <button type="button" class="btn btn-soft btn-sm" @click="openBlockSheet">
          <Plus :size="15" /> New block
        </button>
      </div>

      <p v-if="blockConflictMsg" class="form-error" role="status">
        <CalendarClock :size="16" />
        <span>{{ blockConflictMsg }}</span>
      </p>

      <ClayCard padding="md">
        <div v-if="todayBlocks.length" class="block-list">
          <div v-for="b in todayBlocks" :key="b.id" class="block-row">
            <div class="block-time">
              <span>{{ time(b.start_at) }}</span>
              <span class="block-time__end">{{ time(b.end_at) }}</span>
            </div>
            <div class="grow">
              <p class="list-title">{{ b.title }}</p>
              <p v-if="taskTitle(b.task_id)" class="tiny muted">{{ taskTitle(b.task_id) }}</p>
            </div>
            <button type="button" class="icon-btn icon-btn--sm" aria-label="Remove time block" @click="removeBlock(b.id)">
              <Trash2 :size="16" />
            </button>
          </div>
        </div>
        <EmptyState
          v-else
          :icon="CalendarClock"
          title="No blocks yet"
          text="Reserve a window for focused work today."
          action-label="New block"
          @action="openBlockSheet"
        />
      </ClayCard>
    </section>

    <!-- INSIGHTS -->
    <section v-else-if="tab === 'insights'" class="stack">
      <div class="stat-grid">
        <StatTile
          label="Focus today"
          :value="`${Math.round(focusStats.todaySeconds / 60)} min`"
          :icon="Timer"
          tone="sky"
          :hint="`${focusStats.todaySessions} sessions`"
        />
        <StatTile
          label="Focus this week"
          :value="`${Math.round(focusStats.weekSeconds / 60)} min`"
          :icon="BarChart3"
          tone="lavender"
          :hint="`${focusStats.weekSessions} sessions`"
        />
        <StatTile
          label="Active priorities"
          :value="matrixTasks.length"
          :icon="Grid3x3"
          tone="butter"
          hint="Tasks in the matrix"
        />
        <StatTile
          label="Blocks today"
          :value="todayBlocks.length"
          :icon="CalendarClock"
          tone="mint"
          hint="Scheduled windows"
        />
      </div>

      <div class="insights-grid">
        <ClayCard padding="md" class="insight-card">
          <div class="insight-head">
            <div>
              <p class="eyebrow">Eisenhower</p>
              <h3 class="section-title">Priority matrix</h3>
            </div>
            <span class="badge">{{ totalMatrixTasks }} tasks</span>
          </div>
          <div class="matrix-summary">
            <div v-for="q in quadrants" :key="q.key" class="matrix-summary__row">
              <div class="row-between">
                <span class="matrix-summary__label">
                  <span class="matrix-dot" :style="{ background: q.color }"></span>
                  {{ q.label }}
                </span>
                <span class="strong">{{ matrixCounts[q.key] || 0 }}</span>
              </div>
              <ProgressBar :value="matrixPercent(q.key)" :height="6" :color="q.color" />
            </div>
          </div>
        </ClayCard>

        <ClayCard padding="md" class="insight-card">
          <div class="insight-head">
            <div>
              <p class="eyebrow">At a glance</p>
              <h3 class="section-title">Workload</h3>
            </div>
          </div>
          <div class="insight-list">
            <div class="insight-row">
              <span>Total focus</span>
              <span class="strong">{{ totalFocusMinutes }} min</span>
            </div>
            <div class="insight-row">
              <span>Total sessions</span>
              <span class="strong">{{ focusStats.totalSessions }}</span>
            </div>
            <div class="insight-row">
              <span>Average session</span>
              <span class="strong">{{ averageFocusMinutes }} min</span>
            </div>
            <div class="insight-row">
              <span>Tasks on board</span>
              <span class="strong">{{ tasks.length }}</span>
            </div>
            <div class="insight-row">
              <span>Kanban columns</span>
              <span class="strong">{{ kanbanColumns.length }}</span>
            </div>
            <div class="insight-row">
              <span>Blocks today</span>
              <span class="strong">{{ todayBlocks.length }}</span>
            </div>
          </div>
        </ClayCard>
      </div>
    </section>

    <!-- TIME BLOCK SHEET -->
    <ClaySheet v-model="blockSheetOpen" title="New time block" subtitle="Reserve a window for focused work.">
      <div class="stack-sm">
        <label class="field">
          <span class="field-label">Title</span>
          <input v-model="blockForm.title" class="field-input" placeholder="What are you working on?" />
        </label>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Start</span>
            <input v-model="blockForm.start_at" type="datetime-local" class="field-input" />
          </label>
          <label class="field">
            <span class="field-label">End</span>
            <input v-model="blockForm.end_at" type="datetime-local" class="field-input" />
          </label>
        </div>
        <label class="field">
          <span class="field-label">Task (optional)</span>
          <select v-model="blockForm.task_id" class="field-select">
            <option value="">None</option>
            <option v-for="t in tasks" :key="t.id" :value="t.id">{{ t.title }}</option>
          </select>
        </label>
        <p v-if="blockFormError" class="form-error" role="alert">{{ blockFormError }}</p>
      </div>
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="blockSheetOpen = false">Cancel</button>
        <button type="button" class="btn btn-primary" :disabled="blockSaving" @click="addBlock">
          <LoaderCircle v-if="blockSaving" :size="16" class="spin" />
          Add block
        </button>
      </template>
    </ClaySheet>

    <ConflictWarningDialog
      v-model="blockConflictOpen"
      :conflicts="blockConflicts"
      :candidate="blockCandidate"
      :busy="blockSaving"
      context="time block"
      @save-anyway="saveBlockAnyway"
      @adjust="blockConflictOpen = false"
      @apply-slot="applyBlockSlot"
    />

    <!-- QUICK TASK SHEET -->
    <ClaySheet v-model="quickTaskOpen" title="Quick task" subtitle="Describe it naturally — we'll turn it into a structured task.">
      <div class="stack-sm">
        <label class="field">
          <span class="field-label">Describe your task</span>
          <textarea
            v-model="nlInput"
            class="field-textarea"
            rows="3"
            placeholder="Pay electricity bill tomorrow at 9 AM, high priority."
          ></textarea>
        </label>
        <button
          type="button"
          class="btn btn-primary btn-block"
          :disabled="!nlInput.trim() || parsingNl"
          @click="parseNl"
        >
          <Wand2 :size="17" /> {{ parsingNl ? 'Reading…' : 'Preview task' }}
        </button>

        <div v-if="nlPreview" class="preview-card">
          <p class="eyebrow">Review before saving</p>
          <label class="field">
            <span class="field-label">Title</span>
            <input v-model="nlPreview.title" class="field-input" />
          </label>
          <div class="field-row">
            <label class="field">
              <span class="field-label">Due date</span>
              <input v-model="nlPreview.due_date" type="date" class="field-input" />
            </label>
            <label class="field">
              <span class="field-label">Time</span>
              <input v-model="nlPreview.start_time" type="time" class="field-input" />
            </label>
          </div>
          <div class="field-row">
            <label class="field">
              <span class="field-label">Priority</span>
              <select v-model="nlPreview.priority" class="field-select">
                <option v-for="p in ['low', 'medium', 'high', 'urgent']" :key="p" :value="p">{{ p }}</option>
              </select>
            </label>
            <label class="field">
              <span class="field-label">Category</span>
              <input v-model="nlPreview.category" class="field-input" />
            </label>
          </div>
          <div class="field-row">
            <label class="field">
              <span class="field-label">Recurrence</span>
              <select v-model="nlPreview.recurrence" class="field-select">
                <option v-for="r in ['none', 'daily', 'weekdays', 'weekly', 'monthly']" :key="r" :value="r">{{ r }}</option>
              </select>
            </label>
            <label class="field">
              <span class="field-label">Tags</span>
              <input v-model.trim="nlPreview.tags" class="field-input" placeholder="work, errands" />
            </label>
          </div>
          <p v-if="nlInfo" class="tiny preview-info">{{ nlInfo }}</p>
        </div>
      </div>
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="quickTaskOpen = false">Cancel</button>
        <button type="button" class="btn btn-primary" :disabled="!nlPreview || savingNl" @click="confirmNl">
          {{ savingNl ? 'Saving…' : 'Save task' }}
        </button>
      </template>
    </ClaySheet>
  </q-page>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import {
  Timer, Grid3x3, Columns3, CalendarClock, BarChart3, ChevronRight, ChevronDown, Wand2, Plus,
  SlidersHorizontal, Trash2, Check, LoaderCircle
} from 'lucide-vue-next'
import PageHeader from 'src/components/PageHeader.vue'
import SegmentedControl from 'src/components/SegmentedControl.vue'
import ClayCard from 'src/components/ClayCard.vue'
import ClaySheet from 'src/components/ClaySheet.vue'
import EmptyState from 'src/components/EmptyState.vue'
import StatTile from 'src/components/StatTile.vue'
import ProgressBar from 'src/components/ProgressBar.vue'
import { useUiStore } from 'src/stores/ui'
import { useFormat } from 'src/composables/useFormat'
import * as FocusService from 'src/services/FocusService'
import * as PriorityMatrixService from 'src/services/PriorityMatrixService'
import * as KanbanService from 'src/services/KanbanService'
import * as TimeBlockService from 'src/services/TimeBlockService'
import ConflictWarningDialog from 'src/components/calendar/ConflictWarningDialog.vue'
import { acknowledgeConflicts } from 'src/services/ConflictService'
import * as NLService from 'src/services/NaturalLanguageTaskService'
import { listAllTasks } from 'src/database/repositories/taskRepository'
import { todayISO } from 'src/utils/dates'
import { newTaskKey } from 'src/utils/taskDedupe'

const ui = useUiStore()
const { time } = useFormat()

const tabOptions = [
  { value: 'focus', label: 'Focus', icon: Timer },
  { value: 'tasks', label: 'Tasks', icon: Grid3x3 },
  { value: 'schedule', label: 'Schedule', icon: CalendarClock },
  { value: 'insights', label: 'Insights', icon: BarChart3 }
]
const tab = ref('focus')

const taskViewOptions = [
  { value: 'matrix', label: 'Matrix', icon: Grid3x3 },
  { value: 'kanban', label: 'Kanban', icon: Columns3 }
]
const taskView = ref('matrix')

const tasks = ref([])
const today = todayISO()

async function loadTasks() {
  tasks.value = await listAllTasks()
}

function taskMeta(task) {
  return [task.category, task.due_date].filter(Boolean).join(' · ')
}

function taskTitle(id) {
  if (!id) return ''
  return tasks.value.find(task => String(task.id) === String(id))?.title || ''
}

// Focus
const cfg = ref({ focusMinutes: 25, shortBreakMinutes: 5, longBreakMinutes: 15, sessionsBeforeLongBreak: 4, autoStart: false, sound: true, vibration: true, notifications: true })
const activeSession = ref(null)
const selectedTaskId = ref('')
const remaining = ref(0)
const completedSessions = ref(0)
const sessionSettingsOpen = ref(false)
const focusStats = ref({ todaySeconds: 0, todaySessions: 0, weekSeconds: 0, weekSessions: 0, totalSeconds: 0, totalSessions: 0, averageSeconds: 0, byDay: [], byTask: [] })
const sessionTypeLabel = computed(() => {
  if (!activeSession.value) return 'Ready to focus'
  const t = activeSession.value.session_type
  if (t === 'short_break') return 'Short break'
  if (t === 'long_break') return 'Long break'
  return 'Focus session'
})
const displayRemaining = computed(() => {
  if (activeSession.value) return remaining.value
  return (Number(cfg.value.focusMinutes) || 25) * 60
})

let timerInterval = null
function startTimerLoop() {
  clearInterval(timerInterval)
  timerInterval = setInterval(() => {
    if (activeSession.value && activeSession.value.status === 'running') {
      remaining.value = FocusService.remainingSeconds(activeSession.value)
      if (remaining.value <= 0) {
        FocusService.completeSession(activeSession.value.id).then(() => {
          activeSession.value = null
          loadFocusStats()
        })
      }
    }
  }, 1000)
}

async function startFocus() {
  const planned = cfg.value.focusMinutes * 60
  const session = await FocusService.startSession({ taskId: selectedTaskId.value || null, sessionType: 'focus', plannedSeconds: planned, config: cfg.value })
  activeSession.value = session
  remaining.value = planned
  startTimerLoop()
}
async function pauseFocus() { activeSession.value = await FocusService.pauseSession(activeSession.value.id); clearInterval(timerInterval) }
async function resumeFocus() { activeSession.value = await FocusService.resumeSession(activeSession.value.id); startTimerLoop() }
async function skipFocus() { await FocusService.skipSession(activeSession.value.id); activeSession.value = null; clearInterval(timerInterval); remaining.value = 0 }
async function stopFocus() { await FocusService.cancelSession(activeSession.value.id); activeSession.value = null; clearInterval(timerInterval); remaining.value = 0 }
async function saveCfg() { cfg.value = await FocusService.saveFocusConfig(cfg.value); ui.notify('Settings saved') }
function formatTime(sec) {
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}
async function loadFocusStats() {
  focusStats.value = await FocusService.getFocusStatistics(7)
}

// Tasks: Matrix
const matrixTasks = ref([])
const matrixCounts = ref({})
const quadrants = PriorityMatrixService.QUADRANTS
async function loadMatrix() {
  const tasksList = await PriorityMatrixService.getMatrixTasks({ status: 'active' })
  matrixTasks.value = tasksList
  matrixCounts.value = await PriorityMatrixService.getQuadrantStatistics()
}
function matrixTasksByQuadrant(key) { return matrixTasks.value.filter(t => t._quadrant === key) }
let draggedTask = null
function onDragStart(e, task) { draggedTask = task; e.dataTransfer.effectAllowed = 'move' }
async function onDrop(e, quadrantKey) {
  e.preventDefault()
  if (!draggedTask) return
  const q = quadrants.find(x => x.key === quadrantKey)
  await PriorityMatrixService.updateClassification(draggedTask.id, { is_urgent: q.urgent, is_important: q.important })
  draggedTask = null
  await loadMatrix()
}
async function toggleUrgent(t) {
  await PriorityMatrixService.updateClassification(t.id, { is_urgent: !t._urgent, is_important: t._important })
  await loadMatrix()
}
async function toggleImportant(t) {
  await PriorityMatrixService.updateClassification(t.id, { is_urgent: t._urgent, is_important: !t._important })
  await loadMatrix()
}

// Tasks: Kanban
const kanbanColumns = ref([])
const newColumnName = ref('')
let draggedKanbanTask = null
async function loadKanban() {
  // Ensure all tasks have a position.
  const cols = await KanbanService.getColumns()
  for (const t of tasks.value) await KanbanService.syncTaskPosition(t.id)
  kanbanColumns.value = await KanbanService.getBoard()
}
function onKanbanDragStart(e, task) { draggedKanbanTask = task; e.dataTransfer.effectAllowed = 'move' }
async function onKanbanDrop(e, columnId) {
  e.preventDefault()
  if (!draggedKanbanTask) return
  await KanbanService.moveTask(draggedKanbanTask.id, columnId)
  draggedKanbanTask = null
  await loadKanban()
  await loadTasks()
}
async function addColumn() {
  if (!newColumnName.value.trim()) return
  await KanbanService.createColumn({ name: newColumnName.value.trim(), tone: 'sky' })
  newColumnName.value = ''
  await loadKanban()
}

// Schedule: Time blocks
const blockForm = ref({ title: '', start_at: '', end_at: '', task_id: '' })
const todayBlocks = ref([])
const blockSheetOpen = ref(false)
const blockFormError = ref('')
const blockConflictMsg = ref('')
const blockConflictOpen = ref(false)
const blockConflicts = ref([])
const blockCandidate = ref(null)
const blockSaving = ref(false)
async function loadTodayBlocks() {
  todayBlocks.value = await TimeBlockService.getDailyBlocks(today)
}
function openBlockSheet() {
  blockFormError.value = ''
  blockConflictMsg.value = ''
  blockConflictOpen.value = false
  blockConflicts.value = []
  blockSheetOpen.value = true
}
async function addBlock() {
  blockFormError.value = ''
  if (!blockForm.value.start_at || !blockForm.value.end_at) {
    blockFormError.value = 'Choose both a start and an end time.'
    return
  }
  if (new Date(blockForm.value.end_at) <= new Date(blockForm.value.start_at)) {
    blockFormError.value = 'The end time must be after the start time.'
    return
  }
  blockConflictMsg.value = ''
  const candidate = {
    item_type: 'time_block',
    title: blockForm.value.title || 'Time block',
    start_at: blockForm.value.start_at,
    end_at: blockForm.value.end_at,
    all_day: 0,
    status: 'planned'
  }
  const conflicts = await TimeBlockService.previewBlockConflicts(blockForm.value)
  if (conflicts.length) {
    blockConflicts.value = conflicts
    blockCandidate.value = candidate
    blockConflictOpen.value = true
    return
  }
  await performAddBlock(false)
}
async function performAddBlock(saveAnyway = false) {
  if (blockSaving.value) return
  blockSaving.value = true
  try {
    const created = await TimeBlockService.createBlock({
      title: blockForm.value.title || 'Time block',
      start_at: blockForm.value.start_at,
      end_at: blockForm.value.end_at,
      task_id: blockForm.value.task_id || null
    })
    if (saveAnyway && blockConflicts.value.length) {
      blockConflictMsg.value = `Saved anyway. Overlaps: ${blockConflicts.value.map(c => c.secondary_title).filter(Boolean).slice(0, 3).join(', ')}.`
      const fresh = created?.id
        ? await TimeBlockService.previewBlockConflicts({ ...blockForm.value, id: created.id }, created.id).catch(() => [])
        : []
      await acknowledgeConflicts(fresh.length ? fresh : blockConflicts.value, { note: 'Saved time block anyway' }).catch(() => {})
    }
    blockConflictOpen.value = false
    blockConflicts.value = []
    blockForm.value = { title: '', start_at: '', end_at: '', task_id: '' }
    blockSheetOpen.value = false
    await loadTodayBlocks()
  } catch (error) {
    blockFormError.value = error?.message || 'The time block could not be saved.'
  } finally {
    blockSaving.value = false
  }
}
function saveBlockAnyway() {
  performAddBlock(true)
}
async function applyBlockSlot(slot) {
  blockConflictOpen.value = false
  blockForm.value.start_at = slot.start_at
  blockForm.value.end_at = slot.end_at
  await addBlock()
}
async function removeBlock(id) { await TimeBlockService.deleteBlock(id); await loadTodayBlocks() }

// Quick task
const quickTaskOpen = ref(false)
const nlInput = ref('')
const nlPreview = ref(null)
const nlInfo = ref('')
const parsingNl = ref(false)
const savingNl = ref(false)
const nlSubmissionKey = ref('')
function openQuickTask() {
  nlPreview.value = null
  nlInfo.value = ''
  nlSubmissionKey.value = ''
  quickTaskOpen.value = true
}
async function parseNl() {
  if (!nlInput.value.trim()) return
  parsingNl.value = true
  try {
    const parsed = await NLService.parseInput(nlInput.value)
    nlPreview.value = NLService.generatePreview(parsed)
    nlSubmissionKey.value = newTaskKey()
    nlInfo.value = `Confidence: ${Math.round((parsed.confidence || 0) * 100)}%${parsed.requires_clarification ? ' — please review fields.' : ''}`
  } finally {
    parsingNl.value = false
  }
}
async function confirmNl() {
  if (!nlPreview.value || savingNl.value) return
  savingNl.value = true
  const toSave = {
    title: nlPreview.value.title,
    description: '',
    due_date: nlPreview.value.due_date,
    due_time: nlPreview.value.start_time,
    priority: nlPreview.value.priority,
    category: nlPreview.value.category,
    recurrence: nlPreview.value.recurrence,
    tags: nlPreview.value.tags || ''
  }
  try {
    await NLService.createTaskFromInput(toSave, { idempotencyKey: nlSubmissionKey.value })
    ui.notify('Task created')
    nlPreview.value = null
    nlInfo.value = ''
    nlSubmissionKey.value = ''
    nlInput.value = ''
    quickTaskOpen.value = false
    await loadTasks()
    await loadMatrix()
    await loadKanban()
  } catch (err) {
    ui.notify(err?.message || 'Could not create task.', 'error')
  } finally {
    savingNl.value = false
  }
}

// Insights
const totalMatrixTasks = computed(() =>
  quadrants.reduce((sum, q) => sum + (Number(matrixCounts.value[q.key]) || 0), 0)
)
function matrixPercent(key) {
  const total = totalMatrixTasks.value
  return total ? Math.round(((Number(matrixCounts.value[key]) || 0) / total) * 100) : 0
}
const totalFocusMinutes = computed(() => Math.round((focusStats.value.totalSeconds || 0) / 60))
const averageFocusMinutes = computed(() => Math.round((focusStats.value.averageSeconds || 0) / 60))

onMounted(async () => {
  cfg.value = await FocusService.loadFocusConfig()
  await loadTasks()
  await loadMatrix()
  await loadKanban()
  await loadTodayBlocks()
  await loadFocusStats()
  const recovered = await FocusService.recoverActiveSession()
  if (recovered) {
    activeSession.value = recovered
    remaining.value = FocusService.remainingSeconds(recovered)
    startTimerLoop()
  }
})

watch(tab, async (t) => {
  if (t === 'tasks' && taskView.value === 'kanban') await loadKanban()
  if (t === 'schedule') await loadTodayBlocks()
  if (t === 'insights') {
    await loadFocusStats()
    await loadMatrix()
    await loadTodayBlocks()
    await loadKanban()
  }
})

watch(taskView, async (view) => {
  if (tab.value !== 'tasks') return
  if (view === 'kanban') await loadKanban()
  else await loadMatrix()
})

// TaskService bumps ui.tick after writes from any page; keep the center in sync.
watch(() => ui.tick, async () => {
  await Promise.all([loadTasks(), loadMatrix(), loadKanban()])
})
</script>

<style scoped>
.productivity-tabs {
  margin-bottom: 12px;
}

.view-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 0 2px;
}

/* ---------- Focus ---------- */
.focus-card {
  display: flex;
  flex-direction: column;
}

.focus-ring {
  text-align: center;
  padding: 14px 8px 18px;
}

.focus-time {
  font-size: clamp(3.2rem, 15vw, 4.4rem);
  font-weight: 800;
  line-height: 1;
  letter-spacing: -0.04em;
  font-variant-numeric: tabular-nums;
}

.focus-type {
  margin-top: 8px;
  font-size: 0.9rem;
  font-weight: 700;
  color: var(--text-soft);
}

.focus-progress {
  margin-top: 4px;
  font-size: 0.76rem;
  color: var(--text-faint);
}

.focus-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
  margin-bottom: 16px;
}

.focus-main-action {
  min-width: 158px;
}

.focus-task-field {
  margin-bottom: 12px;
}

.settings-toggle {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  min-height: 46px;
  padding: 0 4px;
  border: 0;
  border-top: 1px solid var(--border-soft);
  background: transparent;
  color: var(--text-soft);
  font: inherit;
  font-size: 0.82rem;
  font-weight: 800;
  cursor: pointer;
}

.settings-toggle__label {
  display: inline-flex;
  align-items: center;
  gap: 7px;
}

.settings-toggle .is-open {
  transform: rotate(180deg);
}

.settings-toggle svg {
  transition: transform 0.2s ease;
}

.focus-settings {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding-top: 6px;
}

.focus-settings__grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 9px;
}

.focus-settings__grid .field {
  margin-bottom: 0;
  min-width: 0;
}

.focus-settings .btn {
  align-self: flex-start;
}

/* ---------- Tasks ---------- */
.task-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.task-view-tabs {
  flex: 1 1 180px;
}

.quick-task-btn {
  flex: 0 0 auto;
}

/* Matrix */
.matrix-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  align-items: start;
}

.matrix-quadrant {
  min-width: 0;
}

.matrix-head {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 4px;
}

.matrix-head strong {
  flex: 1;
  min-width: 0;
  font-size: 0.82rem;
  line-height: 1.2;
}

.matrix-head .badge {
  flex-shrink: 0;
}

.matrix-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  flex-shrink: 0;
}

.matrix-description {
  min-height: 2.4em;
  font-size: 0.7rem;
}

.matrix-tasks {
  display: flex;
  flex-direction: column;
  gap: 7px;
  margin-top: 8px;
}

.matrix-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  cursor: grab;
}

.matrix-card__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 6px;
}

.matrix-card__head .strong {
  font-size: 0.8rem;
  line-height: 1.25;
  min-width: 0;
}

.matrix-card__head .badge {
  flex-shrink: 0;
}

.task-meta {
  margin: 0;
  overflow-wrap: anywhere;
}

.matrix-flags {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.matrix-flag {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
  min-height: 30px;
  padding: 0 8px;
  border: 0;
  border-radius: 10px;
  background: var(--surface-muted);
  color: var(--text-soft);
  font: inherit;
  font-size: 0.68rem;
  font-weight: 800;
  line-height: 1;
  cursor: pointer;
}

.matrix-flag.is-active {
  background: var(--lavender);
  color: var(--tone-ink);
}

/* Kanban */
.kanban-board {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  overflow-x: auto;
  padding: 2px 2px 10px;
  scroll-snap-type: x proximity;
  overscroll-behavior-x: contain;
}

.kanban-column {
  flex: 0 0 min(82vw, 310px);
  min-width: 0;
  scroll-snap-align: start;
}

.kanban-new-column {
  flex: 0 0 min(70vw, 240px);
  display: flex;
  flex-direction: column;
  gap: 10px;
  scroll-snap-align: start;
}

.kanban-new-column__title {
  margin-top: -4px;
}

.kanban-col-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
}

.kanban-col-head strong {
  flex: 1;
  min-width: 0;
}

.kanban-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  flex-shrink: 0;
}

.kanban-cards {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-height: 62px;
}

.kanban-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  cursor: grab;
}

.kanban-card p {
  margin: 0;
}

.kanban-card__badges {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.kanban-scroll-hint {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 4px;
  font-size: 0.76rem;
  color: var(--text-faint);
}

.compact-empty {
  padding: 12px 6px;
  gap: 4px;
}

.compact-empty :deep(.empty-state__icon) {
  width: 36px;
  height: 36px;
  border-radius: 12px;
  margin-bottom: 0;
}

.compact-empty :deep(.empty-state__icon svg) {
  width: 18px;
  height: 18px;
}

.compact-empty :deep(.empty-state__title) {
  font-size: 0.8rem;
}

.compact-empty :deep(.empty-state__text) {
  font-size: 0.7rem;
}

/* ---------- Schedule ---------- */
.block-list {
  display: flex;
  flex-direction: column;
}

.block-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 11px 0;
  border-bottom: 1px solid var(--border-soft);
}

.block-row:first-child {
  padding-top: 2px;
}

.block-row:last-child {
  padding-bottom: 2px;
  border-bottom: 0;
}

.block-time {
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  width: 62px;
  font-size: 0.82rem;
  font-weight: 800;
  line-height: 1.25;
  font-variant-numeric: tabular-nums;
}

.block-time__end {
  color: var(--text-soft);
  font-weight: 700;
}

/* ---------- Insights ---------- */
.stat-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.insights-grid {
  display: grid;
  gap: 14px;
}

.insight-card {
  min-width: 0;
}

.insight-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 14px;
}

.matrix-summary {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.matrix-summary__row {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.matrix-summary__label {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 0.84rem;
  font-weight: 700;
}

.insight-list {
  display: flex;
  flex-direction: column;
}

.insight-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 0;
  border-bottom: 1px solid var(--border-soft);
  font-size: 0.84rem;
  color: var(--text-soft);
}

.insight-row:first-child {
  padding-top: 0;
}

.insight-row:last-child {
  padding-bottom: 0;
  border-bottom: 0;
}

.insight-row .strong {
  color: var(--text);
}

/* ---------- Sheets ---------- */
.preview-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  border-radius: 18px;
  background: var(--surface-muted);
  box-shadow: var(--clay-inset);
}

.preview-card .field {
  margin-bottom: 6px;
}

.preview-info {
  margin-top: -2px;
}

/* Prevent datetime-local and number inputs from overflowing their grid cells. */
.field-row {
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
}

.field {
  min-width: 0;
}

@media (min-width: 960px) {
  .insights-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
