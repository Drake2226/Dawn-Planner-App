<template>
  <ClayCard padding="sm" class="ai-action-card" :class="`ai-action-card--${status}`">
    <div class="ai-action-head">
      <span class="icon-bubble icon-bubble--sm" :style="iconStyle">
        <component :is="icon" :size="17" />
      </span>
      <div class="grow">
        <p class="eyebrow">Proposed change · needs confirmation</p>
        <p class="ai-action-title">{{ action.label || 'Proposed change' }}</p>
      </div>
      <AiSourceBadge :source="status === 'executed' ? 'record' : 'ai'" :label="statusLabel" />
    </div>

    <div v-if="lines.length" class="ai-action-lines">
      <div v-for="line in lines" :key="line" class="ai-action-line">
        <span class="ai-action-dot" aria-hidden="true"></span>
        <span>{{ line }}</span>
      </div>
    </div>

    <p v-if="status === 'pending_confirmation'" class="ai-action-warning">
      <ShieldAlert :size="15" /> Nothing is saved yet. Review the details and confirm only if they are correct.
    </p>
    <p v-else-if="status === 'executed'" class="ai-action-success" role="status">
      <CheckCircle2 :size="16" /> {{ resultSummary || 'Done. The change was saved in its module.' }}
    </p>
    <p v-else-if="status === 'failed'" class="form-error" role="alert">
      <CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" />
      <span>{{ error || action.error || 'This change could not be completed.' }}</span>
    </p>
    <p v-else-if="status === 'cancelled'" class="tiny" style="margin-top: 8px">Cancelled. No changes were made.</p>
    <p v-else-if="status === 'confirmed'" class="tiny" style="margin-top: 8px">Processing…</p>

    <div v-if="status === 'pending_confirmation'" class="ai-action-buttons">
      <button type="button" class="btn btn-ghost btn-sm" :disabled="busy" @click="$emit('cancel', action)">Cancel</button>
      <button type="button" class="btn btn-primary btn-sm" :disabled="busy" @click="$emit('confirm', action)">
        <LoaderCircle v-if="busy" :size="15" class="spin" />
        <Check v-else :size="15" />
        {{ busy ? 'Saving…' : 'Confirm & save' }}
      </button>
    </div>
  </ClayCard>
</template>

<script setup>
import { computed } from 'vue'
import { Check, CheckCircle2, CircleAlert, LoaderCircle, ListTodo, CalendarDays, Flame, NotebookPen, Receipt, Repeat, ShieldAlert, Sparkles } from 'lucide-vue-next'
import ClayCard from 'src/components/ClayCard.vue'
import AiSourceBadge from './AiSourceBadge.vue'

const props = defineProps({
  action: { type: Object, required: true },
  busy: { type: Boolean, default: false },
  error: { type: String, default: '' },
  resultSummary: { type: String, default: '' }
})
defineEmits(['confirm', 'cancel'])

const status = computed(() => String(props.action?.status || 'pending_confirmation'))
const statusLabel = computed(() => ({
  pending_confirmation: 'Not saved yet',
  confirmed: 'Saving',
  executed: 'Saved',
  failed: 'Failed',
  cancelled: 'Cancelled'
}[status.value] || status.value))

const lines = computed(() => {
  const preview = String(props.action?.preview || '')
  return preview
    .split('\n')
    .map(line => line.trim())
    .filter(line => line && !line.startsWith('This will change') && !line.startsWith('Nothing is saved'))
})

const icon = computed(() => {
  const map = { create_task: ListTodo, create_event: CalendarDays, create_habit: Flame, log_habit: Flame, update_habit_plan: Repeat, create_journal_entry: NotebookPen, add_transaction: Receipt }
  return map[props.action?.action_type] || Sparkles
})

const iconStyle = computed(() => {
  const map = { create_task: 'var(--sky)', create_event: 'var(--lavender)', create_habit: 'var(--mint)', log_habit: 'var(--mint)', update_habit_plan: 'var(--butter)', create_journal_entry: 'var(--rose)', add_transaction: 'var(--butter)' }
  return { background: map[props.action?.action_type] || 'var(--surface-muted)', color: 'var(--tone-ink)' }
})
</script>

<style scoped>
.ai-action-card {
  border-radius: 20px;
}
.ai-action-card--pending_confirmation {
  box-shadow: var(--clay-shadow-sm), 0 0 0 2px var(--lavender);
}
.ai-action-head {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}
.ai-action-title {
  font-size: 0.9rem;
  font-weight: 800;
  line-height: 1.3;
  margin-top: 1px;
}
.ai-action-lines {
  margin-top: 10px;
  display: grid;
  gap: 5px;
}
.ai-action-line {
  display: flex;
  gap: 7px;
  font-size: 0.78rem;
  line-height: 1.45;
  color: var(--text);
  overflow-wrap: anywhere;
}
.ai-action-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--clay);
  flex-shrink: 0;
  margin-top: 6px;
}
.ai-action-warning {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin-top: 10px;
  font-size: 0.72rem;
  font-weight: 700;
  line-height: 1.45;
  color: var(--text-soft);
  background: var(--surface-muted);
  padding: 8px 10px;
  border-radius: 12px;
}
.ai-action-success {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin-top: 10px;
  font-size: 0.78rem;
  font-weight: 700;
  line-height: 1.45;
  color: var(--mint-strong);
  background: var(--mint);
  padding: 8px 10px;
  border-radius: 12px;
}
.ai-action-buttons {
  display: flex;
  gap: 8px;
  justify-content: flex-end;
  flex-wrap: wrap;
  margin-top: 12px;
}
</style>
