<template>
  <div class="price-chart">
    <div v-if="!points.length" class="tiny price-chart__empty">No historical price observations yet.</div>
    <template v-else>
      <div class="price-chart__meta">
        <span class="tiny">Lowest {{ summary.lowest === null ? '—' : money(summary.lowest) }}</span>
        <span class="tiny">Highest {{ summary.highest === null ? '—' : money(summary.highest) }}</span>
        <span class="tiny">{{ points.length }} observation{{ points.length === 1 ? '' : 's' }}</span>
      </div>
      <svg class="price-chart__svg" viewBox="0 0 320 130" role="img" aria-label="Price history chart">
        <line x1="34" y1="12" x2="34" y2="104" class="price-chart__axis" />
        <line x1="34" y1="104" x2="312" y2="104" class="price-chart__axis" />
        <text x="2" y="16" class="price-chart__label">{{ moneyScale(max) }}</text>
        <text x="2" y="104" class="price-chart__label">{{ moneyScale(min) }}</text>
        <g v-for="(point, index) in points" :key="point.id">
          <rect
            :x="barX(index)"
            :y="barY(point.price_minor)"
            :width="barWidth"
            :height="barHeight(point.price_minor)"
            rx="4"
            :class="['price-chart__bar', `price-chart__bar--${point.is_selectable ? 'valid' : 'expired'}`]"
          >
            <title>{{ point.observation_timestamp?.slice(0, 10) }} · {{ money(point.price_minor) }} · {{ point.source_label || point.source_key }} · {{ point.effective_status_label }}</title>
          </rect>
          <text
            v-if="points.length <= 8 || index % step === 0 || index === points.length - 1"
            :x="barX(index) + barWidth / 2"
            y="119"
            text-anchor="middle"
            class="price-chart__label"
          >{{ shortDate(point.observation_timestamp) }}</text>
        </g>
      </svg>
    </template>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { formatMoney } from 'src/utils/money'

const props = defineProps({
  history: { type: Array, default: () => [] },
  currency: { type: String, default: 'PHP' }
})

const points = computed(() => (props.history || []).filter(item => Number.isFinite(Number(item.price_minor))))
const prices = computed(() => points.value.map(item => Number(item.price_minor)))
const min = computed(() => prices.value.length ? Math.min(...prices.value) : 0)
const max = computed(() => prices.value.length ? Math.max(...prices.value) : 0)
const summary = computed(() => ({
  lowest: prices.value.length ? Math.min(...prices.value) : null,
  highest: prices.value.length ? Math.max(...prices.value) : null
}))
const step = computed(() => Math.max(1, Math.ceil(points.value.length / 6)))
const baseline = computed(() => Math.max(1, max.value * 1.1))
const barWidth = computed(() => Math.max(8, Math.min(28, 260 / Math.max(1, points.value.length) - 4)))

function money(value) {
  return formatMoney(Number(value) || 0, props.currency || 'PHP')
}
function moneyScale(value) {
  return formatMoney(Number(value) || 0, props.currency || 'PHP', 'en-PH', { maximumFractionDigits: 0 })
}
function barX(index) {
  const available = 270
  const gap = points.value.length > 1 ? available / points.value.length : 40
  return 38 + index * gap
}
function barHeight(price) {
  const scale = 88 / baseline.value
  return Math.max(3, price * scale)
}
function barY(price) {
  return 104 - barHeight(price)
}
function shortDate(timestamp) {
  const text = String(timestamp || '').slice(0, 10)
  return text ? text.slice(5) : ''
}
</script>

<style scoped>
.price-chart {
  width: 100%;
}
.price-chart__meta {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
  margin-bottom: 4px;
}
.price-chart__svg {
  width: 100%;
  height: auto;
  display: block;
}
.price-chart__axis {
  stroke: var(--surface-muted);
  stroke-width: 1.5;
}
.price-chart__label {
  font-size: 8px;
  font-weight: 700;
  fill: var(--text-soft);
  font-family: inherit;
}
.price-chart__bar--valid {
  fill: var(--mint-strong, #2f7a59);
}
.price-chart__bar--expired {
  fill: var(--text-faint, #b3a9ad);
}
.price-chart__empty {
  padding: 14px 4px;
  text-align: center;
}
</style>
