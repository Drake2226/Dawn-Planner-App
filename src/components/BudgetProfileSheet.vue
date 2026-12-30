<template>
  <ClaySheet
    :model-value="modelValue"
    title="Financial profile"
    subtitle="Used only on this device to plan budgets and forecasts."
    @update:model-value="onVisible"
  >
    <form id="budget-profile-form" novalidate @submit.prevent="submit">
      <p v-if="error" class="form-error" role="alert">
        <CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" />
        <span>{{ error }}</span>
      </p>

      <div class="field-row">
        <label class="field">
          <span class="field-label">Monthly income ({{ currency }})</span>
          <input v-model="form.monthly_income" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" />
        </label>
        <label class="field">
          <span class="field-label">Income frequency</span>
          <select v-model="form.income_frequency" class="field-select">
            <option v-for="item in INCOME_FREQUENCIES" :key="item.value" :value="item.value">{{ item.label }}</option>
          </select>
        </label>
      </div>
      <p class="field-hint" style="margin-top: -2px">
        {{ incomeHint }}
      </p>

      <div class="field-row">
        <label class="field">
          <span class="field-label">Monthly savings goal</span>
          <input v-model="form.monthly_savings_goal" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" />
        </label>
        <label class="field">
          <span class="field-label">Existing savings</span>
          <input v-model="form.existing_savings" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" />
        </label>
      </div>

      <div class="field-row">
        <label class="field">
          <span class="field-label">Savings target</span>
          <input v-model="form.savings_target" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="Optional" />
        </label>
        <label class="field">
          <span class="field-label">Target date</span>
          <input v-model="form.savings_target_date" class="field-input" type="date" />
        </label>
      </div>

      <div class="field-row">
        <label class="field">
          <span class="field-label">Fixed monthly expenses</span>
          <input v-model="form.fixed_monthly_expenses" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="Rent, bills…" />
        </label>
        <label class="field">
          <span class="field-label">Variable expenses (estimate)</span>
          <input v-model="form.variable_expenses" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="Optional" />
        </label>
      </div>

      <p class="form-note">
        <Info :size="16" style="flex-shrink: 0; margin-top: 1px" />
        <span>If you add a savings target and date, the monthly amount is spread across the months remaining. Your data never leaves this device.</span>
      </p>
    </form>

    <template #footer>
      <button type="button" class="btn btn-ghost" @click="close">Cancel</button>
      <button type="submit" form="budget-profile-form" class="btn btn-primary" :disabled="saving">
        <LoaderCircle v-if="saving" :size="17" class="spin" />
        {{ saving ? 'Saving…' : 'Save profile' }}
      </button>
    </template>
  </ClaySheet>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { CircleAlert, Info, LoaderCircle } from 'lucide-vue-next'
import ClaySheet from 'src/components/ClaySheet.vue'
import { useFormat } from 'src/composables/useFormat'
import { INCOME_FREQUENCIES, normalizeMonthlyIncome } from 'src/utils/budgetEngine'
import { getProfile, saveProfile } from 'src/services/BudgetIntelligenceService'

const props = defineProps({
  modelValue: { type: Boolean, default: false }
})
const emit = defineEmits(['update:modelValue', 'saved'])

const { settings, money } = useFormat()
const currency = computed(() => settings.currency || 'PHP')
const saving = ref(false)
const error = ref('')
const form = reactive(blankForm())

function blankForm() {
  return {
    monthly_income: '',
    income_frequency: 'monthly',
    monthly_savings_goal: '',
    existing_savings: '',
    savings_target: '',
    savings_target_date: '',
    fixed_monthly_expenses: '',
    variable_expenses: ''
  }
}

const incomeHint = computed(() => {
  const value = Number(form.monthly_income)
  if (!Number.isFinite(value) || value <= 0) return 'Needed before a budget can be generated.'
  const monthly = normalizeMonthlyIncome({ monthly_income: value, income_frequency: form.income_frequency })
  return `Counts as ${money(monthly)} per month.`
})

function onVisible(value) {
  emit('update:modelValue', value)
}

function close() {
  emit('update:modelValue', false)
}

async function load() {
  error.value = ''
  try {
    const profile = await getProfile()
    Object.assign(form, blankForm())
    if (profile) {
      Object.assign(form, {
        monthly_income: profile.monthly_income ? String(profile.monthly_income) : '',
        income_frequency: profile.income_frequency || 'monthly',
        monthly_savings_goal: profile.monthly_savings_goal ? String(profile.monthly_savings_goal) : '',
        existing_savings: profile.existing_savings ? String(profile.existing_savings) : '',
        savings_target: profile.savings_target ? String(profile.savings_target) : '',
        savings_target_date: profile.savings_target_date || '',
        fixed_monthly_expenses: profile.fixed_monthly_expenses ? String(profile.fixed_monthly_expenses) : '',
        variable_expenses: profile.variable_expenses ? String(profile.variable_expenses) : ''
      })
    }
  } catch (err) {
    error.value = err?.message || 'Could not load your financial profile.'
  }
}

async function submit() {
  if (saving.value) return
  error.value = ''
  const income = Number(form.monthly_income)
  if (!Number.isFinite(income) || income < 0) {
    error.value = 'Enter your monthly income as zero or more.'
    return
  }
  if (form.savings_target_date && !form.savings_target) {
    error.value = 'Add a savings target amount or clear the target date.'
    return
  }
  saving.value = true
  try {
    await saveProfile({
      monthly_income: income,
      income_frequency: form.income_frequency,
      monthly_savings_goal: Number(form.monthly_savings_goal) || 0,
      existing_savings: Number(form.existing_savings) || 0,
      savings_target: Number(form.savings_target) || 0,
      savings_target_date: form.savings_target_date || null,
      fixed_monthly_expenses: Number(form.fixed_monthly_expenses) || 0,
      variable_expenses: Number(form.variable_expenses) || 0
    })
    emit('saved')
    emit('update:modelValue', false)
  } catch (err) {
    error.value = err?.message || 'Could not save your financial profile.'
  } finally {
    saving.value = false
  }
}

watch(() => props.modelValue, open => {
  if (open) load()
})
</script>

<style scoped>
.spin {
  animation: spin 0.8s linear infinite;
}
</style>
