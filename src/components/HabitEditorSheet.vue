<template>
  <ClaySheet
    :model-value="modelValue"
    :title="habit ? 'Edit habit' : 'New habit'"
    subtitle="Tiny actions, repeated often, become who you are."
    @update:model-value="onVisible"
  >
    <form id="habit-editor-form" novalidate @submit.prevent="submit">
      <p v-if="error" class="form-error" role="alert">
        <CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" />
        <span>{{ error }}</span>
      </p>

      <label class="field">
        <span class="field-label">Habit name</span>
        <input
          v-model.trim="form.name"
          class="field-input"
          type="text"
          maxlength="100"
          placeholder="e.g. Drink 8 glasses of water"
          autocomplete="off"
        />
      </label>

      <label class="field">
        <span class="field-label">Why this habit? (optional)</span>
        <textarea
          v-model.trim="form.description"
          class="field-textarea"
          style="min-height: 66px"
          maxlength="400"
          placeholder="A short reminder of why it matters"
        ></textarea>
      </label>

      <div class="field-row">
        <label class="field">
          <span class="field-label">Category</span>
          <select v-model="form.category" class="field-select" @change="onCategoryChange">
            <option v-for="item in categoryOptions" :key="item.id || item.name" :value="item.name">{{ item.name }}</option>
          </select>
        </label>
        <label class="field">
          <span class="field-label">Reminder time</span>
          <div class="row">
            <input v-model="form.reminder_time" class="field-input grow" type="time" />
            <button
              v-if="form.reminder_time"
              type="button"
              class="icon-btn icon-btn--sm"
              aria-label="Clear habit reminder"
              @click="form.reminder_time = ''"
            >
              <X :size="15" />
            </button>
          </div>
        </label>
      </div>

      <div class="field">
        <span class="field-label">Frequency</span>
        <SegmentedControl v-model="form.frequency_type" :options="frequencyOptions" aria-label="Habit frequency" />
      </div>

      <div v-if="form.frequency_type === 'weekly'" class="field">
        <span class="field-label">Weekly target</span>
        <div class="frequency-row">
          <button type="button" class="icon-btn" aria-label="Decrease weekly target" :disabled="form.target_frequency <= 1" @click="form.target_frequency = Math.max(1, form.target_frequency - 1)">
            <Minus :size="18" />
          </button>
          <div class="frequency-value">
            <strong>{{ form.target_frequency }}</strong>
            <span>{{ form.target_frequency === 1 ? 'time' : 'times' }} each week</span>
          </div>
          <button type="button" class="icon-btn" aria-label="Increase weekly target" :disabled="form.target_frequency >= 7" @click="form.target_frequency = Math.min(7, form.target_frequency + 1)">
            <Plus :size="18" />
          </button>
        </div>
        <span class="field-hint">You can complete it on any day. A streak counts each week you reach this target.</span>
      </div>

      <div v-else class="field">
        <span class="field-label">{{ form.frequency_type === 'custom' ? 'Choose days' : 'Repeat on' }}</span>
        <div class="day-picker">
          <button
            v-for="day in weekdayButtons"
            :key="day.value"
            type="button"
            class="day-pill"
            :class="{ active: form.schedule_days.includes(day.value) }"
            :aria-pressed="form.schedule_days.includes(day.value)"
            :aria-label="day.long"
            @click="toggleDay(day.value)"
          >
            {{ day.short }}
          </button>
        </div>
        <span class="field-hint">Tap a day to turn it on or off.</span>
      </div>

      <div class="field">
        <span class="field-label">Habit icon</span>
        <div class="icon-picker hide-scrollbar">
          <button
            v-for="icon in HABIT_ICONS"
            :key="icon"
            type="button"
            class="icon-choice"
            :class="{ active: form.icon === icon }"
            :aria-label="`Use icon ${icon}`"
            :aria-pressed="form.icon === icon"
            @click="form.icon = icon"
          >
            <AppIcon :name="icon" :size="20" />
          </button>
        </div>
      </div>

      <div class="field">
        <span class="field-label">Habit color</span>
        <div class="swatch-row">
          <button
            v-for="color in CLAY_COLORS"
            :key="color"
            type="button"
            class="swatch"
            :class="{ active: form.color === color }"
            :style="{ background: color }"
            :aria-label="`Use color ${color}`"
            :aria-pressed="form.color === color"
            @click="form.color = color"
          ></button>
        </div>
      </div>

      <label class="field">
        <span class="field-label">Link to a goal (optional)</span>
        <select v-model="form.goal_id" class="field-select">
          <option value="">No linked goal</option>
          <option v-for="goal in goalOptions" :key="goal.id" :value="String(goal.id)">{{ goal.title }}</option>
        </select>
        <span class="field-hint">Dawn AI can show how this habit contributes to the goal.</span>
      </label>

      <label class="field" style="margin-bottom: 0">
        <span class="field-label">Start date</span>
        <input v-model="form.start_date" class="field-input" type="date" :disabled="Boolean(habit)" />
        <span v-if="habit" class="field-hint">Your past completions stay safe when you edit a habit.</span>
      </label>
    </form>

    <template #footer>
      <button type="button" class="btn btn-ghost" @click="close">Cancel</button>
      <button type="submit" form="habit-editor-form" class="btn btn-primary" :disabled="saving">
        <LoaderCircle v-if="saving" :size="17" class="spin" />
        {{ saving ? 'Saving…' : habit ? 'Save changes' : 'Create habit' }}
      </button>
    </template>
  </ClaySheet>
</template>

<script setup>
import { ref, reactive, watch } from 'vue'
import { CircleAlert, X, Plus, Minus, LoaderCircle } from 'lucide-vue-next'
import ClaySheet from 'src/components/ClaySheet.vue'
import SegmentedControl from 'src/components/SegmentedControl.vue'
import AppIcon from 'src/components/AppIcon.vue'
import { CLAY_COLORS, HABIT_ICONS, WEEKDAYS_LONG, WEEKDAYS_SHORT } from 'src/utils/constants'
import { ALL_DAYS, parseScheduleDays } from 'src/utils/habitStats'
import { todayISO } from 'src/utils/dates'
import { listCategories } from 'src/database/repositories/categoryRepository'
import { saveHabit } from 'src/services/HabitService'
import { getGoalsWithMilestones } from 'src/services/GoalService'

const frequencyOptions = [
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly target' },
  { value: 'custom', label: 'Custom days' }
]

const weekdayButtons = WEEKDAYS_SHORT.map((short, value) => ({ value, short, long: WEEKDAYS_LONG[value] }))

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  habit: { type: Object, default: null }
})
const emit = defineEmits(['update:modelValue', 'saved'])

const saving = ref(false)
const error = ref('')
const categoryOptions = ref([{ id: 'default', name: 'Health', color: '#C9EBD9' }])
const goalOptions = ref([])
const form = reactive(blankForm())

function blankForm() {
  return {
    name: '',
    description: '',
    category: 'Health',
    icon: 'sparkles',
    color: '#C9EBD9',
    frequency_type: 'daily',
    schedule_days: [...ALL_DAYS],
    target_frequency: 2,
    reminder_time: '',
    goal_id: '',
    start_date: todayISO()
  }
}

function fillForm() {
  const base = blankForm()
  const habit = props.habit
  if (habit) {
    Object.assign(base, {
      name: habit.name || '',
      description: habit.description || '',
      category: habit.category || 'Health',
      icon: habit.icon || 'sparkles',
      color: habit.color || '#C9EBD9',
      frequency_type: ['daily', 'weekly', 'custom'].includes(habit.frequency_type) ? habit.frequency_type : 'daily',
      schedule_days: parseScheduleDays(habit),
      target_frequency: Math.max(1, Math.min(7, Number(habit.target_frequency) || 1)),
      reminder_time: habit.reminder_time || '',
      goal_id: habit.goal_id ? String(habit.goal_id) : '',
      start_date: habit.start_date || todayISO()
    })
  }
  Object.assign(form, base)
}

function toggleDay(value) {
  if (form.schedule_days.includes(value)) {
    form.schedule_days = form.schedule_days.filter(day => day !== value)
  } else {
    form.schedule_days = [...form.schedule_days, value].sort((a, b) => a - b)
  }
}

function onCategoryChange() {
  const match = categoryOptions.value.find(item => item.name === form.category)
  if (match?.color) form.color = match.color
}

function onVisible(value) {
  emit('update:modelValue', value)
}

function close() {
  emit('update:modelValue', false)
}

async function submit() {
  if (saving.value) return
  error.value = ''
  if (!form.name.trim()) {
    error.value = 'Please give your habit a name.'
    return
  }
  if (form.frequency_type !== 'weekly' && !form.schedule_days.length) {
    error.value = 'Choose at least one day for this habit.'
    return
  }
  saving.value = true
  try {
    const id = await saveHabit(form, { id: props.habit?.id ?? null })
    emit('saved', id)
    emit('update:modelValue', false)
  } catch (err) {
    error.value = err?.message || 'The habit could not be saved.'
  } finally {
    saving.value = false
  }
}

watch(
  () => props.modelValue,
  async open => {
    if (!open) return
    fillForm()
    error.value = ''
    saving.value = false
    try {
      const rows = await listCategories('habit')
      if (rows.length) categoryOptions.value = rows
    } catch {
      // Keep the default category option.
    }
    try {
      const goals = await getGoalsWithMilestones({ status: 'active' })
      goalOptions.value = goals || []
    } catch {
      goalOptions.value = []
    }
  }
)
</script>

<style scoped>
.frequency-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.frequency-value {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  background: var(--input-bg);
  border-radius: 16px;
  padding: 8px 10px;
  box-shadow: var(--clay-inset);
}

.frequency-value strong {
  font-size: 1.2rem;
  font-weight: 800;
  line-height: 1.1;
}

.frequency-value span {
  font-size: 0.72rem;
  font-weight: 700;
  color: var(--text-soft);
}

.day-picker {
  display: flex;
  gap: 6px;
  justify-content: space-between;
}

.day-pill {
  flex: 1;
  min-width: 0;
  height: 42px;
  border: 0;
  border-radius: 14px;
  background: var(--input-bg);
  color: var(--text-soft);
  font-weight: 800;
  font-size: 0.76rem;
  cursor: pointer;
  box-shadow: var(--clay-inset);
  transition: transform 0.12s ease, background 0.2s ease, color 0.2s ease;
}

.day-pill:active {
  transform: scale(0.93);
}

.day-pill.active {
  background: var(--lavender);
  color: var(--tone-ink);
  box-shadow: 2px 3px 7px rgba(169, 120, 98, 0.16);
}

.icon-picker {
  display: grid;
  grid-template-columns: repeat(6, 1fr);
  gap: 7px;
  max-height: 190px;
  overflow-y: auto;
  padding: 4px 2px;
}

.icon-choice {
  aspect-ratio: 1;
  border: 0;
  border-radius: 15px;
  background: var(--input-bg);
  color: var(--text-soft);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  box-shadow: var(--clay-inset);
  transition: transform 0.12s ease, background 0.2s ease, color 0.2s ease;
}

.icon-choice:active {
  transform: scale(0.92);
}

.icon-choice.active {
  background: var(--lavender);
  color: var(--tone-ink);
  box-shadow: 0 0 0 2px var(--clay), 3px 4px 8px rgba(169, 120, 98, 0.18);
}

.spin {
  animation: spin 0.8s linear infinite;
}
</style>
