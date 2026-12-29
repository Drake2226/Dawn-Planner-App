<template>
  <div class="cycle-calendar-wrap">
    <div class="calendar-nav">
      <button type="button" class="icon-btn icon-btn--sm" aria-label="Previous month" @click="shiftMonthValue(-1)">
        <ChevronLeft :size="18" />
      </button>
      <strong class="calendar-month">{{ monthLabel }}</strong>
      <button type="button" class="icon-btn icon-btn--sm" aria-label="Next month" @click="shiftMonthValue(1)">
        <ChevronRight :size="18" />
      </button>
    </div>

    <div class="cycle-calendar" role="grid" :aria-label="`Cycle calendar for ${monthLabel}`">
      <span v-for="label in weekdayLabels" :key="label" class="cal-weekday">{{ label.slice(0, 1) }}</span>
      <button
        v-for="cell in cells"
        :key="cell.iso"
        type="button"
        class="cycle-cal-day"
        :class="{
          'is-outside': !cell.inMonth,
          'is-today': cell.isToday,
          'is-selected': cell.iso === selectedDate,
          'is-flow': Boolean(flowByDate.get(cell.iso)),
          'is-predicted': isPredicted(cell.iso),
          [`flow-${flowByDate.get(cell.iso)}`]: Boolean(flowByDate.get(cell.iso))
        }"
        :aria-label="cellLabel(cell)"
        :aria-pressed="cell.iso === selectedDate"
        aria-haspopup="dialog"
        @click="selectDay(cell)"
      >
        <span>{{ cell.day }}</span>
        <span class="cal-dots" aria-hidden="true">
          <i v-if="flowByDate.get(cell.iso)" class="cal-dot flow-dot"></i>
          <i v-if="hasSymptoms(cell.iso)" class="cal-dot symptom-dot"></i>
          <i v-if="isNoFlowLogged(cell.iso)" class="cal-dot noflow-dot"></i>
        </span>
      </button>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { ChevronLeft, ChevronRight } from 'lucide-vue-next'
import { useSettingsStore } from 'src/stores/settings'
import { WEEKDAYS_SHORT } from 'src/utils/constants'
import { buildMonthGrid, formatLongDate, monthKey, shiftMonth } from 'src/utils/dates'

const props = defineProps({
  selectedDate: { type: String, default: '' },
  modelMonth: { type: String, default: '' },
  logsByDate: { type: Map, default: () => new Map() },
  predictions: { type: Array, default: () => [] }
})

const emit = defineEmits(['select', 'update:modelMonth'])

const settings = useSettingsStore()
const month = ref(props.modelMonth || monthKey(props.selectedDate || new Date().toISOString().slice(0, 10)))

watch(() => props.modelMonth, value => {
  if (value && value !== month.value) month.value = value
})

const weekdayLabels = computed(() =>
  Array.from({ length: 7 }, (_, index) => WEEKDAYS_SHORT[(Number(settings.weekStart) + index) % 7])
)

const monthLabel = computed(() => {
  const d = new Date(`${month.value}-01T12:00:00`)
  return Number.isNaN(d.getTime()) ? month.value : d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
})

const cells = computed(() => {
  const [year, monthIndex] = String(month.value || '').split('-').map(Number)
  if (!year || !monthIndex) return []
  return buildMonthGrid(year, monthIndex - 1, Number(settings.weekStart) || 0)
})

const flowByDate = computed(() => {
  const map = new Map()
  if (!(props.logsByDate instanceof Map)) return map
  for (const [iso, log] of props.logsByDate.entries()) {
    if (log && log.flow && log.flow !== 'none') map.set(iso, log.flow)
  }
  return map
})

function hasSymptoms(iso) {
  const log = props.logsByDate instanceof Map ? props.logsByDate.get(iso) : null
  return Boolean(log && Array.isArray(log.symptoms) && log.symptoms.length)
}

function isNoFlowLogged(iso) {
  const log = props.logsByDate instanceof Map ? props.logsByDate.get(iso) : null
  return Boolean(log && log.flow === 'none')
}

function isPredicted(iso) {
  return props.predictions.some(item => iso >= item.start && iso <= item.end)
}

function cellLabel(cell) {
  const parts = [formatLongDate(cell.iso, false)]
  const flow = flowByDate.value.get(cell.iso)
  if (flow) parts.push(`${flow} flow`)
  if (hasSymptoms(cell.iso)) parts.push('symptoms logged')
  if (isNoFlowLogged(cell.iso)) parts.push('no flow logged')
  if (isPredicted(cell.iso)) parts.push('predicted period')
  return parts.join(', ')
}

function selectDay(cell) {
  emit('select', cell.iso)
  if (monthKey(cell.iso) !== month.value) {
    month.value = monthKey(cell.iso)
    emit('update:modelMonth', month.value)
  }
}

function shiftMonthValue(amount) {
  month.value = shiftMonth(month.value, amount)
  emit('update:modelMonth', month.value)
}

function goTo(iso) {
  if (!iso) return
  const target = monthKey(iso)
  if (target !== month.value) {
    month.value = target
    emit('update:modelMonth', target)
  }
}

defineExpose({ goTo })
</script>

<style scoped>
.calendar-nav {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: 6px 0 10px;
}

.calendar-month {
  font-size: 0.92rem;
  font-weight: 800;
}

.cycle-calendar {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 4px;
}

.cal-weekday {
  text-align: center;
  font-size: 0.64rem;
  font-weight: 800;
  color: var(--text-faint);
  text-transform: uppercase;
  padding-bottom: 2px;
}

.cycle-cal-day {
  border: 0;
  border-radius: 12px;
  background: var(--surface-muted);
  box-shadow: var(--clay-inset);
  color: var(--text);
  font: inherit;
  font-size: 0.76rem;
  font-weight: 800;
  aspect-ratio: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  cursor: pointer;
  padding: 2px;
  transition: transform 0.12s ease, background 0.15s ease;
}

.cycle-cal-day:active {
  transform: scale(0.93);
}

.cycle-cal-day.is-outside {
  opacity: 0.42;
}

.cycle-cal-day.is-predicted:not(.is-flow) {
  box-shadow: var(--clay-inset), 0 0 0 2px var(--rose);
}

.cycle-cal-day.is-flow {
  color: var(--tone-ink);
}

.cycle-cal-day.flow-light {
  background: #fbe3ea;
}

.cycle-cal-day.flow-medium {
  background: #f3b3c7;
}

.cycle-cal-day.flow-heavy {
  background: #d9738f;
  color: #ffffff;
}

.cycle-cal-day.is-today {
  box-shadow: 0 0 0 2px var(--clay), var(--clay-inset);
}

.cycle-cal-day.is-selected {
  background: var(--lavender);
  color: var(--tone-ink);
  box-shadow: 0 0 0 2px var(--clay), 2px 3px 6px rgba(169, 120, 98, 0.18);
  opacity: 1;
}

.cycle-cal-day.is-selected.flow-heavy {
  background: #c96480;
  color: #ffffff;
}

.cycle-calendar-wrap .cal-dots {
  display: flex;
  align-items: center;
  gap: 2px;
  min-height: 5px;
}

.cal-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  display: inline-block;
}

.flow-dot {
  background: #b96a86;
}

.symptom-dot {
  background: #8a6fb8;
  box-shadow: 0 0 0 1px rgba(169, 120, 98, 0.25);
}

.noflow-dot {
  background: transparent;
  box-shadow: inset 0 0 0 1.5px rgba(169, 120, 98, 0.6);
}

body.body--dark .cycle-cal-day.flow-light {
  background: #4b3641;
}

body.body--dark .cycle-cal-day.flow-medium {
  background: #a85f79;
}

body.body--dark .cycle-cal-day.flow-heavy {
  background: #d9738f;
  color: #2b2328;
}

body.body--dark .cycle-cal-day.is-selected {
  background: var(--lavender);
  color: var(--tone-ink);
}

body.body--dark .cycle-cal-day.is-selected.flow-heavy {
  background: #c96480;
}

body.body--dark .symptom-dot {
  background: #c4b0ea;
}

body.body--dark .flow-dot {
  background: #f0a7bc;
}

body.body--dark .noflow-dot {
  box-shadow: inset 0 0 0 1.5px rgba(225, 195, 175, 0.75);
}
</style>