<template>
  <ClayCard padding="sm" class="ai-period">
    <div class="ai-period__head">
      <p class="eyebrow ai-period__status">{{ statusLabel }}</p>
      <button
        v-if="!isCurrent"
        type="button"
        class="ai-period__reset"
        :aria-label="resetAriaLabel"
        @click="reset"
      >
        <RotateCcw :size="12" aria-hidden="true" />
        {{ currentLabel }}
      </button>
    </div>

    <div class="ai-period__main">
      <button
        type="button"
        class="icon-btn ai-period__arrow"
        :aria-label="previousLabel"
        @click="shift(-1)"
      >
        <ChevronLeft :size="18" aria-hidden="true" />
      </button>

      <button
        type="button"
        class="ai-period__value"
        :aria-label="`${pickerLabel}: ${valueLabel}`"
        aria-haspopup="dialog"
        @click="openPicker"
      >
        <span class="ai-period__value-text">{{ valueLabel }}</span>
        <CalendarDays :size="16" class="ai-period__icon" aria-hidden="true" />
      </button>

      <button
        type="button"
        class="icon-btn ai-period__arrow"
        :aria-label="nextLabel"
        @click="shift(1)"
      >
        <ChevronRight :size="18" aria-hidden="true" />
      </button>

      <input
        ref="pickerEl"
        class="ai-period__native"
        :type="pickerType"
        :value="modelValue"
        tabindex="-1"
        aria-hidden="true"
        @change="onPick"
      />
    </div>
  </ClayCard>
</template>

<script setup>
import { computed, ref } from 'vue'
import { CalendarDays, ChevronLeft, ChevronRight, RotateCcw } from 'lucide-vue-next'
import ClayCard from 'src/components/ClayCard.vue'
import { useFormat } from 'src/composables/useFormat'
import {
  addDays, formatDateRange, formatMonthLabel, isValidISO, shiftMonth, startOfWeek
} from 'src/utils/dates'

const props = defineProps({
  modelValue: { type: String, required: true },
  currentValue: { type: String, required: true },
  kind: {
    type: String,
    default: 'day',
    validator: value => ['day', 'month', 'week'].includes(value)
  },
  weekStart: { type: [Number, String], default: 1 }
})
const emit = defineEmits(['update:modelValue'])

const { date: formatDate, settings } = useFormat()
const pickerEl = ref(null)

const isCurrent = computed(() => props.modelValue === props.currentValue)
const unitLabel = computed(() => ({ day: 'day', month: 'month', week: 'week' }[props.kind] || 'day'))
const currentLabel = computed(() => {
  if (props.kind === 'month') return 'This month'
  if (props.kind === 'week') return 'This week'
  return 'Today'
})
const statusLabel = computed(() => (isCurrent.value ? currentLabel.value : `Selected ${unitLabel.value}`))
const previousLabel = computed(() => `Previous ${unitLabel.value}`)
const nextLabel = computed(() => `Next ${unitLabel.value}`)
const resetAriaLabel = computed(() => {
  if (props.kind === 'month') return 'Jump to the current month'
  if (props.kind === 'week') return 'Jump to the current week'
  return 'Jump to today'
})
const pickerType = computed(() => (props.kind === 'month' ? 'month' : 'date'))
const pickerLabel = computed(() => {
  if (props.kind === 'month') return 'Choose a month'
  if (props.kind === 'week') return 'Choose a date in the week'
  return 'Choose a date'
})
const valueLabel = computed(() => {
  try {
    if (props.kind === 'month') return formatMonthLabel(props.modelValue)
    if (props.kind === 'week') return formatDateRange(props.modelValue, addDays(props.modelValue, 6), settings.dateFormat)
    return formatDate(props.modelValue) || props.modelValue
  } catch {
    return props.modelValue
  }
})

function shift(direction) {
  let next = props.modelValue
  if (props.kind === 'month') next = shiftMonth(props.modelValue, direction)
  else if (props.kind === 'week') next = addDays(props.modelValue, direction * 7)
  else next = addDays(props.modelValue, direction)
  if (next && next !== props.modelValue) emit('update:modelValue', next)
}

function reset() {
  if (!isCurrent.value) emit('update:modelValue', props.currentValue)
}

function openPicker() {
  const picker = pickerEl.value
  if (!picker) return
  if (typeof picker.showPicker === 'function') {
    try {
      picker.showPicker()
      return
    } catch {
      // Fall back to focusing the native input below.
    }
  }
  picker.focus()
  picker.click()
}

function onPick(event) {
  const value = String(event?.target?.value || '')
  if (!value) return
  if (props.kind === 'month') {
    const month = value.slice(0, 7)
    if (/^\d{4}-\d{2}$/.test(month)) emit('update:modelValue', month)
    return
  }
  if (!isValidISO(value)) return
  if (props.kind === 'week') {
    emit('update:modelValue', startOfWeek(value, Number(props.weekStart ?? 1)))
    return
  }
  emit('update:modelValue', value)
}
</script>

<style scoped>
.ai-period__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 28px;
  margin: 0 4px 6px;
}
.ai-period__status {
  line-height: 1.2;
}
.ai-period__reset {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 28px;
  padding: 0 9px;
  border: 0;
  border-radius: 999px;
  background: var(--surface-muted);
  color: var(--clay-strong);
  box-shadow: var(--clay-inset);
  font: inherit;
  font-size: 0.7rem;
  font-weight: 800;
  line-height: 1;
  cursor: pointer;
  transition: transform 0.12s ease, box-shadow 0.12s ease;
}
.ai-period__reset:active {
  transform: translateY(1px);
  box-shadow: var(--clay-pressed);
}
.ai-period__main {
  position: relative;
  display: grid;
  grid-template-columns: 42px minmax(0, 1fr) 42px;
  align-items: center;
  gap: 8px;
}
.ai-period__arrow {
  width: 42px;
  height: 42px;
}
.ai-period__value {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  min-width: 0;
  min-height: 48px;
  padding: 4px 34px;
  border: 0;
  border-radius: 16px;
  background: var(--input-bg);
  color: var(--text);
  box-shadow: var(--clay-inset);
  font: inherit;
  font-size: 0.9rem;
  font-weight: 800;
  line-height: 1.25;
  text-align: center;
  cursor: pointer;
  transition: transform 0.12s ease, box-shadow 0.12s ease, background 0.2s ease;
}
.ai-period__value:active {
  transform: translateY(1px);
  box-shadow: var(--clay-pressed);
}
.ai-period__value-text {
  overflow-wrap: anywhere;
}
.ai-period__icon {
  position: absolute;
  right: 12px;
  top: 50%;
  transform: translateY(-50%);
  color: var(--text-soft);
  pointer-events: none;
}
.ai-period__native {
  position: absolute;
  left: 0;
  bottom: 0;
  width: 1px;
  height: 1px;
  padding: 0;
  border: 0;
  opacity: 0;
  pointer-events: none;
}
</style>
