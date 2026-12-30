<template>
  <q-page class="page page--with-fab">
    <PageHeader title="Productivity Center" subtitle="Focus, prioritize, schedule and create tasks." />

    <SegmentedControl v-model="tab" :options="tabOptions" aria-label="Productivity views" style="margin-bottom: 14px" />

    <!-- FOCUS -->
    <section v-if="tab === 'focus'" class="stack">
      <ClayCard padding="md">
        <div class="focus-ring">
          <div class="focus-time">{{ formatTime(remaining) }}</div>
          <div class="focus-type">{{ sessionTypeLabel }}</div>
          <div class="focus-progress">{{ completedSessions }} sessions done</div>
        </div>
        <div class="row row-center" style="gap:8px">
          <button v-if="!activeSession" class="btn btn-primary" @click="startFocus">Start</button>
          <button v-else-if="activeSession.status==='running'" class="btn btn-soft" @click="pauseFocus">Pause</button>
          <button v-else-if="activeSession.status==='paused'" class="btn btn-primary" @click="resumeFocus">Resume</button>
          <button v-if="activeSession" class="btn btn-ghost" @click="skipFocus">Skip</button>
          <button v-if="activeSession" class="btn btn-ghost" @click="stopFocus">Stop</button>
        </div>
        <div class="field">
          <span class="field-label">Associated task (optional)</span>
          <select v-model="selectedTaskId" class="field-select" :disabled="!!activeSession">
            <option value="">None</option>
            <option v-for="t in tasks" :key="t.id" :value="t.id">{{ t.title }}</option>
          </select>
        </div>
        <div class="field-row" style="grid-template-columns: repeat(3, minmax(0, 1fr))">
          <label class="field"><span class="field-label">Focus (min)</span><input v-model.number="cfg.focusMinutes" type="number" min="1" max="120" class="field-input" /></label>
          <label class="field"><span class="field-label">Short break</span><input v-model.number="cfg.shortBreakMinutes" type="number" min="1" max="60" class="field-input" /></label>
          <label class="field"><span class="field-label">Long break</span><input v-model.number="cfg.longBreakMinutes" type="number" min="1" max="60" class="field-input" /></label>
        </div>
        <button type="button" class="btn btn-soft" @click="saveCfg">Save config</button>
      </ClayCard>
      <ClayCard padding="md">
        <h3 class="section-title">Focus stats</h3>
        <div class="stack-sm">
          <p>Today: {{ Math.round(focusStats.todaySeconds/60) }} min ({{ focusStats.todaySessions }} sessions)</p>
          <p>This week: {{ Math.round(focusStats.weekSeconds/60) }} min ({{ focusStats.weekSessions }} sessions)</p>
          <p>Total: {{ Math.round(focusStats.totalSeconds/60) }} min ({{ focusStats.totalSessions }} sessions)</p>
          <p>Average: {{ Math.round(focusStats.averageSeconds/60) }} min</p>
        </div>
      </ClayCard>
    </section>

    <!-- MATRIX -->
    <section v-else-if="tab === 'matrix'" class="stack">
      <div class="matrix-grid">
        <ClayCard v-for="q in quadrants" :key="q.key" :tone="q.tone" padding="md" flat
             @dragover.prevent @drop="onDrop($event, q.key)">
          <div class="matrix-head">
            <span class="matrix-dot" :style="{ background: q.color }"></span>
            <strong>{{ q.label }}</strong>
            <span class="badge">{{ matrixCounts[q.key] || 0 }}</span>
          </div>
          <p class="tiny muted">{{ q.description }}</p>
          <div class="matrix-tasks">
            <ClayCard v-for="t in matrixTasksByQuadrant(q.key)" :key="t.id" padding="sm" flat class="matrix-card" draggable="true"
                 @dragstart="onDragStart($event, t)">
              <div class="row row-between">
                <span class="strong">{{ t.title }}</span>
                <span class="badge" :class="`badge--${t.priority}`">{{ t.priority }}</span>
              </div>
              <p class="tiny muted">{{ t.category }} · {{ t.due_date }}</p>
              <div class="row" style="gap:6px">
                <button type="button" class="btn btn-ghost btn-sm" @click="toggleUrgent(t)">{{ t._urgent ? 'Urgent ✓' : 'Urgent' }}</button>
                <button type="button" class="btn btn-ghost btn-sm" @click="toggleImportant(t)">{{ t._important ? 'Important ✓' : 'Important' }}</button>
              </div>
            </ClayCard>
            <EmptyState v-if="!matrixTasksByQuadrant(q.key).length" :icon="Grid3x3" title="No tasks" text="Drag tasks here or change classification." />
          </div>
        </ClayCard>
      </div>
    </section>

    <!-- KANBAN -->
    <section v-else-if="tab === 'kanban'" class="stack">
      <div class="kanban-board hide-scrollbar" @scroll="onKanbanScroll">
        <ClayCard v-for="col in kanbanColumns" :key="col.id" padding="md" :tone="col.tone || 'sky'" class="kanban-column"
             @dragover.prevent @drop="onKanbanDrop($event, col.id)">
          <div class="kanban-col-head">
            <span class="kanban-dot" :style="{ background: col.color }"></span>
            <strong>{{ col.name }}</strong>
            <span class="badge">{{ (col.tasks || []).length }}</span>
          </div>
          <div class="kanban-cards">
            <ClayCard v-for="t in col.tasks" :key="t.id" padding="sm" flat class="kanban-card" draggable="true" @dragstart="onKanbanDragStart($event, t)">
              <div class="strong">{{ t.title }}</div>
              <p class="tiny muted">{{ t.category }} · {{ t.due_date }}</p>
              <div v-if="t.description" class="tiny muted">{{ t.description.slice(0,60) }}</div>
              <div class="row" style="gap:4px">
                <span class="badge" :class="`badge--${t.priority}`">{{ t.priority }}</span>
                <span v-if="t.due_date < today" class="badge badge--rose">Overdue</span>
              </div>
            </ClayCard>
            <EmptyState v-if="!(col.tasks||[]).length" :icon="Columns3" title="Empty" text="Drop tasks here." />
          </div>
        </ClayCard>
      </div>
      <div class="kanban-scroll-hint" v-if="showKanbanScrollHint">
        <ChevronRight :size="14" /> Scroll for more columns
      </div>
      <div class="field-row">
        <input v-model="newColumnName" class="field-input" placeholder="New column name" />
        <button type="button" class="btn btn-soft" @click="addColumn">Add column</button>
      </div>
    </section>

    <!-- TIME BLOCKS -->
    <section v-else-if="tab === 'timeblocks'" class="stack">
      <ClayCard padding="md">
        <h3 class="section-title">New time block</h3>
        <div class="field"><span class="field-label">Title</span><input v-model="blockForm.title" class="field-input" /></div>
        <div class="field-row">
          <label class="field"><span class="field-label">Start</span><input v-model="blockForm.start_at" type="datetime-local" class="field-input" /></label>
          <label class="field"><span class="field-label">End</span><input v-model="blockForm.end_at" type="datetime-local" class="field-input" /></label>
        </div>
        <div class="field">
          <span class="field-label">Task (optional)</span>
          <select v-model="blockForm.task_id" class="field-select">
            <option value="">None</option>
            <option v-for="t in tasks" :key="t.id" :value="t.id">{{ t.title }}</option>
          </select>
        </div>
        <button type="button" class="btn btn-primary" @click="addBlock">Add block</button>
        <p v-if="blockConflictMsg" class="form-error">{{ blockConflictMsg }}</p>
      </ClayCard>
      <ClayCard padding="md">
        <h3 class="section-title">Today's blocks</h3>
        <div v-for="b in todayBlocks" :key="b.id" class="block-row">
          <div class="strong">{{ b.title }}</div>
          <p class="tiny muted">{{ time(b.start_at) }} → {{ time(b.end_at) }}</p>
          <button type="button" class="btn btn-ghost btn-sm" @click="removeBlock(b.id)">Remove</button>
        </div>
        <EmptyState v-if="!todayBlocks.length" :icon="CalendarClock" title="No blocks" text="Schedule your day." />
      </ClayCard>
    </section>

    <!-- QUICK TASK -->
    <section v-else-if="tab === 'quicktask'" class="stack">
      <ClayCard padding="md">
        <div class="field"><span class="field-label">Describe your task</span>
          <textarea v-model="nlInput" class="field-textarea" rows="3" placeholder="Pay electricity bill tomorrow at 9 AM, high priority." />
        </div>
        <button type="button" class="btn btn-primary" @click="parseNl">Parse</button>
        <div v-if="nlPreview" class="preview-card">
          <h4 class="strong">Preview</h4>
          <div class="field"><span class="field-label">Title</span><input v-model="nlPreview.title" class="field-input" /></div>
          <div class="field-row">
            <label class="field"><span class="field-label">Due date</span><input v-model="nlPreview.due_date" type="date" class="field-input" /></label>
            <label class="field"><span class="field-label">Time</span><input v-model="nlPreview.start_time" type="time" class="field-input" /></label>
          </div>
          <div class="field-row">
            <label class="field"><span class="field-label">Priority</span>
              <select v-model="nlPreview.priority" class="field-select">
                <option v-for="p in ['low','medium','high','urgent']" :key="p" :value="p">{{ p }}</option>
              </select>
            </label>
            <label class="field"><span class="field-label">Category</span><input v-model="nlPreview.category" class="field-input" /></label>
          </div>
          <label class="field"><span class="field-label">Recurrence</span>
            <select v-model="nlPreview.recurrence" class="field-select">
              <option v-for="r in ['none','daily','weekdays','weekly','monthly']" :key="r" :value="r">{{ r }}</option>
            </select>
          </label>
          <div class="row" style="gap:8px">
            <button type="button" class="btn btn-primary" @click="confirmNl">Confirm & Save</button>
            <button type="button" class="btn btn-ghost" @click="nlPreview = null">Cancel</button>
          </div>
          <p v-if="nlInfo" class="tiny muted">{{ nlInfo }}</p>
        </div>
      </ClayCard>
    </section>

    <!-- STATS -->
    <section v-else-if="tab === 'stats'" class="stack">
      <ClayCard padding="md">
        <h3 class="section-title">Productivity overview</h3>
        <div class="stack-sm">
          <p>Focus today: {{ Math.round(focusStats.todaySeconds/60) }} min</p>
          <p>Focus week: {{ Math.round(focusStats.weekSeconds/60) }} min</p>
          <p>Matrix: Do First {{ matrixCounts.do_first || 0 }}, Schedule {{ matrixCounts.schedule || 0 }}, Delegate {{ matrixCounts.delegate || 0 }}, Eliminate {{ matrixCounts.eliminate || 0 }}</p>
          <p>Kanban columns: {{ kanbanColumns.length }}</p>
          <p>Time blocks today: {{ todayBlocks.length }}</p>
        </div>
      </ClayCard>
    </section>
  </q-page>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { useRouter } from 'vue-router'
import { Timer, Grid3x3, Columns3, CalendarClock, Wand2, BarChart3, ChevronRight } from 'lucide-vue-next'
import PageHeader from 'src/components/PageHeader.vue'
import SegmentedControl from 'src/components/SegmentedControl.vue'
import ClayCard from 'src/components/ClayCard.vue'
import EmptyState from 'src/components/EmptyState.vue'
import { useUiStore } from 'src/stores/ui'
import { useFormat } from 'src/composables/useFormat'
import { getDayTasks } from 'src/services/TaskService'
import * as FocusService from 'src/services/FocusService'
import * as PriorityMatrixService from 'src/services/PriorityMatrixService'
import * as KanbanService from 'src/services/KanbanService'
import * as TimeBlockService from 'src/services/TimeBlockService'
import * as NLService from 'src/services/NaturalLanguageTaskService'
import { listAllTasks } from 'src/database/repositories/taskRepository'
import { todayISO } from 'src/utils/dates'

const ui = useUiStore()
const { time } = useFormat()
const router = useRouter()

const tabOptions = [
  { value: 'focus', label: 'Focus', icon: Timer },
  { value: 'matrix', label: 'Matrix', icon: Grid3x3 },
  { value: 'kanban', label: 'Kanban', icon: Columns3 },
  { value: 'timeblocks', label: 'Time Blocks', icon: CalendarClock },
  { value: 'quicktask', label: 'Quick Task', icon: Wand2 },
  { value: 'stats', label: 'Stats', icon: BarChart3 }
]
const tab = ref('focus')

const tasks = ref([])
const today = todayISO()

async function loadTasks() {
  tasks.value = await listAllTasks()
}

// Focus
const cfg = ref({ focusMinutes: 25, shortBreakMinutes: 5, longBreakMinutes: 15, sessionsBeforeLongBreak: 4, autoStart: false, sound: true, vibration: true, notifications: true })
const activeSession = ref(null)
const selectedTaskId = ref('')
const remaining = ref(0)
const completedSessions = ref(0)
const focusStats = ref({ todaySeconds: 0, todaySessions: 0, weekSeconds: 0, weekSessions: 0, totalSeconds: 0, totalSessions: 0, averageSeconds: 0, byDay: [], byTask: [] })
const sessionTypeLabel = computed(() => {
  if (!activeSession.value) return 'Ready to focus'
  const t = activeSession.value.session_type
  if (t === 'short_break') return 'Short break'
  if (t === 'long_break') return 'Long break'
  return 'Focus session'
})

let timerInterval = null
function startTimerLoop() {
  clearInterval(timerInterval)
  timerInterval = setInterval(() => {
    if (activeSession.value && activeSession.value.status === 'running') {
      remaining.value = FocusService.remainingSeconds(activeSession.value)
      if (remaining.value <= 0) {
        FocusService.completeSession(activeSession.value.id).then(s => { activeSession.value = null; loadFocusStats() })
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
async function saveCfg() { cfg.value = await FocusService.saveFocusConfig(cfg.value); ui.notify('Config saved') }
function formatTime(sec) {
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}
async function loadFocusStats() {
  focusStats.value = await FocusService.getFocusStatistics(7)
}

// Matrix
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

// Kanban
const kanbanColumns = ref([])
const newColumnName = ref('')
const showKanbanScrollHint = ref(false)
let draggedKanbanTask = null
async function loadKanban() {
  // Ensure all tasks have a position.
  const cols = await KanbanService.getColumns()
  for (const t of tasks.value) await KanbanService.syncTaskPosition(t.id)
  kanbanColumns.value = await KanbanService.getBoard()
}
function onKanbanDragStart(e, task) { draggedKanbanTask = task; e.dataTransfer.effectAllowed = 'move' }
function onKanbanScroll(e) {
  const el = e.currentTarget
  showKanbanScrollHint.value = el.scrollLeft > 0 && el.scrollLeft + el.clientWidth < el.scrollWidth - 4
}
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

// Time blocks
const blockForm = ref({ title: '', start_at: '', end_at: '', task_id: '' })
const todayBlocks = ref([])
const blockConflictMsg = ref('')
async function loadTodayBlocks() {
  todayBlocks.value = await TimeBlockService.getDailyBlocks(today)
}
async function addBlock() {
  blockConflictMsg.value = ''
  const conflicts = await TimeBlockService.detectBlockConflicts(
    { type: 'block', start_at: blockForm.value.start_at, end_at: blockForm.value.end_at },
    today, today
  )
  if (conflicts.length) {
    blockConflictMsg.value = `Conflict: ${conflicts.map(c => c.item.title).join(', ')} (${conflicts[0].overlapMinutes} min overlap)`
  }
  await TimeBlockService.createBlock({
    title: blockForm.value.title || 'Time block',
    start_at: blockForm.value.start_at,
    end_at: blockForm.value.end_at,
    task_id: blockForm.value.task_id || null
  })
  blockForm.value = { title: '', start_at: '', end_at: '', task_id: '' }
  await loadTodayBlocks()
}
async function removeBlock(id) { await TimeBlockService.deleteBlock(id); await loadTodayBlocks() }

// Quick task
const nlInput = ref('')
const nlPreview = ref(null)
const nlInfo = ref('')
async function parseNl() {
  const parsed = await NLService.parseInput(nlInput.value)
  nlPreview.value = NLService.generatePreview(parsed)
  nlInfo.value = `Confidence: ${Math.round((parsed.confidence || 0) * 100)}%${parsed.requires_clarification ? ' — please review fields.' : ''}`
}
async function confirmNl() {
  if (!nlPreview.value) return
  const parsed = nlPreview.value._parsed || nlPreview.value
  // Rebuild parsed-like object from edited preview.
  const toSave = {
    title: nlPreview.value.title,
    description: '',
    due_date: nlPreview.value.due_date,
    due_time: nlPreview.value.start_time,
    priority: nlPreview.value.priority,
    category: nlPreview.value.category,
    recurrence: nlPreview.value.recurrence
  }
  await NLService.createTaskFromInput(toSave)
  ui.notify('Task created')
  nlPreview.value = null
  nlInput.value = ''
  await loadTasks()
  await loadMatrix()
  await loadKanban()
}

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
  if (t === 'matrix') await loadMatrix()
  if (t === 'kanban') await loadKanban()
  if (t === 'timeblocks') await loadTodayBlocks()
  if (t === 'focus') await loadFocusStats()
  if (t === 'stats') { await loadFocusStats(); await loadMatrix() }
})
</script>

<style scoped>
.focus-ring { text-align: center; padding: 16px; }
.focus-time { font-size: 3rem; font-weight: 800; }
.focus-type { font-size: 0.9rem; color: var(--text-soft); }
.focus-progress { font-size: 0.78rem; color: var(--text-faint); margin-top: 4px; }
.matrix-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.matrix-head { display: flex; align-items: center; gap: 8px; margin-bottom: 4px; }
.matrix-dot { width: 10px; height: 10px; border-radius: 50%; }
.matrix-tasks { display: flex; flex-direction: column; gap: 6px; margin-top: 8px; }
.kanban-board { display: flex; gap: 10px; overflow-x: auto; padding-bottom: 8px; }
.kanban-column { min-width: 220px; flex: 0 0 220px; }
.kanban-col-head { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
.kanban-dot { width: 10px; height: 10px; border-radius: 50%; }
.kanban-cards { display: flex; flex-direction: column; gap: 6px; min-height: 60px; }
.kanban-card { cursor: grab; }
.block-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 0; border-bottom: 1px solid var(--border-soft, #eee); }
.preview-card { background: var(--surface); border-radius: 16px; padding: 12px; }

/* Remove the white EmptyState icon square that overlays the colored cards. */
:deep(.empty-state__icon) { background: transparent; box-shadow: none; }

/* Remove the white neumorphic highlight that overlays the colored Kanban cards. */
.kanban-column { box-shadow: none; border-color: rgba(255, 255, 255, 0.2); }

/* Prevent datetime-local and number inputs from overflowing their grid cells. */
.field-row { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
.field { min-width: 0; }

/* Kanban responsive: 2-column grid at 1024px+, stacked below */
@media (min-width: 1024px) {
  .kanban-board {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 16px;
    overflow-x: visible;
    padding-bottom: 0;
  }
  .kanban-column {
    min-width: 0;
    flex: none;
  }
}

/* Scroll affordance hint */
.kanban-scroll-hint {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 4px;
  font-size: 0.78rem;
  color: var(--text-faint);
}

</style>
