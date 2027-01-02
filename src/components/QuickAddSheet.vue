<template>
  <ClaySheet
    :model-value="ui.quickAddOpen"
    title="Quick capture"
    subtitle="Capture it now. It stays on your device."
    @update:model-value="onVisible"
  >
    <!-- Natural language -->
    <section class="capture-nl">
      <label class="field" style="margin-bottom: 8px">
        <span class="field-label">Type naturally</span>
        <textarea
          v-model="nlText"
          class="field-textarea capture-nl__input"
          rows="2"
          maxlength="500"
          placeholder='Try: "Remind me to buy groceries tomorrow at 5 PM"'
          @keydown.ctrl.enter.prevent="interpret"
          @keydown.meta.enter.prevent="interpret"
        ></textarea>
      </label>
      <div class="capture-nl__actions">
        <span class="tiny">Or pick a type below and fill the fields.</span>
        <div class="row-center" style="gap: 6px; flex-wrap: wrap; justify-content: flex-end">
          <button type="button" class="btn btn-sm btn-soft" :disabled="!nlText.trim()" title="Open Dawn AI with this text for questions or confirmed commands" @click="openInDawnAi">
            <Sparkles :size="15" /> Ask Dawn AI
          </button>
          <button type="button" class="btn btn-sm btn-primary" :disabled="!nlText.trim() || parsing" @click="interpret">
            <LoaderCircle v-if="parsing" :size="15" class="spin" />
            <Sparkles v-else :size="15" />
            {{ parsing ? 'Reading…' : 'Interpret' }}
          </button>
        </div>
      </div>

      <div v-if="parsedPreview" class="capture-preview" role="status">
        <div class="row-between">
          <p class="capture-preview__title">
            <Sparkles :size="15" /> Interpreted as {{ typeLabel(parsedPreview.intent) }}
          </p>
          <button type="button" class="text-link" @click="clearPreview">Clear</button>
        </div>
        <div v-if="previewRows.length" class="capture-preview__rows">
          <div v-for="row in previewRows" :key="row.label" class="capture-preview__row">
            <span class="capture-preview__label">{{ row.label }}</span>
            <span class="capture-preview__value">{{ row.value }}</span>
          </div>
        </div>
        <p v-else class="tiny">Not enough detail yet. Complete the form below.</p>
        <p v-if="parsedPreview.requires_clarification || parsedPreview.ambiguous" class="capture-preview__warning">
          <CircleAlert :size="14" /> Some details may be unclear. Check the fields below before saving.
        </p>
        <p class="capture-preview__note">
          Nothing is saved yet. Review the fields below, then press <strong>{{ saveLabel }}</strong> to confirm.
        </p>
      </div>
    </section>

    <!-- Capture type picker -->
    <div class="capture-types" role="tablist" aria-label="Capture type">
      <button
        v-for="item in captureTypes"
        :key="item.value"
        type="button"
        role="tab"
        :aria-selected="activeType === item.value"
        class="capture-type"
        :class="{ active: activeType === item.value }"
        @click="setType(item.value)"
      >
        <component :is="item.icon" :size="16" />
        <span>{{ item.label }}</span>
      </button>
    </div>

    <form id="quick-add-form" novalidate style="margin-top: 14px" @submit.prevent="save">
      <p v-if="error" class="form-error" role="alert">
        <CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" />
        <span>{{ error }}</span>
      </p>

      <!-- Quick task -->
      <template v-if="activeType === 'task'">
        <label class="field">
          <span class="field-label">Task title</span>
          <input v-model.trim="forms.task.title" class="field-input" type="text" maxlength="140" placeholder="What needs to get done?" autocomplete="off" />
        </label>
        <label class="field">
          <span class="field-label">Description (optional)</span>
          <textarea v-model.trim="forms.task.description" class="field-textarea" rows="2" maxlength="600" placeholder="Extra details"></textarea>
        </label>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Due date</span>
            <input v-model="forms.task.due_date" class="field-input" type="date" />
          </label>
          <label class="field">
            <span class="field-label">Scheduled time (optional)</span>
            <input v-model="forms.task.start_time" class="field-input" type="time" />
          </label>
        </div>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Priority</span>
            <select v-model="forms.task.priority" class="field-select">
              <option v-for="item in PRIORITIES" :key="item.value" :value="item.value">{{ item.label }}</option>
            </select>
          </label>
          <label class="field">
            <span class="field-label">Category</span>
            <select v-model="forms.task.category" class="field-select">
              <option v-for="item in categoryList('task')" :key="item.id || item.name" :value="item.name">{{ item.name }}</option>
            </select>
          </label>
        </div>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Repeats</span>
            <select v-model="forms.task.recurrence" class="field-select">
              <option value="none">Does not repeat</option>
              <option value="daily">Daily</option>
              <option value="weekdays">Weekdays</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
            </select>
          </label>
          <label class="field">
            <span class="field-label">Tags</span>
            <input v-model.trim="forms.task.tags" class="field-input" type="text" maxlength="200" placeholder="work, errands" />
          </label>
        </div>
        <label class="capture-check">
          <input v-model="inboxOnly" type="checkbox" />
          <span>Keep in Capture Inbox to organize later</span>
        </label>
      </template>

      <!-- Quick event -->
      <template v-else-if="activeType === 'event'">
        <label class="field">
          <span class="field-label">Event title</span>
          <input v-model.trim="forms.event.title" class="field-input" type="text" maxlength="140" placeholder="What is happening?" autocomplete="off" />
        </label>
        <label class="field">
          <span class="field-label">Date</span>
          <input v-model="forms.event.start_date" class="field-input" type="date" />
        </label>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Starts</span>
            <input v-model="forms.event.start_time" class="field-input" type="time" />
          </label>
          <label class="field">
            <span class="field-label">Ends</span>
            <input v-model="forms.event.end_time" class="field-input" type="time" />
          </label>
        </div>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Category</span>
            <select v-model="forms.event.category" class="field-select">
              <option v-for="item in categoryList('event')" :key="item.id || item.name" :value="item.name">{{ item.name }}</option>
            </select>
          </label>
          <label class="field">
            <span class="field-label">Repeats</span>
            <select v-model="forms.event.recurrence" class="field-select">
              <option value="none">Does not repeat</option>
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
              <option value="yearly">Yearly</option>
            </select>
          </label>
        </div>
      </template>

      <!-- Quick note -->
      <template v-else-if="activeType === 'note'">
        <label class="field">
          <span class="field-label">Note title</span>
          <input v-model.trim="forms.note.title" class="field-input" type="text" maxlength="140" placeholder="Give this note a name" autocomplete="off" />
        </label>
        <label class="field">
          <span class="field-label">Content</span>
          <textarea v-model.trim="forms.note.content" class="field-textarea" rows="4" maxlength="4000" placeholder="Write it down before it slips away…"></textarea>
        </label>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Tags</span>
            <input v-model.trim="forms.note.tags" class="field-input" type="text" maxlength="200" placeholder="work, ideas" />
          </label>
          <label class="field">
            <span class="field-label">Category</span>
            <input v-model.trim="forms.note.category" class="field-input" type="text" maxlength="60" placeholder="Personal" />
          </label>
        </div>
        <p class="form-note">
          <Lightbulb :size="15" style="flex-shrink: 0; margin-top: 1px" />
          <span>Notes are saved in your Capture Inbox until you organize them.</span>
        </p>
      </template>

      <!-- Quick reminder -->
      <template v-else-if="activeType === 'reminder'">
        <label class="field">
          <span class="field-label">Reminder title</span>
          <input v-model.trim="forms.reminder.title" class="field-input" type="text" maxlength="140" placeholder="What should I remind you about?" autocomplete="off" />
        </label>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Date</span>
            <input v-model="forms.reminder.reminder_date" class="field-input" type="date" />
          </label>
          <label class="field">
            <span class="field-label">Time</span>
            <input v-model="forms.reminder.reminder_time" class="field-input" type="time" />
          </label>
        </div>
        <label class="field">
          <span class="field-label">Reminder type</span>
          <select v-model="forms.reminder.repeat" class="field-select">
            <option value="none">One time</option>
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
            <option value="monthly">Monthly</option>
            <option value="yearly">Yearly</option>
          </select>
        </label>
        <label class="field">
          <span class="field-label">Note (optional)</span>
          <input v-model.trim="forms.reminder.note" class="field-input" type="text" maxlength="200" placeholder="Extra details" />
        </label>
        <label class="capture-check">
          <input v-model="forms.reminder.requestPermission" type="checkbox" />
          <span>Ask for notification permission when needed</span>
        </label>
      </template>

      <!-- Quick idea -->
      <template v-else-if="activeType === 'idea'">
        <label class="field">
          <span class="field-label">Idea title</span>
          <input v-model.trim="forms.idea.title" class="field-input" type="text" maxlength="140" placeholder="A spark worth keeping" autocomplete="off" />
        </label>
        <label class="field">
          <span class="field-label">Description</span>
          <textarea v-model.trim="forms.idea.content" class="field-textarea" rows="3" maxlength="2000" placeholder="What is the idea?"></textarea>
        </label>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Tags</span>
            <input v-model.trim="forms.idea.tags" class="field-input" type="text" maxlength="200" placeholder="project, hobby" />
          </label>
          <label class="field">
            <span class="field-label">Related goal</span>
            <select v-model="forms.idea.related_goal_id" class="field-select">
              <option value="">No goal</option>
              <option v-for="goal in goals" :key="goal.id" :value="String(goal.id)">{{ goal.title }}</option>
            </select>
          </label>
        </div>
        <p class="form-note">
          <Lightbulb :size="15" style="flex-shrink: 0; margin-top: 1px" />
          <span>Ideas are saved in your Capture Inbox until you organize them.</span>
        </p>
      </template>

      <!-- Quick journal -->
      <template v-else-if="activeType === 'journal'">
        <label class="field">
          <span class="field-label">Title</span>
          <input v-model.trim="forms.journal.title" class="field-input" type="text" maxlength="160" placeholder="Give this page a name (optional)" autocomplete="off" />
        </label>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Date</span>
            <input v-model="forms.journal.entry_date" class="field-input" type="date" />
          </label>
          <label class="field">
            <span class="field-label">Mood</span>
            <select v-model="forms.journal.mood" class="field-select">
              <option value="">No mood</option>
              <option v-for="mood in moodStore.moodOptions" :key="mood.value" :value="mood.value">{{ mood.emoji }} {{ mood.label }}</option>
            </select>
          </label>
        </div>
        <label class="field">
          <span class="field-label">Your thoughts</span>
          <textarea v-model.trim="forms.journal.content" class="field-textarea" style="min-height: 140px" maxlength="5000" placeholder="Write freely…"></textarea>
        </label>
        <label class="field">
          <span class="field-label">Optional tags</span>
          <input v-model.trim="forms.journal.tags" class="field-input" type="text" maxlength="200" placeholder="reflection, grateful" />
        </label>
        <label class="capture-check">
          <input v-model="inboxOnly" type="checkbox" />
          <span>Keep in Capture Inbox to organize later</span>
        </label>
      </template>

      <!-- Quick expense -->
      <template v-else-if="activeType === 'expense'">
        <label class="field">
          <span class="field-label">Amount ({{ settings.currency }})</span>
          <input v-model="forms.expense.amount" class="field-input" style="font-size: 1.3rem; font-weight: 800; min-height: 56px" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" />
        </label>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Category</span>
            <select v-model="forms.expense.category" class="field-select">
              <option v-for="item in categoryList('expense')" :key="item.id || item.name" :value="item.name">{{ item.name }}</option>
            </select>
          </label>
          <label class="field">
            <span class="field-label">Date</span>
            <input v-model="forms.expense.transaction_date" class="field-input" type="date" />
          </label>
        </div>
        <label class="field">
          <span class="field-label">Payment account</span>
          <select v-model="forms.expense.account_id" class="field-select">
            <option value="">No account</option>
            <option v-for="account in accounts" :key="account.id" :value="String(account.id)">{{ account.name }}</option>
          </select>
        </label>
        <label class="field" style="margin-bottom: 0">
          <span class="field-label">Description</span>
          <input v-model.trim="forms.expense.note" class="field-input" type="text" maxlength="160" placeholder="What was this for?" />
        </label>
      </template>

      <!-- Quick habit log -->
      <template v-else>
        <div v-if="!habits.length" class="form-note">
          <Info :size="15" style="flex-shrink: 0; margin-top: 1px" />
          <span>No habits yet. Create a habit first, then log it here.</span>
        </div>
        <label class="field">
          <span class="field-label">Habit</span>
          <select v-model="forms.habit.habit_id" class="field-select">
            <option value="">Choose a habit</option>
            <option v-for="habit in habits" :key="habit.id" :value="String(habit.id)">{{ habit.name }}</option>
          </select>
        </label>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Date</span>
            <input v-model="forms.habit.log_date" class="field-input" type="date" />
          </label>
          <label class="field">
            <span class="field-label">Status</span>
            <select v-model="forms.habit.completed" class="field-select">
              <option :value="true">Completed</option>
              <option :value="false">Not completed</option>
            </select>
          </label>
        </div>
        <label class="field" style="margin-bottom: 0">
          <span class="field-label">Notes (optional)</span>
          <input v-model.trim="forms.habit.notes" class="field-input" type="text" maxlength="200" placeholder="How did it go?" />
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
import { useRouter } from 'vue-router'
import {
  CircleAlert, Sparkles, LoaderCircle, ListTodo, StickyNote, Bell, Lightbulb, NotebookPen,
  Receipt, Flame, CalendarClock, Info
} from 'lucide-vue-next'
import ClaySheet from 'src/components/ClaySheet.vue'
import { PRIORITIES } from 'src/utils/constants'
import { useMoodStore } from 'src/services/MoodSettingsService'
import { todayISO } from 'src/utils/dates'
import { useFormat } from 'src/composables/useFormat'
import { useUiStore } from 'src/stores/ui'
import { listCategories } from 'src/database/repositories/categoryRepository'
import { listAccounts } from 'src/services/AccountService'
import { getGoalsWithMilestones } from 'src/services/GoalService'
import { getHabitsWithStats } from 'src/services/HabitService'
import { parseCaptureInput, capturePreviewRows } from 'src/utils/captureParser'
import { newCaptureKey, saveCapture } from 'src/services/QuickCaptureService'

const router = useRouter()
const ui = useUiStore()
const moodStore = useMoodStore()
const { settings } = useFormat()

const captureTypes = [
  { value: 'task', label: 'Task', icon: ListTodo },
  { value: 'note', label: 'Note', icon: StickyNote },
  { value: 'reminder', label: 'Reminder', icon: Bell },
  { value: 'idea', label: 'Idea', icon: Lightbulb },
  { value: 'journal', label: 'Journal', icon: NotebookPen },
  { value: 'expense', label: 'Expense', icon: Receipt },
  { value: 'habit', label: 'Habit', icon: Flame },
  { value: 'event', label: 'Event', icon: CalendarClock }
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
const nlText = ref('')
const parsing = ref(false)
const parsedPreview = ref(null)
const inboxOnly = ref(false)
let submissionKey = ''
let openedFromType = 'task'

const categories = reactive({ task: [], event: [], expense: [], journal: [] })
const accounts = ref([])
const goals = ref([])
const habits = ref([])

const forms = reactive({
  task: blankTask(),
  event: blankEvent(),
  note: blankNote(),
  reminder: blankReminder(),
  idea: blankIdea(),
  journal: blankJournal(),
  expense: blankExpense(),
  habit: blankHabit()
})

const previewRows = computed(() => capturePreviewRows(parsedPreview.value))

const saveLabel = computed(() => ({
  task: inboxOnly.value ? 'Save to inbox' : 'Add task',
  event: 'Add event',
  note: 'Save note',
  reminder: 'Set reminder',
  idea: 'Save idea',
  journal: inboxOnly.value ? 'Save to inbox' : 'Save entry',
  expense: 'Add expense',
  habit: forms.habit.completed ? 'Log habit' : 'Update habit log'
}[activeType.value] || 'Save'))

function blankTask() {
  return { title: '', description: '', due_date: todayISO(), start_time: '', priority: 'medium', category: 'Personal', recurrence: 'none', tags: '' }
}
function blankEvent() {
  return { title: '', start_date: todayISO(), start_time: '09:00', end_time: '10:00', category: 'Personal', recurrence: 'none' }
}
function blankNote() {
  return { title: '', content: '', tags: '', category: '' }
}
function blankReminder() {
  return { title: '', reminder_date: todayISO(), reminder_time: '09:00', repeat: 'none', note: '', requestPermission: true }
}
function blankIdea() {
  return { title: '', content: '', tags: '', related_goal_id: '' }
}
function blankJournal() {
  return { title: '', entry_date: todayISO(), mood: '', content: '', tags: '' }
}
function blankExpense() {
  return { amount: '', category: 'Food', account_id: '', transaction_date: todayISO(), note: '' }
}
function blankHabit() {
  return { habit_id: '', log_date: todayISO(), completed: true, notes: '' }
}

function categoryList(key) {
  const list = categories[key]
  return list && list.length ? list : fallbackCategories[key]
}

function typeLabel(type) {
  return captureTypes.find(item => item.value === type)?.label || type
}

function normalizeType(type) {
  if (type === 'transaction' || type === 'expense') return 'expense'
  const allowed = captureTypes.map(item => item.value)
  return allowed.includes(type) ? type : 'task'
}

function setType(type) {
  const next = normalizeType(type)
  if (activeType.value !== next) {
    activeType.value = next
    parsedPreview.value = null
    submissionKey = newCaptureKey(next)
  }
  error.value = ''
  if (activeType.value === 'expense') {
    const list = categoryList('expense')
    if (!list.some(item => item.name === forms.expense.category)) forms.expense.category = list[0]?.name || 'Other'
  }
}

function resetForms() {
  Object.assign(forms.task, blankTask())
  Object.assign(forms.event, blankEvent())
  Object.assign(forms.note, blankNote())
  Object.assign(forms.reminder, blankReminder())
  Object.assign(forms.idea, blankIdea())
  Object.assign(forms.journal, blankJournal())
  Object.assign(forms.expense, blankExpense())
  Object.assign(forms.habit, blankHabit())
  nlText.value = ''
  parsedPreview.value = null
  inboxOnly.value = false
  error.value = ''
}

function onVisible(value) {
  if (!value) close()
}

function close() {
  ui.closeQuickAdd()
}

function clearPreview() {
  parsedPreview.value = null
}

function startTimePlusHour(time) {
  const [h, m] = String(time || '09:00').split(':').map(Number)
  const total = ((Number.isFinite(h) ? h : 9) * 60 + (Number.isFinite(m) ? m : 0) + 60) % (24 * 60)
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

function pickCategory(key, suggested) {
  if (!suggested) return null
  const list = categoryList(key)
  const match = list.find(item => item.name.toLowerCase() === String(suggested).toLowerCase()) ||
    list.find(item => item.name.toLowerCase().includes(String(suggested).toLowerCase()))
  return match?.name || null
}

function applyParsed(parsed) {
  const tags = (parsed.tags || []).join(', ')
  if (parsed.intent === 'task') {
    Object.assign(forms.task, {
      title: parsed.title || '',
      description: parsed.content || '',
      due_date: parsed.date || todayISO(),
      start_time: parsed.time || '',
      priority: parsed.priority || 'medium',
      category: pickCategory('task', parsed.category) || forms.task.category,
      recurrence: ['none', 'daily', 'weekdays', 'weekly', 'monthly'].includes(parsed.recurrence) ? parsed.recurrence : 'none',
      tags
    })
  } else if (parsed.intent === 'event') {
    const start = parsed.time || '09:00'
    Object.assign(forms.event, {
      title: parsed.title || '',
      start_date: parsed.date || todayISO(),
      start_time: start,
      end_time: startTimePlusHour(start),
      category: pickCategory('event', parsed.category) || forms.event.category,
      recurrence: ['none', 'daily', 'weekly', 'monthly', 'yearly'].includes(parsed.recurrence) ? parsed.recurrence : 'none'
    })
  } else if (parsed.intent === 'reminder') {
    Object.assign(forms.reminder, {
      title: parsed.title || '',
      reminder_date: parsed.date || todayISO(),
      reminder_time: parsed.time || '09:00',
      repeat: ['none', 'daily', 'weekly', 'monthly', 'yearly'].includes(parsed.recurrence) ? parsed.recurrence : 'none',
      note: parsed.content || ''
    })
  } else if (parsed.intent === 'journal') {
    Object.assign(forms.journal, {
      title: parsed.title && parsed.content && parsed.title !== parsed.content.slice(0, parsed.title.length) ? parsed.title : '',
      entry_date: parsed.date || todayISO(),
      content: parsed.content || parsed.title || '',
      tags
    })
  } else if (parsed.intent === 'expense') {
    Object.assign(forms.expense, {
      amount: parsed.amount ?? '',
      category: pickCategory('expense', parsed.category) || forms.expense.category || 'Other',
      transaction_date: parsed.date || todayISO(),
      note: parsed.content || parsed.title || ''
    })
  } else if (parsed.intent === 'note') {
    Object.assign(forms.note, {
      title: parsed.title || '',
      content: parsed.content || parsed.title || '',
      tags,
      category: parsed.category || ''
    })
  } else if (parsed.intent === 'idea') {
    Object.assign(forms.idea, {
      title: parsed.title || '',
      content: parsed.content || parsed.title || '',
      tags
    })
  } else if (parsed.intent === 'habit') {
    const wanted = String(parsed.title || '').toLowerCase()
    const match = habits.value.find(habit => String(habit.name || '').toLowerCase().includes(wanted) || wanted.includes(String(habit.name || '').toLowerCase()))
    Object.assign(forms.habit, {
      habit_id: match ? String(match.id) : forms.habit.habit_id,
      completed: true,
      notes: parsed.content && parsed.content !== parsed.title ? parsed.content : ''
    })
  }
}

function openInDawnAi() {
  const text = nlText.value.trim()
  if (!text) return
  close()
  router.push({ path: '/ai', query: { q: text.slice(0, 1000) } })
}

async function interpret() {
  if (!nlText.value.trim() || parsing.value) return
  parsing.value = true
  error.value = ''
  try {
    const parsed = parseCaptureInput(nlText.value)
    parsedPreview.value = parsed
    activeType.value = normalizeType(parsed.intent)
    inboxOnly.value = false
    submissionKey = newCaptureKey(activeType.value)
    applyParsed(parsed)
  } catch (err) {
    error.value = err?.message || 'Could not read that text.'
  } finally {
    parsing.value = false
  }
}

async function loadReferenceData() {
  try {
    const [taskRows, eventRows, expenseRows, journalRows, accountRows, goalRows, habitRows] = await Promise.all([
      listCategories('task'),
      listCategories('event'),
      listCategories('finance_expense'),
      listCategories('journal'),
      listAccounts({ includeArchived: false }),
      getGoalsWithMilestones(),
      getHabitsWithStats({ includeArchived: false })
    ])
    categories.task = taskRows
    categories.event = eventRows
    categories.expense = expenseRows
    categories.journal = journalRows
    accounts.value = accountRows || []
    goals.value = (goalRows || []).filter(goal => !['completed', 'archived', 'cancelled'].includes(String(goal.status || 'active')))
    habits.value = habitRows || []
  } catch {
    // Fallback lists stay available.
  }
  const taskList = categoryList('task')
  if (!taskList.some(item => item.name === forms.task.category)) forms.task.category = taskList[0]?.name || 'Personal'
  const eventList = categoryList('event')
  if (!eventList.some(item => item.name === forms.event.category)) forms.event.category = eventList[0]?.name || 'Personal'
  const expenseList = categoryList('expense')
  if (!expenseList.some(item => item.name === forms.expense.category)) forms.expense.category = expenseList[0]?.name || 'Other'
}

function collectForm() {
  const type = activeType.value
  if (type === 'expense') return { ...forms.expense }
  if (type === 'habit') return { ...forms.habit, completed: Boolean(forms.habit.completed) }
  if (type === 'idea') return { ...forms.idea, related_goal_id: forms.idea.related_goal_id || null }
  return { ...forms[type] }
}

async function save() {
  if (saving.value) return
  error.value = ''
  saving.value = true
  try {
    const type = activeType.value
    const key = submissionKey || newCaptureKey(type)
    const result = await saveCapture({
      type,
      form: collectForm(),
      idempotencyKey: key,
      inboxOnly: ['task', 'journal'].includes(type) && inboxOnly.value
    })
    const messages = {
      task: 'Task added',
      event: 'Event added',
      journal: 'Journal entry saved',
      expense: 'Expense added',
      reminder: 'Reminder scheduled',
      habit: result.completed ? 'Habit logged' : 'Habit log updated',
      note: 'Note saved to Capture Inbox',
      idea: 'Idea saved to Capture Inbox'
    }
    ui.notify(result.inbox && type !== 'note' && type !== 'idea' ? 'Saved to Capture Inbox' : (messages[type] || 'Captured'))
    submissionKey = newCaptureKey(type)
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
    saving.value = false
    openedFromType = normalizeType(ui.quickAddType)
    activeType.value = openedFromType
    submissionKey = newCaptureKey(activeType.value)
    await Promise.all([loadReferenceData(), moodStore.load().catch(() => {})])
    setType(activeType.value)
  }
)

watch(
  () => ui.quickAddType,
  type => {
    if (!ui.quickAddOpen) return
    const next = normalizeType(type)
    if (next !== activeType.value) {
      setType(next)
      parsedPreview.value = null
    }
  }
)
</script>

<style scoped>
.spin {
  animation: spin 0.8s linear infinite;
}

.capture-nl {
  padding: 12px;
  border-radius: 18px;
  background: var(--surface-strong);
  margin-bottom: 12px;
}

.capture-nl__input {
  min-height: 68px;
}

.capture-nl__actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.capture-preview {
  margin-top: 10px;
  padding: 10px 11px;
  border-radius: 15px;
  background: color-mix(in srgb, var(--lavender) 28%, transparent);
}

.capture-preview__title {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  font-size: 0.8rem;
  font-weight: 800;
  color: var(--text);
}

.capture-preview__rows {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: 7px;
}

.capture-preview__row {
  display: flex;
  gap: 8px;
  font-size: 0.76rem;
}

.capture-preview__label {
  width: 66px;
  flex-shrink: 0;
  color: var(--text-soft);
  font-weight: 700;
}

.capture-preview__value {
  color: var(--text);
  word-break: break-word;
}

.capture-preview__warning {
  display: flex;
  align-items: flex-start;
  gap: 5px;
  margin: 7px 0 0;
  font-size: 0.72rem;
  font-weight: 600;
  color: var(--tone-ink, var(--text));
}

.capture-preview__note {
  margin: 6px 0 0;
  font-size: 0.7rem;
  color: var(--text-soft);
}

.capture-types {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.capture-type {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 7px 11px;
  border: 0;
  border-radius: 12px;
  background: var(--surface-strong);
  color: var(--text-soft);
  font: inherit;
  font-size: 0.76rem;
  font-weight: 700;
  cursor: pointer;
  transition: box-shadow 0.15s ease, color 0.15s ease;
}

.capture-type.active {
  color: var(--text);
  box-shadow: var(--clay-inset), 0 0 0 2px rgba(169, 120, 98, 0.2);
}

.capture-type:focus-visible {
  outline: none;
  box-shadow: var(--clay-inset), 0 0 0 2px var(--clay);
}

.capture-check {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 2px;
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--text);
}

.capture-check input {
  accent-color: var(--clay, #a97862);
}

.text-link {
  border: 0;
  background: transparent;
  font: inherit;
  font-size: 0.72rem;
  font-weight: 700;
  color: var(--text-soft);
  cursor: pointer;
  padding: 0;
}
</style>
