<template>
  <div
    class="clay-card stat-tile"
    :class="[tone ? `tone-${tone}` : '', clickable ? 'clay-card--tap' : '']"
    :role="clickable ? 'button' : undefined"
    :tabindex="clickable ? 0 : undefined"
    @click="clickable ? $emit('click') : null"
    @keydown.enter="clickable ? $emit('click') : null"
  >
    <div class="stat-tile__top">
      <span class="icon-bubble icon-bubble--sm" :style="tone ? '' : { background: iconBg, color: 'var(--tone-ink)' }">
        <component :is="icon" :size="18" />
      </span>
      <span v-if="badge" class="badge">{{ badge }}</span>
    </div>
    <p class="stat-tile__value">{{ value }}</p>
    <p class="stat-tile__label">{{ label }}</p>
    <p v-if="hint" class="stat-tile__hint">{{ hint }}</p>
  </div>
</template>

<script setup>
defineProps({
  label: { type: String, required: true },
  value: { type: [String, Number], required: true },
  icon: { type: [Object, Function], default: null },
  tone: { type: String, default: '' },
  iconBg: { type: String, default: 'var(--lavender)' },
  hint: { type: String, default: '' },
  badge: { type: String, default: '' },
  clickable: { type: Boolean, default: false }
})
defineEmits(['click'])
</script>

<style scoped>
.stat-tile {
  padding: 14px 15px;
  border-radius: 22px;
  min-height: 112px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}

.stat-tile__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 10px;
}

.stat-tile__value {
  font-size: 1.32rem;
  font-weight: 800;
  line-height: 1.15;
  letter-spacing: -0.02em;
  overflow-wrap: anywhere;
}

.stat-tile__label {
  font-size: 0.78rem;
  font-weight: 700;
  color: var(--text-soft);
  margin-top: 2px;
}

.stat-tile__hint {
  font-size: 0.72rem;
  font-weight: 700;
  color: var(--text-soft);
  margin-top: 4px;
}

.tone-peach .stat-tile__label,
.tone-lavender .stat-tile__label,
.tone-mint .stat-tile__label,
.tone-sky .stat-tile__label,
.tone-butter .stat-tile__label,
.tone-rose .stat-tile__label,
.tone-peach .stat-tile__hint,
.tone-lavender .stat-tile__hint,
.tone-mint .stat-tile__hint,
.tone-sky .stat-tile__hint,
.tone-butter .stat-tile__hint,
.tone-rose .stat-tile__hint {
  color: var(--tone-ink-soft);
}

.tone-peach .icon-bubble,
.tone-lavender .icon-bubble,
.tone-mint .icon-bubble,
.tone-sky .icon-bubble,
.tone-butter .icon-bubble,
.tone-rose .icon-bubble {
  background: var(--tone-chip-bg);
  color: var(--tone-ink);
  box-shadow: none;
}
</style>
