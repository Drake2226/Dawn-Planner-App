<template>
  <div class="list-item-card" :class="{ 'list-item-card--purchased': item.is_purchased }">
    <div class="list-item-card__main">
      <div class="grow" style="min-width: 0">
        <p class="list-item-card__name">{{ item.product_name }}</p>
        <p class="tiny">{{ [item.brand, item.group_label].filter(Boolean).join(' · ') }}</p>
        <div class="list-item-card__price-row">
          <template v-if="item.line_total_minor !== null && item.line_total_minor !== undefined">
            <span class="list-item-card__price">{{ money(item.line_total_minor) }}</span>
            <span v-if="item.package_price_minor !== null && item.package_price_minor !== undefined && item.packages" class="tiny">
              · {{ money(item.package_price_minor) }} × {{ item.packages }} package{{ item.packages === 1 ? '' : 's' }}
            </span>
            <span v-if="item.unit_price_minor !== null && item.unit_price_minor !== undefined" class="tiny">
              · {{ money(item.unit_price_minor) }}/{{ item.normalized_unit || 'unit' }}
            </span>
          </template>
          <span v-else class="list-item-card__missing">Price unavailable</span>
        </div>
        <p v-if="item.price_reason" class="tiny" style="margin-top: 3px; line-height: 1.4">{{ item.price_reason }}</p>
        <div class="list-item-card__badges">
          <StorePriceStatus v-if="item.price_status && item.price_status !== 'purchased'" :status="item.price_status" />
          <span v-else-if="item.price_status === 'purchased'" class="badge badge--mint">Actual purchase</span>
          <span v-if="item.source_key" class="tiny">{{ sourceLabel(item.source_key) }}</span>
          <span v-if="item.observation_timestamp" class="tiny">· observed {{ String(item.observation_timestamp).slice(0, 10) }}</span>
        </div>
      </div>
      <div class="list-item-card__qty">
        <label class="field" style="margin: 0">
          <span class="sr-only">Quantity for {{ item.product_name }}</span>
          <input
            v-model="quantityDraft"
            class="field-input list-item-card__qty-input"
            type="number"
            inputmode="decimal"
            min="0.01"
            step="any"
            :disabled="item.is_purchased"
            @change="commitQuantity"
          />
        </label>
        <span class="tiny">{{ item.unit }}</span>
      </div>
    </div>
    <div class="list-item-card__actions">
      <button type="button" class="btn btn-ghost btn-sm" :disabled="!item.variant_id" @click="$emit('history', item)">
        <History :size="13" /> History
      </button>
      <button type="button" class="btn btn-sm" :class="item.is_purchased ? 'btn-soft' : 'btn-ghost'" @click="$emit('toggle-purchased', item)">
        <component :is="item.is_purchased ? RotateCcw : Check" :size="13" />
        {{ item.is_purchased ? 'Mark not bought' : 'Mark bought' }}
      </button>
      <button type="button" class="icon-btn icon-btn--sm" :aria-label="`Remove ${item.product_name}`" @click="$emit('remove', item)">
        <Trash2 :size="15" />
      </button>
    </div>
  </div>
</template>

<script setup>
import { ref, watch } from 'vue'
import { History, Check, RotateCcw, Trash2 } from 'lucide-vue-next'
import StorePriceStatus from './StorePriceStatus.vue'
import { formatMoney } from 'src/utils/money'
import { PRICE_SOURCE_INFO } from 'src/utils/shopping/constants'

const props = defineProps({
  item: { type: Object, required: true },
  currency: { type: String, default: 'PHP' }
})
const emit = defineEmits(['update-quantity', 'toggle-purchased', 'remove', 'history'])

const quantityDraft = ref(props.item.quantity)
watch(() => props.item.quantity, value => { quantityDraft.value = value })

function money(value) {
  return formatMoney(Number(value) || 0, props.currency || 'PHP')
}
function sourceLabel(key) {
  return PRICE_SOURCE_INFO[key]?.label || key
}
function commitQuantity() {
  const value = Number(quantityDraft.value)
  if (!Number.isFinite(value) || value <= 0) {
    quantityDraft.value = props.item.quantity
    return
  }
  if (value !== Number(props.item.quantity)) emit('update-quantity', props.item.id, value)
}
</script>

<style scoped>
.list-item-card {
  padding: 10px;
  border-radius: 16px;
  background: var(--surface);
  box-shadow: var(--clay-shadow-sm);
}
.list-item-card--purchased {
  background: color-mix(in srgb, var(--mint) 24%, var(--surface));
}
.list-item-card__main {
  display: flex;
  gap: 9px;
  align-items: flex-start;
}
.list-item-card__name {
  font-size: 0.82rem;
  font-weight: 800;
  line-height: 1.3;
  overflow-wrap: anywhere;
}
.list-item-card__price-row {
  margin-top: 4px;
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 3px;
}
.list-item-card__price {
  font-size: 0.86rem;
  font-weight: 900;
}
.list-item-card__missing {
  font-size: 0.76rem;
  font-weight: 800;
  color: var(--clay-strong, #8f614e);
}
.list-item-card__badges {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
  margin-top: 5px;
}
.list-item-card__qty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
  width: 72px;
}
.list-item-card__qty-input {
  text-align: center;
  padding: 6px 5px;
  min-height: 34px;
  font-size: 0.78rem;
  font-weight: 800;
}
.list-item-card__actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 8px;
}
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
</style>
