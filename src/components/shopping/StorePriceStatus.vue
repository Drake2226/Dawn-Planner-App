<template>
  <span class="price-status" :class="`price-status--${meta.tone}`">{{ meta.label }}</span>
</template>

<script setup>
import { computed } from 'vue'
import { priceStatusMeta } from 'src/utils/shopping/priceFreshness'

const props = defineProps({
  status: { type: String, default: 'unavailable' }
})
const meta = computed(() => priceStatusMeta(props.status))
</script>

<style scoped>
.price-status {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 0.62rem;
  font-weight: 800;
  line-height: 1.3;
  white-space: nowrap;
  background: var(--surface-muted);
  color: var(--text-soft);
}
.price-status--mint { background: var(--mint); color: var(--tone-ink, #45434a); }
.price-status--sky { background: var(--sky); color: var(--tone-ink, #45434a); }
.price-status--butter { background: var(--butter); color: var(--tone-ink, #45434a); }
.price-status--lavender { background: var(--lavender); color: var(--tone-ink, #45434a); }
.price-status--peach { background: var(--peach); color: var(--tone-ink, #45434a); }
.price-status--muted { background: var(--surface-muted); color: var(--text-soft); }
</style>
