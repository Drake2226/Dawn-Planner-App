<template>
  <q-page class="page page--with-fab">
    <PageHeader title="Daily Planner" subtitle="Plan the day, one gentle step at a time.">
      <template #actions>
        <button type="button" class="icon-btn icon-btn--primary" aria-label="Add task" @click="openEditor()">
          <Plus :size="21" />
        </button>
      </template>
    </PageHeader>

    <SegmentedControl v-model="tab" :options="tabOptions" aria-label="Planner view" style="margin-bottom: 14px" />

    <!-- DAY PLAN -->
    <div v-if="tab === 'day'" class="stack">
      <ClayCard padding="sm" class="date-nav">
        <button type="button" class="icon-btn icon-btn--sm" aria-label="Previous day" @click="shiftDay(-1)">
          <ChevronLeft :size="19" />
        </button>
        <div class="grow center">
          <input v-model="selectedDate" class="date-input" type="date" aria-label="Choose planner date" />
          <p class="tiny" style="margin-top: 2px">{{ longDateLabel }}</p>
        </div>
        <button type="button" class="icon-btn icon-btn--sm" aria-label="Next day" @click="shiftDay(1)">
          <ChevronRight :size="19" />
        </button>
      </ClayCard>

      <div v-if="selectedDate !== today" class="row-center">
        <button type="button" class="chip" :class="{ 'chip--active': false }" @click="selectedDate = today">
          <CalendarDays :size="14" /> Jump to today
        </button>
      </div>

      <ClayCard padding="md">
        <div class="row-between">
          <div class="row grow">
            <ProgressRing :value="dayPercent" :size="60" :stroke="6" color="var(--clay)" aria-label="Tasks completed on this day" />
            <div class="grow">
              <p class="strong">{{ dayDone }} of {{ dayTotal }} {{ dayTotal === 1 ? 'task' : 'tasks' }} done</p>
              <p class="tiny">{{ dayTotal ? (dayPercent >= 100 ? 'All done. Enjoy the rest of your day.' : 'Keep going gently.') : 'Nothing planned for this day yet.' }}</p>
            </div>
          </div>
          <button type="button" class="btn btn-soft btn-sm" @click="openMove">
            <MoveRight :size="15" /> Move
          </button>
        </div>
      </ClayCard>

      <!-- Overdue -->
      <ClayCard v-if="overdueTasks.length" tone="peach" padding="md">
        <div class="row-between" style="margin-bottom: 6px">
          <div class="row">
            <span class="icon-bubble icon-bubble--sm" style="background: rgba(255,255,255,.45); color: var(--tone-ink); box-shadow: none">
              <AlarmClock :size="18" />
            </span>
            <div>
              <p class="strong" style="font-size: 0.95rem">{{ overdueTasks.length }} overdue {{ overdueTasks.length === 1 ? 'task' : 'tasks' }}</p>
              <p class="tiny">Give them a fresh date to begin again.</p>
            </div>
          </div>
          <button
            v-if="overdueTasks.length > 1"
            type="button"
            class="btn btn-soft btn-sm"
            @click="moveAllOverdue"
          >
            Move all
          </button>
        </div>
        <div class="stack-sm">
          <div v-for="task in visibleOverdue" :key="task.id" class="overdue-row">
            <button type="button" class="overdue-main grow" @click="openEditor(task)">
              <span class="list-title">{{ task.title }}</span>
              <span class="list-sub">Was due {{ date(task.due_date) }} · {{ task.category }}</span>
            </button>
            <button type="button" class="btn btn-soft btn-sm" @click="moveOverdueTask(task)">
              Move to {{ relativeDay(selectedDate) }}
            </button>
          </div>
          <button
            v-if="overdueTasks.length > 2"
            type="button"
            class="text-link"
            style="align-self: flex-start"
            @click="showAllOverdue = !showAllOverdue"
          >
            {{ showAllOverdue ? 'Show fewer' : `Show all ${overdueTasks.length} overdue tasks` }}
          </button>
        </div>
      </ClayCard>

      <!-- Timeline -->
      <div class="section-head" style="margin-top: 2px">
        <h2 class="section-title">Timeline</h2>
        <span class="tiny">Hold the grip to reorder</span>
      </div>

      <div v-if="dayTasks.length" ref="taskListEl" class="task-list">
        <div
          v-for="task in dayTasks"
          :key="task.id"
          class="task-card clay-card"
          :class="{ 'is-done': task.status === 'completed', 'is-cancelled': task.status === 'cancelled' }"
          :data-id="task.id"
          :style="{ '--task-color': task.color || '#FFC9B5' }"
        >
          <button type="button" class="drag-handle" aria-label="Drag to reorder task">
            <GripVertical :size="18" />
          </button>
          <button
            type="button"
            class="check check--round task-check"
            role="checkbox"
            :aria-checked="task.status === 'completed'"
            :aria-label="task.status === 'completed' ? `Reopen task ${task.title}` : `Complete task ${task.title}`"
            @click="completeTask(task)"
          >
            <Check :size="15" :stroke-width="3" />
          </button>
          <div class="task-body grow" role="button" tabindex="0" @click="openEditor(task)" @keydown.enter="openEditor(task)">
            <p class="task-title">{{ task.title }}</p>
            <p v-if="task.description" class="task-desc clamp-2">{{ task.description }}</p>
            <div class="task-meta wrap">
              <span class="badge" :class="`badge--${task.priority}`">{{ priorityLabel(task.priority) }}</span>
              <span class="badge">{{ task.category }}</span>
              <span v-if="Number(task.is_urgent)" class="badge badge--urgent">Urgent</span>
              <span v-if="Number(task.is_important)" class="badge badge--pastel">Important</span>
              <span v-for="tag in parseTags(task.tags)" :key="tag" class="badge badge--pastel">#{{ tag }}</span>
              <span v-if="task.start_time" class="badge badge--sky">
                <Clock3 :size="11" /> {{ time(task.start_time) }}<template v-if="task.end_time"> – {{ time(task.end_time) }}</template>
              </span>
              <span v-else class="badge">Anytime</span>
              <span v-if="task.status === 'in_progress'" class="badge badge--pastel">In progress</span>
              <span v-if="task.status === 'cancelled'" class="badge">Cancelled</span>
              <span v-if="Number(task.is_recurring)" class="badge"><Repeat :size="11" /> Repeats</span>
              <span v-if="task.reminder_at" class="badge"><Bell :size="11" /> Reminder</span>
              <span v-if="task.subtasks?.length" class="badge">
                <ListChecks :size="11" /> {{ subtaskProgress(task) }}
              </span>
            </div>
          </div>
          <button type="button" class="icon-btn icon-btn--sm task-menu-btn" :aria-label="`Actions for ${task.title}`" @click.stop="openTaskMenu(task)">
            <EllipsisVertical :size="17" />
          </button>
        </div>
      </div>

      <ClayCard v-else padding="lg">
        <EmptyState
          :icon="ListTodo"
          title="This day is open"
          text="Add only what matters, then let the rest wait. You can drag tasks to set your own order."
          action-label="Add a task"
          @action="openEditor()"
        />
      </ClayCard>
    </div>

    <!-- ALL TASKS -->
    <div v-else-if="tab === 'all'" class="stack">
      <TaskFilterBar
        v-model="filters"
        :categories="categories"
        :tag-options="tagOptions"
        @manage-categories="categorySheetOpen = true"
        @reset="resetFilters"
      />

      <div class="row-between">
        <p class="tiny">{{ loadingAll && !allTasks.length ? 'Loading tasks…' : `${allTasks.length} ${allTasks.length === 1 ? 'task' : 'tasks'}` }}</p>
        <button type="button" class="btn btn-soft btn-sm" :aria-pressed="selectionMode" @click="toggleSelectionMode">
          <CheckSquare :size="14" /> {{ selectionMode ? 'Done selecting' : 'Select' }}
        </button>
      </div>

      <div v-if="loadingAll && !allTasks.length" class="page-loading">
        <div class="boot-spinner"></div>
        <p class="tiny">Loading tasks…</p>
      </div>

      <div v-else-if="allTasks.length" class="task-list">
        <div
          v-for="task in allTasks"
          :key="task.id"
          class="task-card clay-card"
          :class="{
            'is-done': task.status === 'completed',
            'is-cancelled': task.status === 'cancelled',
            'is-selected': selectedIds.includes(task.id)
          }"
          :data-id="task.id"
          :style="{ '--task-color': task.color || '#FFC9B5' }"
        >
          <button
            v-if="selectionMode"
            type="button"
            class="check check--round task-check"
            role="checkbox"
            :aria-checked="selectedIds.includes(task.id)"
            :aria-label="`Select task ${task.title}`"
            @click.stop="toggleSelected(task.id)"
          >
            <Check :size="15" :stroke-width="3" />
          </button>
          <button
            v-else
            type="button"
            class="check check--round task-check"
            role="checkbox"
            :aria-checked="task.status === 'completed'"
            :aria-label="task.status === 'completed' ? `Reopen task ${task.title}` : `Complete task ${task.title}`"
            @click="completeTask(task)"
          >
            <Check :size="15" :stroke-width="3" />
          </button>

          <div
            class="task-body grow"
            role="button"
            tabindex="0"
            @click="selectionMode ? toggleSelected(task.id) : openEditor(task)"
            @keydown.enter="selectionMode ? toggleSelected(task.id) : openEditor(task)"
          >
            <p class="task-title">{{ task.title }}</p>
            <p v-if="task.description" class="task-desc clamp-2">{{ task.description }}</p>
            <div class="task-meta wrap">
              <span class="badge" :class="`badge--${task.priority}`">{{ priorityLabel(task.priority) }}</span>
              <span class="badge">{{ task.category }}</span>
              <span class="badge"><CalendarDays :size="11" /> {{ date(task.due_date) }}</span>
              <span v-if="Number(task.is_urgent)" class="badge badge--urgent">Urgent</span>
              <span v-if="Number(task.is_important)" class="badge badge--pastel">Important</span>
              <span v-for="tag in parseTags(task.tags)" :key="tag" class="badge badge--pastel">#{{ tag }}</span>
              <span v-if="task.start_time" class="badge badge--sky">
                <Clock3 :size="11" /> {{ time(task.start_time) }}<template v-if="task.end_time"> – {{ time(task.end_time) }}</template>
              </span>
              <span v-if="task.status === 'in_progress'" class="badge badge--pastel">In progress</span>
              <span v-if="task.status === 'completed'" class="badge badge--mint">Completed</span>
              <span v-if="task.status === 'cancelled'" class="badge">Cancelled</span>
              <span v-if="Number(task.is_recurring)" class="badge"><Repeat :size="11" /> Repeats</span>
              <span v-if="task.reminder_at" class="badge"><Bell :size="11" /> Reminder</span>
              <span v-if="task.subtasks?.length" class="badge">
                <ListChecks :size="11" /> {{ subtaskProgress(task) }}
              </span>
            </div>
          </div>
          <button
            v-if="!selectionMode"
            type="button"
            class="icon-btn icon-btn--sm task-menu-btn"
            :aria-label="`Actions for ${task.title}`"
            @click.stop="openTaskMenu(task)"
          >
            <EllipsisVertical :size="17" />
          </button>
        </div>
      </div>

      <ClayCard v-else padding="lg">
        <EmptyState
          :icon="ListTodo"
          title="No tasks match"
          text="Try a different search, status, or filter. Your tasks are still here."
          :show-plus="false"
        />
      </ClayCard>

      <TaskBulkBar
        v-if="selectedIds.length"
        :count="selectedIds.length"
        :busy="bulkBusy"
        :categories="categories"
        @clear="clearSelection"
        @complete="bulkComplete"
        @delete="bulkDelete"
        @move="bulkMove"
        @category="bulkCategory"
      />
    </div>

    <!-- HISTORY -->
    <div v-else class="stack">
      <ClayCard v-if="historyItems.length" padding="sm">
        <div
          v-for="task in historyItems"
          :key="task.id"
          class="list-item clickable"
          role="button"
          tabindex="0"
          @click="openHistoryTask(task)"
          @keydown.enter="openHistoryTask(task)"
        >
          <span class="icon-bubble icon-bubble--sm" style="background: var(--mint); color: var(--tone-ink); box-shadow: none">
            <Check :size="16" :stroke-width="3" />
          </span>
          <div class="list-main">
            <p class="list-title">{{ task.title }}</p>
            <p class="list-sub">{{ task.category }} · due {{ date(task.due_date) }} · done {{ dateTime(task.completed_at) }}</p>
          </div>
          <ChevronRight :size="16" class="muted" />
        </div>
      </ClayCard>

      <ClayCard v-else-if="!historyLoading" padding="lg">
        <EmptyState
          :icon="HistoryIcon"
          title="No completed tasks yet"
          text="When you check off a task, it will appear here as a little record of your progress."
          :show-plus="false"
        />
      </ClayCard>

      <div v-if="historyLoading" class="page-loading">
        <div class="boot-spinner"></div>
        <p class="tiny">Loading history…</p>
      </div>

      <button
        v-if="historyHasMore && !historyLoading"
        type="button"
        class="btn btn-soft btn-block"
        @click="loadHistory(false)"
      >
        Load more ({{ historyItems.length }} of {{ historyTotal }})
      </button>
      <p v-if="historyItems.length && !historyHasMore" class="tiny center">
        You have reached the beginning of your completed tasks.
      </p>
    </div>

    <!-- Task editor -->
    <TaskEditorSheet v-model="editorOpen" :task="editingTask" :default-date="selectedDate" />

    <!-- Category management -->
    <TaskCategorySheet v-model="categorySheetOpen" @changed="onCategoriesChanged" />

    <!-- Task actions sheet -->
    <ClaySheet
      v-model="taskMenuOpen"
      :title="menuTask?.title || 'Task actions'"
      :subtitle="menuTask ? `${menuTask.category} · due ${date(menuTask.due_date)}` : ''"
    >
      <div v-if="menuTask" class="stack-sm">
        <button type="button" class="action-row" @click="menuEdit">
          <Pencil :size="18" /> <span>Edit task</span>
        </button>
        <button type="button" class="action-row" @click="menuToggle">
          <component :is="menuTask.status === 'completed' ? Undo2 : CheckCircle2" :size="18" />
          <span>{{ menuTask.status === 'completed' ? 'Reopen task' : 'Mark as complete' }}</span>
        </button>
        <button type="button" class="action-row" @click="menuDuplicate">
          <Copy :size="18" /> <span>Duplicate task</span>
        </button>
        <button type="button" class="action-row" @click="menuMoveTomorrow">
          <MoveRight :size="18" /> <span>Move to tomorrow</span>
        </button>
        <button type="button" class="action-row action-row--danger" @click="menuDelete">
          <Trash2 :size="18" /> <span>Delete task</span>
        </button>
      </div>
    </ClaySheet>

    <!-- Move unfinished sheet -->
    <ClaySheet
      v-model="moveOpen"
      title="Move unfinished tasks"
      :subtitle="`From ${formatLongDate(selectedDate)}`"
    >
      <p class="form-note">
        <MoveRight :size="16" style="flex-shrink: 0; margin-top: 1px" />
        <span>Pending and in-progress tasks get the new date. Completed and cancelled tasks stay where they are.</span>
      </p>
      <label class="field" style="margin-bottom: 0">
        <span class="field-label">Move to date</span>
        <input v-model="moveTargetDate" class="field-input" type="date" />
      </label>
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="moveOpen = false">Cancel</button>
        <button type="button" class="btn btn-primary" :disabled="moving" @click="confirmMove">
          <LoaderCircle v-if="moving" :size="17" class="spin" />
          {{ moving ? 'Moving…' : 'Move tasks' }}
        </button>
      </template>
    </ClaySheet>

    <!-- Confirm sheet -->
    <ClaySheet v-model="confirmState.open" :title="confirmState.title" :subtitle="confirmState.text">
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="confirmState.open = false">Cancel</button>
        <button type="button" class="btn btn-danger" :disabled="confirmBusy" @click="runConfirm">
          <LoaderCircle v-if="confirmBusy" :size="17" class="spin" />
          {{ confirmState.confirmLabel }}
        </button>
      </template>
    </ClaySheet>
  </q-page>
</template>

<script setup>
import { ref, reactive, computed, nextTick, onMounted, onBeforeUnmount, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useRoute, useRouter } from 'vue-router'
import Sortable from 'sortablejs'
import {
  Plus, ChevronLeft, ChevronRight, CalendarDays, MoveRight, AlarmClock, GripVertical, Check, Clock3,
  Repeat, Bell, ListChecks, EllipsisVertical, ChevronRight as ChevronRightIcon, ListTodo, Pencil, Undo2,
  CheckCircle2, Copy, Trash2, History as HistoryIcon, LoaderCircle, CheckSquare
} from 'lucide-vue-next'
import PageHeader from 'src/components/PageHeader.vue'
import SegmentedControl from 'src/components/SegmentedControl.vue'
import ClayCard from 'src/components/ClayCard.vue'
import ProgressRing from 'src/components/ProgressRing.vue'
import EmptyState from 'src/components/EmptyState.vue'
import ClaySheet from 'src/components/ClaySheet.vue'
import TaskEditorSheet from 'src/components/TaskEditorSheet.vue'
import TaskFilterBar from 'src/components/TaskFilterBar.vue'
import TaskBulkBar from 'src/components/TaskBulkBar.vue'
import TaskCategorySheet from 'src/components/TaskCategorySheet.vue'
import { useUiStore } from 'src/stores/ui'
import { useTasksStore } from 'src/stores/tasks'
import { useFormat } from 'src/composables/useFormat'
import { PRIORITIES } from 'src/utils/constants'
import { addDays, formatLongDate, formatRelativeDay, isValidISO, todayISO } from 'src/utils/dates'
import { parseTaskTags } from 'src/utils/taskRules'
import {
  bulkCompleteTasks, bulkDeleteTasks, bulkMoveTasks, bulkUpdateTasks,
  deleteTaskById, duplicateTaskById, getTaskWithSubtasks, moveIncompleteTasks,
  reorderTasks, saveTask, toggleTaskComplete
} from 'src/services/TaskService'
import { listTaskCategories } from 'src/services/TaskCategoryService'

const route = useRoute()
const router = useRouter()
const ui = useUiStore()
const { time, date, dateTime } = useFormat()

const tabOptions = [
  { value: 'day', label: 'Day plan' },
  { value: 'all', label: 'All tasks' },
  { value: 'history', label: 'Completed history' }
]

const tasksStore = useTasksStore()
const {
  today, selectedDate, dayTasks, overdueTasks, allTasks, loadingAll, dayTotal, dayDone, dayPercent,
  historyItems, historyTotal, historyHasMore, historyLoading
} = storeToRefs(tasksStore)
const tab = ref('day')
const showAllOverdue = ref(false)

const editorOpen = ref(false)
const editingTask = ref(null)

const taskMenuOpen = ref(false)
const menuTask = ref(null)

const moveOpen = ref(false)
const moveTargetDate = ref('')
const moving = ref(false)

const confirmState = reactive({ open: false, title: '', text: '', confirmLabel: 'Confirm', action: null })
const confirmBusy = ref(false)

const categories = ref([])
const categorySheetOpen = ref(false)

function defaultFilters() {
  return { search: '', status: 'all', category: '', priority: '', tag: '', sort: 'due_asc' }
}
const filters = ref(defaultFilters())
const selectionMode = ref(false)
const selectedIds = ref([])
const bulkBusy = ref(false)
let filterTimer = null

const taskListEl = ref(null)
let sortable = null

const longDateLabel = computed(() => formatLongDate(selectedDate.value))
const visibleOverdue = computed(() => (showAllOverdue.value ? overdueTasks.value : overdueTasks.value.slice(0, 2)))
const tagOptions = computed(() => {
  const seen = new Set()
  const result = []
  for (const task of allTasks.value) {
    for (const tag of parseTags(task.tags)) {
      const key = tag.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      result.push(tag)
    }
  }
  return result.sort((a, b) => a.localeCompare(b))
})

function priorityMeta(priority) {
  return PRIORITIES.find(item => item.value === priority) || PRIORITIES[1]
}

function priorityColor(priority) {
  return priorityMeta(priority).color
}

function priorityLabel(priority) {
  return priorityMeta(priority).label
}

function parseTags(value) {
  return parseTaskTags(value)
}

function subtaskProgress(task) {
  const list = task.subtasks || []
  const done = list.filter(item => Number(item.is_done) === 1).length
  return `${done}/${list.length}`
}

function shiftDay(amount) {
  tasksStore.shiftDay(amount)
}

async function loadDay() {
  try {
    await tasksStore.loadDay(selectedDate.value)
  } catch (err) {
    console.error('[Dawn Planner] Planner day failed to load:', err)
    ui.notify(err?.message || 'Tasks could not be loaded.', 'error')
  } finally {
    await nextTick()
    setupSortable()
  }
}

async function loadAll() {
  try {
    await tasksStore.loadAll({ ...filters.value })
  } catch (err) {
    console.error('[Dawn Planner] Planner tasks failed to load:', err)
    ui.notify(err?.message || 'Tasks could not be loaded.', 'error')
  }
}

async function loadCategories() {
  try {
    categories.value = await listTaskCategories()
  } catch {
    categories.value = []
  }
}

function resetFilters() {
  filters.value = defaultFilters()
}

function toggleSelectionMode() {
  selectionMode.value = !selectionMode.value
  if (!selectionMode.value) selectedIds.value = []
}

function toggleSelected(id) {
  const value = Number(id)
  const index = selectedIds.value.indexOf(value)
  if (index >= 0) selectedIds.value.splice(index, 1)
  else selectedIds.value.push(value)
}

function clearSelection() {
  selectedIds.value = []
}

async function onCategoriesChanged() {
  await loadCategories()
  const selectedCategory = filters.value.category
  if (selectedCategory && !categories.value.some(item => item.name === selectedCategory)) {
    filters.value.category = ''
  }
  if (tab.value === 'all') await loadAll()
}

function destroySortable() {
  if (sortable) {
    try {
      sortable.destroy()
    } catch {
      // Ignore cleanup errors.
    }
    sortable = null
  }
}

function setupSortable() {
  destroySortable()
  if (tab.value !== 'day' || !taskListEl.value) return
  sortable = Sortable.create(taskListEl.value, {
    animation: 170,
    handle: '.drag-handle',
    delay: 140,
    delayOnTouchOnly: true,
    touchStartThreshold: 5,
    ghostClass: 'drag-ghost',
    chosenClass: 'drag-chosen',
    onEnd: async evt => {
      if (evt.oldIndex === evt.newIndex) return
      const ids = Array.from(taskListEl.value?.children || []).map(el => Number(el.dataset.id)).filter(Boolean)
      try {
        await reorderTasks(ids)
      } catch (err) {
        ui.notify(err?.message || 'The task order could not be saved.', 'error')
        await loadDay()
      }
    }
  })
}

async function loadHistory(reset = true) {
  try {
    await tasksStore.loadHistory(reset)
  } catch (err) {
    ui.notify(err?.message || 'History could not be loaded.', 'error')
  }
}

async function openEditor(task = null) {
  let full = task || null
  if (task?.id) {
    try {
      const loaded = await getTaskWithSubtasks(task.id)
      if (loaded) full = loaded
    } catch {
      // Fall back to the list item.
    }
  }
  editingTask.value = full
  editorOpen.value = true
}

function openHistoryTask(task) {
  return openEditor(task)
}

async function completeTask(task) {
  try {
    await toggleTaskComplete(task.id)
  } catch (err) {
    ui.notify(err?.message || 'The task could not be updated.', 'error')
  }
}

function openTaskMenu(task) {
  menuTask.value = task
  taskMenuOpen.value = true
}

function closeTaskMenu() {
  taskMenuOpen.value = false
}

function menuEdit() {
  const task = menuTask.value
  closeTaskMenu()
  if (task) openEditor(task)
}

async function menuToggle() {
  const task = menuTask.value
  closeTaskMenu()
  if (!task) return
  try {
    await toggleTaskComplete(task.id)
  } catch (err) {
    ui.notify(err?.message || 'The task could not be updated.', 'error')
  }
}

async function menuDuplicate() {
  const task = menuTask.value
  closeTaskMenu()
  if (!task) return
  try {
    await duplicateTaskById(task.id, task.due_date || selectedDate.value)
  } catch (err) {
    ui.notify(err?.message || 'The task could not be duplicated.', 'error')
  }
}

async function menuMoveTomorrow() {
  const task = menuTask.value
  closeTaskMenu()
  if (!task) return
  try {
    await saveTask({ ...task, due_date: addDays(today.value, 1), reminder_at: '' }, { id: task.id })
  } catch (err) {
    ui.notify(err?.message || 'The task could not be moved.', 'error')
  }
}

function menuDelete() {
  const task = menuTask.value
  closeTaskMenu()
  if (!task) return
  openConfirm(
    'Delete this task?',
    `“${task.title}” and its subtasks will be removed from this device.`,
    'Delete task',
    async () => {
      await deleteTaskById(task.id)
    }
  )
}

function openConfirm(title, text, confirmLabel, action) {
  Object.assign(confirmState, { open: true, title, text, confirmLabel, action })
}

async function runConfirm() {
  if (confirmBusy.value || !confirmState.action) return
  confirmBusy.value = true
  try {
    await confirmState.action()
    confirmState.open = false
  } catch (err) {
    ui.notify(err?.message || 'That action could not be completed.', 'error')
  } finally {
    confirmBusy.value = false
  }
}

async function runBulk(action) {
  if (bulkBusy.value || !selectedIds.value.length) return
  bulkBusy.value = true
  try {
    await action()
    selectedIds.value = []
    if (tab.value === 'all') await loadAll()
  } catch (err) {
    ui.notify(err?.message || 'The selected tasks could not be updated.', 'error')
  } finally {
    bulkBusy.value = false
  }
}

function bulkComplete() {
  return runBulk(() => bulkCompleteTasks(selectedIds.value))
}

function bulkMove(toDate) {
  if (!isValidISO(toDate)) {
    ui.notify('Choose a valid date.', 'error')
    return
  }
  return runBulk(() => bulkMoveTasks(selectedIds.value, toDate))
}

function bulkCategory(category) {
  return runBulk(() => bulkUpdateTasks(selectedIds.value, { category }))
}

function bulkDelete() {
  if (bulkBusy.value || !selectedIds.value.length) return
  const ids = [...selectedIds.value]
  openConfirm(
    'Delete selected tasks?',
    `${ids.length} ${ids.length === 1 ? 'task' : 'tasks'} and their subtasks will be removed from this device.`,
    'Delete tasks',
    async () => {
      await bulkDeleteTasks(ids)
      selectedIds.value = []
      if (!selectedIds.value.length) selectionMode.value = false
      if (tab.value === 'all') await loadAll()
    }
  )
}

function openMove() {
  moveTargetDate.value = addDays(selectedDate.value || today.value, 1)
  moveOpen.value = true
}

async function confirmMove() {
  if (moving.value) return
  if (!isValidISO(moveTargetDate.value)) {
    ui.notify('Choose a valid date.', 'error')
    return
  }
  moving.value = true
  try {
    await moveIncompleteTasks(selectedDate.value, moveTargetDate.value)
    moveOpen.value = false
  } catch (err) {
    ui.notify(err?.message || 'The tasks could not be moved.', 'error')
  } finally {
    moving.value = false
  }
}

async function moveOverdueTask(task) {
  try {
    await saveTask({ ...task, due_date: selectedDate.value, reminder_at: '' }, { id: task.id })
    ui.notify('Task moved to ' + formatRelativeDay(selectedDate.value, today.value))
  } catch (err) {
    ui.notify(err?.message || 'The task could not be moved.', 'error')
  }
}

async function moveAllOverdue() {
  if (!overdueTasks.value.length) return
  const fromDates = [...new Set(overdueTasks.value.map(task => task.due_date))]
  try {
    for (const fromDate of fromDates) {
      await moveIncompleteTasks(fromDate, selectedDate.value)
    }
  } catch (err) {
    ui.notify(err?.message || 'Some overdue tasks could not be moved.', 'error')
  }
}

async function handleQuery() {
  const query = route.query || {}
  if (query.tab === 'history' || query.tab === 'all') {
    tab.value = query.tab
  }
  if (query.date && isValidISO(String(query.date))) {
    selectedDate.value = String(query.date)
  }
  if (query.overdue === '1') {
    tab.value = 'day'
    selectedDate.value = todayISO()
    showAllOverdue.value = true
  }
  if (query.task) {
    // Strip the deep-link query before opening the editor: navigating while a
    // q-dialog is visible makes Quasar close it again.
    const nextQuery = { ...route.query }
    delete nextQuery.task
    await router.replace({ path: '/planner', query: nextQuery })
    try {
      const task = await getTaskWithSubtasks(Number(query.task))
      if (task) await openEditor(task)
    } catch {
      // The task may have been deleted since the link was made.
    }
  }
}

function applyRefresh() {
  if (ui.locked) return
  if (tab.value === 'day') loadDay()
  else if (tab.value === 'all') loadAll()
  else loadHistory(true)
}

onMounted(async () => {
  await loadCategories()
  await handleQuery()
  applyRefresh()
})

watch(selectedDate, () => {
  if (tab.value === 'day') loadDay()
})

watch(
  filters,
  () => {
    if (tab.value !== 'all') return
    selectedIds.value = []
    if (filterTimer) clearTimeout(filterTimer)
    filterTimer = setTimeout(() => {
      filterTimer = null
      loadAll()
    }, 180)
  },
  { deep: true }
)

watch(tab, async value => {
  destroySortable()
  selectionMode.value = false
  selectedIds.value = []
  if (value === 'history') await loadHistory(true)
  else if (value === 'all') await loadAll()
  else {
    await loadDay()
  }
})

watch(() => ui.tick, applyRefresh)
watch(() => route.query, query => {
  if (query.task || query.overdue || query.date || query.tab) handleQuery()
})

onBeforeUnmount(() => {
  if (filterTimer) clearTimeout(filterTimer)
  destroySortable()
})
</script>

<style scoped>
.date-nav {
  display: flex;
  align-items: center;
  gap: 8px;
}

.date-input {
  border: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-weight: 800;
  font-size: 1rem;
  text-align: center;
  outline: none;
  padding: 4px 6px;
  border-radius: 10px;
  max-width: 170px;
}

.task-list {
  display: flex;
  flex-direction: column;
  gap: 11px;
}

.task-card {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 13px 10px 13px 7px;
  border-radius: 21px;
  overflow: visible;
}

.task-card::before {
  content: '';
  position: absolute;
  left: 0;
  top: 17px;
  bottom: 17px;
  width: 4px;
  border-radius: 0 4px 4px 0;
  background: var(--task-color, var(--lavender));
}

.task-card.is-selected {
  box-shadow: var(--clay-raised), 0 0 0 2px var(--clay);
}

.task-card.is-done {
  opacity: 0.78;
}

.task-card.is-done .task-title {
  text-decoration: line-through;
  color: var(--text-soft);
}

.task-card.is-cancelled {
  opacity: 0.6;
}

.task-card.is-cancelled .task-title {
  text-decoration: line-through;
}

.drag-handle {
  border: 0;
  background: transparent;
  color: var(--text-faint);
  width: 24px;
  height: 42px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  cursor: grab;
  touch-action: none;
  padding: 0;
  border-radius: 8px;
}

.drag-handle:active {
  cursor: grabbing;
  background: var(--surface-muted);
  color: var(--text-soft);
}

.task-check {
  align-self: flex-start;
  margin-top: 2px;
}

.task-body {
  min-width: 0;
  padding: 1px 2px;
  border-radius: 10px;
}

.task-title {
  font-size: 0.95rem;
  font-weight: 800;
  line-height: 1.32;
  color: var(--text);
  overflow-wrap: anywhere;
}

.task-desc {
  font-size: 0.8rem;
  color: var(--text-soft);
  margin-top: 3px;
  line-height: 1.4;
}

.task-meta {
  margin-top: 8px;
  row-gap: 5px;
}

.task-meta .badge {
  font-size: 0.66rem;
  padding: 3px 8px;
}

.task-menu-btn {
  align-self: flex-start;
  margin-top: 0;
}

.drag-ghost {
  opacity: 0.35;
}

.drag-chosen {
  box-shadow: var(--clay-pressed);
}

.overdue-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 8px;
  border-radius: 15px;
  background: rgba(255, 255, 255, 0.3);
}

.overdue-main {
  border: 0;
  background: transparent;
  text-align: left;
  color: var(--tone-ink);
  padding: 0;
  cursor: pointer;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.overdue-main .list-title {
  color: var(--tone-ink);
  font-size: 0.86rem;
}

.overdue-main .list-sub {
  color: var(--tone-ink-soft);
}

.overdue-row .btn {
  flex-shrink: 0;
  background: rgba(255, 255, 255, 0.5);
  color: var(--tone-ink);
}

.action-row {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 52px;
  border: 0;
  border-radius: 18px;
  background: var(--surface-muted);
  color: var(--text);
  font: inherit;
  font-weight: 800;
  font-size: 0.92rem;
  padding: 0 16px;
  cursor: pointer;
  text-align: left;
  transition: transform 0.12s ease, box-shadow 0.12s ease;
}

.action-row:active {
  transform: translateY(2px) scale(0.985);
  box-shadow: var(--clay-pressed);
}

.action-row--danger {
  background: rgba(207, 101, 101, 0.12);
  color: var(--danger);
}

.page-loading {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 32px 16px;
}
</style>
