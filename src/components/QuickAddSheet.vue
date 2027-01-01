<template>
  <ClaySheet
    :model-value="ui.quickAddOpen"
    title="Quick add"
    subtitle="Capture it now. It stays on your device."
    @update:model-value="onVisible"
  >
    <SegmentedControl :model-value="activeType" :options="quickOptions" aria-label="What do you want to add?" @update:model-value="setType" />

    <form id="quick-add-form" novalidate style="margin-top: 14px" @submit.prevent="save">
      <p v-if="error" class="form-error" role="alert">
        <CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" />
        <span>{{ error }}</span>
      </p>

      <!-- Quick task -->
      <template v-if="activeType === 'task'">
        <label class="field">
          <span class="field-label">Task title</span>
          <input v-model.trim="taskForm.title" class="field-input" type="text" maxlength="140" placeholder="What needs to get done?" autocomplete="off" />
        </label>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Due date</span>
            <input v-model="taskForm.due_date" class="field-input" type="date" />
          </label>
          <label class="field">
            <span class="field-label">Priority</span>
            <select v-model="taskForm.priority" class="field-select">
              <option v-for="item in PRIORITIES" :key="item.value" :value="item.value">{{ item.label }}</option>
            </select>
          </label>
        </div>
        <label class="field" style="margin-bottom: 0">
          <span class="field-label">Category</span>
          <select v-model="taskForm.category" class="field-select">
            <option v-for="item in categoryList('task')" :key="item.id || item.name" :value="item.name">{{ item.name }}</option>
          </select>
          <span class="field-hint">Need subtasks, notes, or a reminder? Open it in Planner after saving.</span>
        </label>
      </template>

      <!-- Quick event -->
      <template v-else-if="activeType === 'event'">
        <label class="field">
          <span class="field-label">Event title</span>
          <input v-model.trim="eventForm.title" class="field-input" type="text" maxlength="140" placeholder="What is happening?" autocomplete="off" />
        </label>
        <label class="field">
          <span class="field-label">Date</span>
          <input v-model="eventForm.start_date" class="field-input" type="date" />
        </label>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Starts</span>
            <input v-model="eventForm.start_time" class="field-input" type="time" />
          </label>
          <label class="field">
            <span class="field-label">Ends</span>
            <input v-model="eventForm.end_time" class="field-input" type="time" />
          </label>
        </div>
        <label class="field" style="margin-bottom: 0">
          <span class="field-label">Category</span>
          <select v-model="eventForm.category" class="field-select">
            <option v-for="item in categoryList('event')" :key="item.id || item.name" :value="item.name">{{ item.name }}</option>
          </select>
        </label>
      </template>

      <!-- Quick journal -->
      <template v-else-if="activeType === 'journal'">
        <label class="field">
          <span class="field-label">Title</span>
          <input v-model.trim="journalForm.title" class="field-input" type="text" maxlength="160" placeholder="Give this page a name (optional)" autocomplete="off" />
        </label>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Date</span>
            <input v-model="journalForm.entry_date" class="field-input" type="date" />
          </label>
          <label class="field">
            <span class="field-label">Mood</span>
            <select v-model="journalForm.mood" class="field-select">
              <option value="">No mood</option>
              <option v-for="mood in moodStore.moodOptions" :key="mood.value" :value="mood.value">{{ mood.emoji }} {{ mood.label }}</option>
            </select>
          </label>
        </div>
        <label class="field" style="margin-bottom: 0">
          <span class="field-label">Your thoughts</span>
          <textarea v-model.trim="journalForm.content" class="field-textarea" style="min-height: 150px" maxlength="5000" placeholder="Write freely…"></textarea>
          <span class="field-hint">For rich formatting, categories, and tags, open Journal after saving.</span>
        </label>
      </template>

      <!-- Quick expense -->
      <template v-else>
        <label class="field">
          <span class="field-label">Amount ({{ settings.currency }})</span>
          <input v-model="expenseForm.amount" class="field-input" style="font-size: 1.3rem; font-weight: 800; min-height: 56px" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" />
        </label>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Category</span>
            <select v-model="expenseForm.category" class="field-select">
              <option v-for="item in categoryList('expense')" :key="item.id || item.name" :value="item.name">{{ item.name }}</option>
            </select>
          </label>
          <label class="field">
            <span class="field-label">Date</span>
            <input v-model="expenseForm.transaction_date" class="field-input" type="date" />
          </label>
        </div>
        <label class="field" style="margin-bottom: 0">
          <span class="field-label">Note</span>
          <input v-model.trim="expenseForm.note" class="field-input" type="text" maxlength="160" placeholder="What was this for?" />
        </label>
      </template>
    </form>

    <template #footer>
      <button type="button" class="btn btn-ghost" @click="close">Cancel</button>
      <button type="submit" form="quick-add-form" class="btn btn-primary" :disabled="saving">
        <LoaderCircle v-if="saving" :size="17" class="spin" />
        {{ saving ? 'Saving…' : saveLabel }}
      </button>
    </template>
  </ClaySheet>
</template>

<script setup>
import { ref, reactive, computed, watch } from 'vue'
import { CircleAlert, ListTodo, CalendarClock, NotebookPen, Receipt, LoaderCircle } from 'lucide-vue-next'
import ClaySheet from 'src/components/ClaySheet.vue'
import SegmentedControl from 'src/components/SegmentedControl.vue'
import { PRIORITIES } from 'src/utils/constants'
import { useMoodStore } from 'src/services/MoodSettingsService'
import { todayISO } from 'src/utils/dates'
import { textToRichHtml } from 'src/utils/journal'
import { useFormat } from 'src/composables/useFormat'
import { useUiStore } from 'src/stores/ui'
import { listCategories } from 'src/database/repositories/categoryRepository'
import { saveTask } from 'src/services/TaskService'
import { newTaskKey } from 'src/utils/taskDedupe'
import { saveEvent } from 'src/services/EventService'
import { saveJournalEntry } from 'src/services/JournalService'
import { saveTransaction } from 'src/services/FinanceService'

const ui = useUiStore()
const moodStore = useMoodStore()
const { settings } = useFormat()

const quickOptions = [
  { value: 'task', label: 'Task', icon: ListTodo },
  { value: 'event', label: 'Event', icon: CalendarClock },
  { value: 'journal', label: 'Journal', icon: NotebookPen },
  { value: 'expense', label: 'Expense', icon: Receipt }
]

const fallbackCategories = {
  task: [{ id: 'fallback-personal', name: 'Personal' }, { id: 'fallback-work', name: 'Work' }],
  event: [{ id: 'fallback-personal', name: 'Personal' }, { id: 'fallback-work', name: 'Work' }],
  expense: [{ id: 'fallback-food', name: 'Food' }, { id: 'fallback-transport', name: 'Transport' }, { id: 'fallback-other', name: 'Other' }],
  journal: [{ id: 'fallback-daily', name: 'Daily' }]
}

const activeType = ref('task')
const saving = ref(false)
const error = ref('')
let taskSubmissionKey = ''
const categories = reactive({ task: [], event: [], expense: [], journal: [] })

const taskForm = reactive(blankTask())
const eventForm = reactive(blankEvent())
const journalForm = reactive(blankJournal())
const expenseForm = reactive(blankExpense())

const saveLabel = computed(() => ({
  task: 'Add task',
  event: 'Add event',
  journal: 'Save entry',
  expense: 'Add expense'
}[activeType.value] || 'Save'))

function blankTask() {
  return { title: '', due_date: todayISO(), priority: 'medium', category: 'Personal' }
}

function blankEvent() {
  return { title: '', start_date: todayISO(), start_time: '09:00', end_time: '10:00', category: 'Personal' }
}

function blankJournal() {
  return { title: '', entry_date: todayISO(), mood: '', content: '' }
}

function blankExpense() {
  return { amount: '', category: 'Food', transaction_date: todayISO(), note: '' }
}

function categoryList(key) {
  const list = categories[key]
  return list && list.length ? list : fallbackCategories[key]
}

function normalizeType(type) {
  if (type === 'transaction' || type === 'expense') return 'expense'
  if (type === 'event' || type === 'journal' || type === 'task') return type
  return 'task'
}

function setType(type) {
  activeType.value = normalizeType(type)
  error.value = ''
  if (activeType.value === 'expense') {
    const list = categoryList('expense')
    if (!list.some(item => item.name === expenseForm.category)) expenseForm.category = list[0]?.name || 'Other'
  }
}

function resetForms() {
  Object.assign(taskForm, blankTask())
  Object.assign(eventForm, blankEvent())
  Object.assign(journalForm, blankJournal())
  Object.assign(expenseForm, blankExpense())
  taskSubmissionKey = newTaskKey()
}

function onVisible(value) {
  if (!value) close()
}

function close() {
  ui.closeQuickAdd()
}

async function loadCategories() {
  try {
    const [taskRows, eventRows, expenseRows, journalRows] = await Promise.all([
      listCategories('task'),
      listCategories('event'),
      listCategories('finance_expense'),
      listCategories('journal')
    ])
    categories.task = taskRows
    categories.event = eventRows
    categories.expense = expenseRows
    categories.journal = journalRows
  } catch {
    // Fallback category lists stay available.
  }
  const taskList = categoryList('task')
  if (!taskList.some(item => item.name === taskForm.category)) taskForm.category = taskList[0]?.name || 'Personal'
  const eventList = categoryList('event')
  if (!eventList.some(item => item.name === eventForm.category)) eventForm.category = eventList[0]?.name || 'Personal'
  const expenseList = categoryList('expense')
  if (!expenseList.some(item => item.name === expenseForm.category)) expenseForm.category = expenseList[0]?.name || 'Other'
}

async function save() {
  if (saving.value) return
  error.value = ''
  saving.value = true
  try {
    if (activeType.value === 'task') {
      if (!taskForm.title.trim()) throw new Error('Please give your task a title.')
      await saveTask(
        { ...taskForm, recurrence: 'none', is_recurring: 0 },
        { subtasks: [], idempotencyKey: taskSubmissionKey }
      )
      taskSubmissionKey = ''
    } else if (activeType.value === 'event') {
      if (!eventForm.title.trim()) throw new Error('Please give your event a title.')
      if (eventForm.end_time <= eventForm.start_time) throw new Error('End time must be after the start time.')
      await saveEvent({
        ...eventForm,
        end_date: eventForm.start_date,
        all_day: false,
        description: '',
        location: '',
        color: '#C9E1FA',
        recurrence: 'none',
        reminder_minutes: 15
      })
    } else if (activeType.value === 'journal') {
      if (!journalForm.title.trim() && !journalForm.content.trim()) {
        throw new Error('Write a title or some words before saving.')
      }
      await saveJournalEntry({
        title: journalForm.title,
        content: textToRichHtml(journalForm.content),
        entry_date: journalForm.entry_date,
        category: 'Daily',
        tags: '',
        mood: journalForm.mood || null,
        is_favorite: 0
      })
    } else {
      const amount = Number(expenseForm.amount)
      if (!Number.isFinite(amount) || amount <= 0) throw new Error('Enter an amount greater than zero.')
      await saveTransaction({
        type: 'expense',
        amount,
        category: expenseForm.category,
        note: expenseForm.note,
        transaction_date: expenseForm.transaction_date,
        is_recurring: false,
        recurrence: 'none',
        parent_id: null
      })
    }
    ui.closeQuickAdd()
  } catch (err) {
    error.value = err?.message || 'This record could not be saved.'
  } finally {
    saving.value = false
  }
}

watch(
  () => ui.quickAddOpen,
  async open => {
    if (!open) return
    resetForms()
    error.value = ''
    saving.value = false
    activeType.value = normalizeType(ui.quickAddType)
    await Promise.all([loadCategories(), moodStore.load()])
    setType(activeType.value)
  }
)

watch(
  () => ui.quickAddType,
  type => {
    if (ui.quickAddOpen) setType(type)
  }
)
</script>

<style scoped>
.spin {
  animation: spin 0.8s linear infinite;
}
</style>
