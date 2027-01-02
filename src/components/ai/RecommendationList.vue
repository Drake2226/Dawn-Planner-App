<template>
  <div v-if="recommendations.length" class="stack-sm">
    <ClayCard v-for="item in recommendations" :key="item.id" padding="sm" class="ai-rec-card">
      <div class="ai-rec-head">
        <div class="grow">
          <div class="row-center ai-rec-title-row">
            <span class="badge" :class="`badge--${priorityClass(item.priority)}`">{{ priorityLabel(item.priority) }}</span>
            <AiSourceBadge :source="item.evidence?.source === 'ai' ? 'ai' : 'local'" :label="item.evidence?.source === 'ai' ? 'AI suggestion' : 'Local suggestion'" />
          </div>
          <p class="ai-rec-title">{{ item.title }}</p>
        </div>
      </div>
      <p v-if="item.explanation" class="ai-rec-text">{{ item.explanation }}</p>
      <div class="ai-rec-actions">
        <button type="button" class="btn btn-soft btn-sm" :disabled="busyId === item.id" @click="$emit('accept', item)">{{ acceptedLabel }}</button>
        <button type="button" class="btn btn-ghost btn-sm" :disabled="busyId === item.id" @click="$emit('dismiss', item)">Dismiss</button>
      </div>
      <p v-if="item.status && item.status !== 'active'" class="tiny" style="margin-top: 6px">Status: {{ item.status }}</p>
    </ClayCard>
  </div>
  <p v-else class="tiny ai-empty-note">No suggestions right now. Suggestions are only created from recorded data and are never applied automatically.</p>
</template>

<script setup>
import ClayCard from 'src/components/ClayCard.vue'
import AiSourceBadge from './AiSourceBadge.vue'

defineProps({
  recommendations: { type: Array, default: () => [] },
  busyId: { type: [Number, String], default: null },
  acceptedLabel: { type: String, default: 'Acknowledge' }
})
defineEmits(['accept', 'dismiss'])

function priorityClass(priority) {
  if (priority === 'critical' || priority === 'high') return 'peach'
  if (priority === 'low') return 'sky'
  return 'butter'
}
function priorityLabel(priority) {
  if (priority === 'critical') return 'Critical'
  if (priority === 'high') return 'High'
  if (priority === 'low') return 'Low'
  return 'Medium'
}
</script>

<style scoped>
.ai-rec-card {
  border-radius: 20px;
}
.ai-rec-head {
  display: flex;
  gap: 8px;
}
.ai-rec-title-row {
  gap: 6px;
  flex-wrap: wrap;
  margin-bottom: 4px;
}
.ai-rec-title {
  font-size: 0.88rem;
  font-weight: 800;
  line-height: 1.3;
}
.ai-rec-text {
  font-size: 0.78rem;
  line-height: 1.5;
  color: var(--text-soft);
  margin-top: 6px;
  overflow-wrap: anywhere;
}
.ai-rec-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 10px;
}
.ai-empty-note {
  line-height: 1.5;
  padding: 2px;
}
</style>
