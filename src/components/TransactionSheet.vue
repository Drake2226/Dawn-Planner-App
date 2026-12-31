<template>
  <ClaySheet
    :model-value="modelValue"
    :title="transaction ? 'Edit transaction' : form.type === 'income' ? 'Record income' : 'Record expense'"
    :subtitle="isGenerated ? 'This entry was created from a recurring transaction.' : 'Every peso counts. Track it simply.'"
    @update:model-value="onVisible"
  >
    <form id="transaction-editor-form" novalidate @submit.prevent="submit">
      <p v-if="error" class="form-error" role="alert">
        <CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" />
        <span>{{ error }}</span>
      </p>

      <div class="field">
        <span class="field-label">Type</span>
        <SegmentedControl v-model="form.type" :options="typeOptions" aria-label="Transaction type" />
      </div>

      <label class="field">
        <span class="field-label">Amount ({{ amountCurrency }})</span>
        <input
          v-model="form.amount"
          class="field-input amount-input"
          type="number"
          inputmode="decimal"
          min="0"
          step="0.01"
          placeholder="0.00"
        />
      </label>

      <div class="field-row">
        <label class="field">
          <span class="field-label">Category</span>
          <select v-model="form.category" class="field-select">
            <option v-for="item in currentCategories" :key="item.id || item.name" :value="item.name">{{ item.name }}</option>
            <option v-if="form.category && !currentCategories.some(item => item.name === form.category)" :value="form.category">{{ form.category }}</option>
          </select>
        </label>
        <label class="field">
          <span class="field-label">Date</span>
          <input v-model="form.transaction_date" class="field-input" type="date" />
        </label>
      </div>

      <label v-if="accounts.length" class="field">
        <span class="field-label">Account (optional)</span>
        <select v-model="form.account_id" class="field-select">
          <option value="">Unassigned</option>
          <option v-for="account in accounts" :key="account.id" :value="account.id">
            {{ account.name }} · {{ money(account.current_balance_minor, account.currency) }}
          </option>
        </select>
        <span class="field-hint">Assigned transactions update the account balance automatically.</span>
      </label>

      <label class="field">
        <span class="field-label">Note</span>
        <input
          v-model.trim="form.note"
          class="field-input"
          type="text"
          maxlength="160"
          placeholder="What was this for?"
        />
      </label>

      <p v-if="suggestion" class="form-note">
        <Lightbulb :size="16" style="flex-shrink: 0; margin-top: 1px" />
        <span>
          Looks like <strong>{{ suggestion.category }}</strong> based on your note.
          <button type="button" class="text-link" @click="applySuggestion">Use {{ suggestion.category }}</button>
        </span>
      </p>

      <template v-if="!isGenerated">
        <div class="switch-row">
          <div class="switch-copy">
            <span class="switch-title">Repeat automatically</span>
            <span class="tiny">Future entries are added when they become due.</span>
          </div>
          <button
            type="button"
            class="switch"
            role="switch"
            :aria-checked="form.is_recurring"
            aria-label="Repeat automatically"
            @click="form.is_recurring = !form.is_recurring"
          ></button>
        </div>
        <label v-if="form.is_recurring" class="field" style="margin-top: 4px">
          <span class="field-label">How often?</span>
          <select v-model="form.recurrence" class="field-select">
            <option v-for="item in RECURRING_OPTIONS" :key="item.value" :value="item.value">{{ item.label }}</option>
          </select>
          <span class="field-hint">The next entry is added on the next due date after you save.</span>
        </label>
      </template>
      <p v-else class="form-note">
        <Repeat :size="16" style="flex-shrink: 0; margin-top: 1px" />
        <span>Edit this single occurrence. To change the schedule, edit the original repeating transaction.</span>
      </p>
    </form>

    <template #footer>
      <button type="button" class="btn btn-ghost" @click="close">Cancel</button>
      <button type="submit" form="transaction-editor-form" class="btn btn-primary" :disabled="saving">
        <LoaderCircle v-if="saving" :size="17" class="spin" />
        {{ saving ? 'Saving…' : transaction ? 'Save changes' : 'Save transaction' }}
      </button>
    </template>
  </ClaySheet>
</template>

<script setup>
import { ref, reactive, computed, watch } from 'vue'
import { CircleAlert, ArrowDownLeft, ArrowUpRight, Repeat, LoaderCircle, Lightbulb } from 'lucide-vue-next'
import ClaySheet from 'src/components/ClaySheet.vue'
import SegmentedControl from 'src/components/SegmentedControl.vue'
import { todayISO } from 'src/utils/dates'
import { useFormat } from 'src/composables/useFormat'
import { suggestCategory } from 'src/utils/categorizer'
import { listCategories } from 'src/database/repositories/categoryRepository'
import { saveTransaction } from 'src/services/FinanceService'
import { listAccounts } from 'src/services/AccountService'

const RECURRING_OPTIONS = [
  { value: 'daily', label: 'Every day' },
  { value: 'weekly', label: 'Every week' },
  { value: 'monthly', label: 'Every month' }
]

const typeOptions = [
  { value: 'expense', label: 'Expense', icon: ArrowUpRight },
  { value: 'income', label: 'Income', icon: ArrowDownLeft }
]

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  transaction: { type: Object, default: null },
  defaultType: { type: String, default: 'expense' }
})
const emit = defineEmits(['update:modelValue', 'saved'])

const { settings, money } = useFormat()
const saving = ref(false)
const error = ref('')
const categories = reactive({ expense: [], income: [] })
const accounts = ref([])
const form = reactive(blankForm())

const isGenerated = computed(() => Boolean(props.transaction?.parent_id))
const amountCurrency = computed(() => {
  const account = accounts.value.find(item => Number(item.id) === Number(form.account_id))
  return account?.currency || props.transaction?.currency || settings.currency || 'PHP'
})
const currentCategories = computed(() => {
  const list = categories[form.type] || []
  if (list.length) return list
  return form.type === 'income'
    ? [{ id: 'fallback-salary', name: 'Salary' }]
    : [{ id: 'fallback-food', name: 'Food' }]
})

const suggestion = computed(() => {
  if (form.type !== 'expense' || isGenerated.value) return null
  const note = String(form.note || '').trim()
  if (note.length < 3) return null
  const allowed = currentCategories.value.map(item => item.name)
  const result = suggestCategory(note, { categories: allowed })
  if (!result || result.needsConfirmation || result.confidence <= 0.6) return null
  if (!allowed.includes(result.category) || result.category === form.category) return null
  return result
})

function applySuggestion() {
  if (!suggestion.value) return
  form.category = suggestion.value.category
}

function blankForm() {
  return {
    type: props.defaultType === 'income' ? 'income' : 'expense',
    amount: '',
    category: props.defaultType === 'income' ? 'Salary' : 'Food',
    transaction_date: todayISO(),
    note: '',
    account_id: '',
    is_recurring: false,
    recurrence: 'monthly'
  }
}

function fillForm() {
  const base = blankForm()
  const tx = props.transaction
  if (tx) {
    Object.assign(base, {
      type: tx.type === 'income' ? 'income' : 'expense',
      amount: tx.amount !== undefined && tx.amount !== null ? String(tx.amount) : '',
      category: tx.category || (tx.type === 'income' ? 'Salary' : 'Food'),
      transaction_date: tx.transaction_date || todayISO(),
      note: tx.note || '',
      account_id: tx.account_id ?? '',
      is_recurring: Boolean(Number(tx.is_recurring)),
      recurrence: ['daily', 'weekly', 'monthly'].includes(tx.recurrence) ? tx.recurrence : 'monthly'
    })
  }
  Object.assign(form, base)
}

function ensureCategory() {
  const list = categories[form.type] || []
  if (list.length && !list.some(item => item.name === form.category)) {
    form.category = list[0].name
  }
}

function onVisible(value) {
  emit('update:modelValue', value)
}

function close() {
  emit('update:modelValue', false)
}

async function submit() {
  if (saving.value) return
  error.value = ''
  const amount = Number(form.amount)
  if (!Number.isFinite(amount) || amount <= 0) {
    error.value = 'Enter an amount greater than zero.'
    return
  }
  saving.value = true
  try {
    const id = await saveTransaction(
      {
        ...form,
        amount,
        account_id: form.account_id ? Number(form.account_id) : null,
        recurrence: form.is_recurring ? form.recurrence : 'none',
        parent_id: props.transaction?.parent_id ?? null
      },
      { id: props.transaction?.id ?? null }
    )
    emit('saved', id)
    emit('update:modelValue', false)
  } catch (err) {
    error.value = err?.message || 'The transaction could not be saved.'
  } finally {
    saving.value = false
  }
}

watch(
  () => form.type,
  () => {
    if (!error.value) ensureCategory()
  }
)

watch(
  () => props.modelValue,
  async open => {
    if (!open) return
    fillForm()
    error.value = ''
    saving.value = false
    try {
      const [expense, income, accountRows] = await Promise.all([
        listCategories('finance_expense'),
        listCategories('finance_income'),
        listAccounts({ includeArchived: false })
      ])
      categories.expense = expense
      categories.income = income
      accounts.value = accountRows
    } catch {
      // Keep the fallback category suggestions.
    }
    ensureCategory()
  }
)
</script>

<style scoped>
.amount-input {
  font-size: 1.35rem;
  font-weight: 800;
  letter-spacing: -0.01em;
  min-height: 56px;
}

.spin {
  animation: spin 0.8s linear infinite;
}
</style>
