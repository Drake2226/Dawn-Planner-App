<template>
  <ClaySheet
    :model-value="modelValue"
    :title="plan ? `${monthLabel} budget plan` : 'Budget plan'"
    subtitle="Generated from your income, bills and recorded spending."
    @update:model-value="onVisible"
  >
    <div v-if="plan" class="stack-sm">
      <div v-if="plan.deficit" class="form-error" role="alert">
        <CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" />
        <span>
          Essential costs need {{ money(plan.essentialTotal) }} — {{ money(plan.deficitAmount) }} more than your
          {{ money(plan.income) }} income. Applying this sets essential budgets above your income.
        </span>
      </div>

      <div class="plan-grid">
        <div class="plan-stat">
          <span class="plan-stat__label">Monthly income</span>
          <span class="plan-stat__value">{{ money(plan.income) }}</span>
        </div>
        <div class="plan-stat">
          <span class="plan-stat__label">Essentials</span>
          <span class="plan-stat__value">{{ money(plan.essentialTotal) }}</span>
        </div>
        <div class="plan-stat">
          <span class="plan-stat__label">Savings</span>
          <span class="plan-stat__value">{{ money(plan.savingsAllocation) }}</span>
        </div>
        <div class="plan-stat">
          <span class="plan-stat__label">Discretionary</span>
          <span class="plan-stat__value">{{ money(plan.discretionaryTotal) }}</span>
        </div>
        <div class="plan-stat">
          <span class="plan-stat__label">{{ unallocated >= 0 ? 'Unallocated' : 'Over income' }}</span>
          <span class="plan-stat__value" :style="{ color: unallocated < 0 ? 'var(--danger)' : undefined }">
            {{ money(Math.abs(unallocated)) }}
          </span>
        </div>
        <div class="plan-stat">
          <span class="plan-stat__label">Total allocated</span>
          <span class="plan-stat__value">{{ money(plan.totalAllocated) }}</span>
        </div>
      </div>

      <p v-if="plan.warnings && plan.warnings.length" class="form-note" style="margin-bottom: 0">
        <Info :size="16" style="flex-shrink: 0; margin-top: 1px" />
        <span>
          <template v-for="(warning, index) in plan.warnings" :key="index">
            {{ warning }}<br v-if="index < plan.warnings.length - 1" />
          </template>
        </span>
      </p>

      <div>
        <p class="eyebrow" style="margin-bottom: 6px">Proposed category budgets</p>
        <div class="plan-list">
          <div v-for="item in plan.allocations" :key="item.category" class="plan-row">
            <div class="row" style="gap: 10px; align-items: flex-start">
              <span class="icon-bubble icon-bubble--sm" :style="{ background: meta(item.category).color, color: 'var(--tone-ink)' }">
                <AppIcon :name="meta(item.category).icon" :size="16" />
              </span>
              <div class="grow">
                <p class="list-title">
                  {{ item.category }}
                  <span v-if="item.essential" class="badge" style="margin-left: 4px">Essential</span>
                </p>
                <p class="tiny">{{ item.explanation }}</p>
              </div>
              <p class="plan-amount">{{ money(item.amount) }}</p>
            </div>
          </div>
        </div>
      </div>

      <p v-if="isAccepted" class="form-note" style="margin-bottom: 0">
        <CheckCircle2 :size="16" style="flex-shrink: 0; margin-top: 1px" />
        <span>This plan has already been applied to your budgets.</span>
      </p>
      <p v-else class="form-note" style="margin-bottom: 0">
        <ShieldCheck :size="16" style="flex-shrink: 0; margin-top: 1px" />
        <span>
          Nothing changes until you tap Apply. Applying replaces this month's category budgets with the amounts above
          (savings is tracked separately and not set as a spending budget).
        </span>
      </p>
    </div>

    <template #footer>
      <button type="button" class="btn btn-ghost" @click="close">{{ isAccepted ? 'Close' : 'Cancel' }}</button>
      <button
        v-if="!isAccepted"
        type="button"
        class="btn btn-primary"
        :disabled="applying || !canApply"
        @click="apply"
      >
        <LoaderCircle v-if="applying" :size="17" class="spin" />
        {{ applying ? 'Applying…' : 'Apply budget' }}
      </button>
    </template>
  </ClaySheet>
</template>

<script setup>
import { computed } from 'vue'
import { CircleAlert, Info, ShieldCheck, CheckCircle2, LoaderCircle } from 'lucide-vue-next'
import ClaySheet from 'src/components/ClaySheet.vue'
import AppIcon from 'src/components/AppIcon.vue'
import { useFormat } from 'src/composables/useFormat'
import { categoryMeta } from 'src/utils/budgetCategories'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  plan: { type: Object, default: null },
  applying: { type: Boolean, default: false },
  canApply: { type: Boolean, default: true }
})
const emit = defineEmits(['update:modelValue', 'apply'])

const { money } = useFormat()

const monthLabel = computed(() => {
  const month = props.plan?.month
  if (!month) return ''
  const [year, mon] = String(month).split('-').map(Number)
  return new Date(year, mon - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
})

const isAccepted = computed(() => props.plan?.status === 'accepted')

const unallocated = computed(() => {
  const raw = props.plan?.unallocated
  if (raw !== null && raw !== undefined && Number.isFinite(Number(raw))) return Number(raw)
  const income = Number(props.plan?.income) || 0
  const allocated = Number(props.plan?.totalAllocated) || 0
  return Math.round((income - allocated + Number.EPSILON) * 100) / 100
})

function meta(category) {
  return categoryMeta(category)
}

function onVisible(value) {
  emit('update:modelValue', value)
}

function close() {
  emit('update:modelValue', false)
}

function apply() {
  if (props.applying || !props.canApply || isAccepted.value) return
  emit('apply')
}
</script>

<style scoped>
.plan-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.plan-stat {
  background: var(--surface-muted);
  border-radius: 14px;
  padding: 10px 12px;
  box-shadow: var(--clay-inset);
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.plan-stat__label {
  font-size: 0.72rem;
  font-weight: 700;
  color: var(--text-soft);
}

.plan-stat__value {
  font-size: 0.98rem;
  font-weight: 800;
}

.plan-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.plan-row {
  background: var(--surface-muted);
  border-radius: 16px;
  padding: 10px 12px;
}

.plan-amount {
  font-size: 0.88rem;
  font-weight: 800;
  white-space: nowrap;
}

.spin {
  animation: spin 0.8s linear infinite;
}
</style>
