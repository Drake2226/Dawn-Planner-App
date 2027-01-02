<template>
  <span class="ai-source-badge" :class="`ai-source-badge--${kind}`">
    <component :is="icon" :size="12" />
    <span>{{ text }}</span>
  </span>
</template>

<script setup>
import { computed } from 'vue'
import { Sparkles, Cpu, Database, CheckCircle2, Clock3 } from 'lucide-vue-next'

const props = defineProps({
  source: { type: String, default: 'local' },
  label: { type: String, default: '' }
})

const kind = computed(() => {
  const value = String(props.source || '').toLowerCase()
  if (value === 'ai') return 'ai'
  if (value === 'record' || value === 'saved' || value === 'executed') return 'record'
  if (value === 'cache' || value === 'cached') return 'cache'
  return 'local'
})

const icon = computed(() => {
  if (kind.value === 'ai') return Sparkles
  if (kind.value === 'record') return CheckCircle2
  if (kind.value === 'cache') return Clock3
  if (String(props.source).toLowerCase() === 'forecast') return Database
  return Cpu
})

const text = computed(() => {
  if (props.label) return props.label
  if (kind.value === 'ai') return 'AI suggestion'
  if (kind.value === 'record') return 'Actual record'
  if (kind.value === 'cache') return 'Cached analysis'
  if (String(props.source).toLowerCase() === 'forecast') return 'Forecast · estimate'
  return 'Local analysis'
})
</script>

<style scoped>
.ai-source-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 8px;
  border-radius: 999px;
  font-size: 0.65rem;
  font-weight: 800;
  letter-spacing: 0.02em;
  white-space: nowrap;
  line-height: 1.2;
  background: var(--surface-muted);
  color: var(--text-soft);
}
.ai-source-badge--ai {
  background: var(--lavender);
  color: var(--tone-ink);
}
.ai-source-badge--local {
  background: var(--sky);
  color: var(--tone-ink);
}
.ai-source-badge--record {
  background: var(--mint);
  color: var(--tone-ink);
}
.ai-source-badge--cache {
  background: var(--butter);
  color: var(--tone-ink);
}
</style>
