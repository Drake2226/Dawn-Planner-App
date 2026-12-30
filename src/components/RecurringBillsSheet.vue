<template>
  <ClaySheet
    :model-value="modelValue"
    :title="formOpen ? (editingId ? 'Edit recurring bill' : 'Add recurring bill') : 'Recurring bills'"
    :subtitle="formOpen ? 'Track repeating payments and see them in forecasts.' : 'Repeating payments on this device — mark them paid to log the expense.'"
    @update:model-value="onVisible"
  >
    <div v-if="loading && !loaded" class="bills-loading">
      <div class="boot-spinner"></div>
      <p class="tiny">Loading bills…</p>
    </div>

    <div v-else class="stack-sm">
      <p v-if="error" class="form-error" role="alert">
        <CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" />
        <span>{{ error }}</span>
      </p>

      <!-- Add / edit form -->
      <form v-if="formOpen" id="recurring-bill-form" class="stack-sm" novalidate @submit.prevent="submitForm">
        <p v-if="formError" class="form-error" role="alert">
          <CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" />
          <span>{{ formError }}</span>
        </p>

        <label class="field">
          <span class="field-label">Bill name</span>
          <input v-model.trim="form.name" class="field-input" type="text" maxlength="80" placeholder="e.g. Meralco, Rent, Netflix" />
        </label>

        <div class="field-row">
          <label class="field">
            <span class="field-label">Amount ({{ settings.currency }})</span>
            <input v-model="form.amount" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" />
          </label>
          <label class="field">
            <span class="field-label">Category</span>
            <select v-model="form.category" class="field-select">
              <option v-for="category in EXPENSE_CATEGORIES" :key="category" :value="category">{{ category }}</option>
            </select>
          </label>
        </div>

        <div class="field-row">
          <label class="field">
            <span class="field-label">Frequency</span>
            <select v-model="form.frequency" class="field-select">
              <option v-for="item in BILL_FREQUENCIES" :key="item.value" :value="item.value">{{ item.label }}</option>
            </select>
          </label>
          <label class="field">
            <span class="field-label">Next due date</span>
            <input v-model="form.next_due_date" class="field-input" type="date" />
          </label>
        </div>

        <label class="field">
          <span class="field-label">Provider (optional)</span>
          <input v-model.trim="form.provider" class="field-input" type="text" maxlength="80" placeholder="e.g. Meralco, Globe" />
        </label>

        <label class="field">
          <span class="field-label">Notes (optional)</span>
          <input v-model.trim="form.notes" class="field-input" type="text" maxlength="160" placeholder="Account number or reminder" />
        </label>

        <p class="form-note">
          <Info :size="16" style="flex-shrink: 0; margin-top: 1px" />
          <span>Marking a bill as paid records an expense in this month's transactions and advances its next due date.</span>
        </p>
      </form>

      <template v-else>
        <div v-if="bills.length" class="stack-sm">
          <div
            v-for="bill in bills"
            :key="bill.id"
            class="bill-card"
            :class="{ 'bill-card--paused': Number(bill.active) !== 1 }"
          >
            <div class="row-start" style="gap: 10px">
              <span
                class="icon-bubble icon-bubble--sm"
                :style="{ background: meta(bill.category).color, color: 'var(--tone-ink)' }"
              >
                <AppIcon :name="meta(bill.category).icon" :size="16" />
              </span>
              <div class="grow">
                <div class="row-between" style="gap: 6px; align-items: flex-start">
                  <p class="list-title grow">{{ bill.name }}</p>
                  <p class="bill-amount">{{ money(bill.amount) }}</p>
                </div>
                <p class="tiny">
                  {{ bill.category || 'Bills' }} · {{ frequencyLabel(bill.frequency) }}<template v-if="bill.provider"> · {{ bill.provider }}</template>
                </p>
                <div class="row wrap" style="gap: 6px; margin-top: 5px">
                  <span class="badge" :class="dueInfo(bill).cls">{{ dueInfo(bill).text }}</span>
                  <span v-if="Number(bill.active) === 1 && bill.next_due_date" class="tiny">
                    Next {{ date(bill.next_due_date) }}
                  </span>
                  <span v-if="bill.last_paid_date" class="tiny">Last paid {{ date(bill.last_paid_date) }}</span>
                </div>
              </div>
            </div>

            <div v-if="confirmDeleteId === bill.id" class="confirm-row">
              <p class="tiny grow">Remove this bill? Past transactions are kept.</p>
              <button type="button" class="btn btn-ghost btn-sm" @click="confirmDeleteId = null">Keep</button>
              <button
                type="button"
                class="btn btn-danger btn-sm"
                :disabled="busy === `delete-${bill.id}`"
                @click="removeBill(bill.id)"
              >
                <LoaderCircle v-if="busy === `delete-${bill.id}`" :size="15" class="spin" />
                Remove
              </button>
            </div>
            <div v-else class="bill-actions">
              <button
                v-if="Number(bill.active) === 1"
                type="button"
                class="btn btn-soft btn-sm"
                :disabled="busy !== ''"
                @click="payBill(bill)"
              >
                <LoaderCircle v-if="busy === `pay-${bill.id}`" :size="15" class="spin" />
                <Check v-else :size="15" />
                Mark paid
              </button>
              <button
                type="button"
                class="icon-btn icon-btn--sm"
                aria-label="Edit bill"
                :disabled="busy !== ''"
                @click="openEdit(bill)"
              >
                <Pencil :size="15" />
              </button>
              <button
                type="button"
                class="icon-btn icon-btn--sm"
                :aria-label="Number(bill.active) === 1 ? 'Pause bill' : 'Resume bill'"
                :disabled="busy !== ''"
                @click="toggleBill(bill)"
              >
                <component :is="Number(bill.active) === 1 ? Pause : Play" :size="15" />
              </button>
              <button
                type="button"
                class="icon-btn icon-btn--sm"
                aria-label="Delete bill"
                :disabled="busy !== ''"
                @click="confirmDeleteId = bill.id"
              >
                <Trash2 :size="15" />
              </button>
            </div>
          </div>
        </div>
        <EmptyState
          v-else
          :icon="CalendarClock"
          title="No recurring bills yet"
          text="Add rent, utilities, subscriptions or other repeating payments."
          action-label="Add bill"
          @action="openAdd"
        />

        <div v-if="suggestions.length" class="suggestions">
          <div class="row-between" style="margin-bottom: 6px">
            <p class="eyebrow">Detected from your records</p>
            <span class="badge badge--sky">{{ suggestions.length }}</span>
          </div>
          <div class="stack-sm">
            <div v-for="candidate in suggestions" :key="candidate.key" class="suggestion-row">
              <div class="grow">
                <p class="list-title">{{ candidate.name }}</p>
                <p class="tiny">
                  {{ money(candidate.amount) }} · {{ frequencyLabel(candidate.frequency) }} ·
                  {{ candidate.occurrences }} payments · ~{{ Math.round(candidate.confidence * 100) }}% confidence
                </p>
                <p class="tiny">Next expected {{ date(candidate.nextPredictedDate) }}</p>
              </div>
              <button
                type="button"
                class="btn btn-soft btn-sm"
                :disabled="busy !== ''"
                @click="trackSuggestion(candidate)"
              >
                <LoaderCircle v-if="busy === `suggest-${candidate.key}`" :size="15" class="spin" />
                Track bill
              </button>
            </div>
          </div>
        </div>
      </template>
    </div>

    <template #footer>
      <template v-if="formOpen">
        <button type="button" class="btn btn-ghost" @click="cancelForm">Cancel</button>
        <button type="submit" form="recurring-bill-form" class="btn btn-primary" :disabled="saving">
          <LoaderCircle v-if="saving" :size="17" class="spin" />
          {{ saving ? 'Saving…' : editingId ? 'Save changes' : 'Add bill' }}
        </button>
      </template>
      <template v-else>
        <button type="button" class="btn btn-ghost" @click="close">Done</button>
        <button type="button" class="btn btn-primary" @click="openAdd">
          <Plus :size="17" />
          Add bill
        </button>
      </template>
    </template>
  </ClaySheet>
</template>

<script setup>
import { reactive, ref, watch } from 'vue'
import {
  CircleAlert, Info, LoaderCircle, Check, Pencil, Pause, Play, Trash2, Plus, CalendarClock
} from 'lucide-vue-next'
import ClaySheet from 'src/components/ClaySheet.vue'
import AppIcon from 'src/components/AppIcon.vue'
import EmptyState from 'src/components/EmptyState.vue'
import { useFormat } from 'src/composables/useFormat'
import { useUiStore } from 'src/stores/ui'
import { diffDays, todayISO } from 'src/utils/dates'
import { BILL_FREQUENCIES } from 'src/utils/budgetEngine'
import { EXPENSE_CATEGORIES, categoryMeta } from 'src/utils/budgetCategories'
import {
  listBills,
  getBillSuggestions,
  saveBill,
  markBillPaid,
  toggleBillActive,
  deleteBill,
  createBillFromSuggestion
} from 'src/services/RecurringBillService'

const props = defineProps({
  modelValue: { type: Boolean, default: false }
})
const emit = defineEmits(['update:modelValue'])

const { settings, money, date } = useFormat()
const ui = useUiStore()

const loading = ref(false)
const loaded = ref(false)
const error = ref('')
const bills = ref([])
const suggestions = ref([])
const busy = ref('')
const confirmDeleteId = ref(null)

const formOpen = ref(false)
const editingId = ref(null)
const saving = ref(false)
const formError = ref('')
const form = reactive(blankForm())

function blankForm() {
  return {
    name: '',
    amount: '',
    category: 'Bills',
    frequency: 'monthly',
    next_due_date: todayISO(),
    provider: '',
    notes: ''
  }
}

function meta(category) {
  return categoryMeta(category)
}

function frequencyLabel(value) {
  return BILL_FREQUENCIES.find(item => item.value === value)?.label || value || 'Monthly'
}

function dueInfo(bill) {
  if (Number(bill.active) !== 1) return { text: 'Paused', cls: '' }
  const due = String(bill.next_due_date || '').slice(0, 10)
  if (!due) return { text: 'No due date', cls: '' }
  const days = diffDays(todayISO(), due)
  if (days < 0) return { text: `Overdue by ${Math.abs(days)} day${Math.abs(days) === 1 ? '' : 's'}`, cls: 'badge--rose' }
  if (days === 0) return { text: 'Due today', cls: 'badge--butter' }
  if (days === 1) return { text: 'Due tomorrow', cls: 'badge--butter' }
  if (days <= 7) return { text: `Due in ${days} days`, cls: 'badge--butter' }
  return { text: `Due in ${days} days`, cls: 'badge--sky' }
}

function onVisible(value) {
  emit('update:modelValue', value)
}

function close() {
  if (formOpen.value) {
    cancelForm()
    return
  }
  emit('update:modelValue', false)
}

async function load() {
  error.value = ''
  try {
    const [billRows, candidateRows] = await Promise.all([listBills(), getBillSuggestions()])
    bills.value = billRows
    suggestions.value = candidateRows
    loaded.value = true
  } catch (err) {
    error.value = err?.message || 'Could not load recurring bills.'
  } finally {
    loading.value = false
  }
}

function resetState() {
  confirmDeleteId.value = null
  busy.value = ''
  error.value = ''
  formOpen.value = false
  editingId.value = null
  formError.value = ''
}

function openAdd() {
  editingId.value = null
  Object.assign(form, blankForm())
  formError.value = ''
  formOpen.value = true
}

function openEdit(bill) {
  editingId.value = bill.id
  Object.assign(form, {
    name: bill.name || '',
    amount: bill.amount !== undefined && bill.amount !== null ? String(bill.amount) : '',
    category: bill.category || 'Bills',
    frequency: bill.frequency || 'monthly',
    next_due_date: bill.next_due_date || todayISO(),
    provider: bill.provider || '',
    notes: bill.notes || ''
  })
  formError.value = ''
  formOpen.value = true
}

function cancelForm() {
  formOpen.value = false
  editingId.value = null
  formError.value = ''
}

async function submitForm() {
  if (saving.value) return
  formError.value = ''
  const name = String(form.name || '').trim()
  if (!name) {
    formError.value = 'Enter a name for this bill.'
    return
  }
  const amount = Number(form.amount)
  if (!Number.isFinite(amount) || amount <= 0) {
    formError.value = 'Enter an amount greater than zero.'
    return
  }
  if (!form.next_due_date) {
    formError.value = 'Choose the next due date.'
    return
  }
  saving.value = true
  try {
    await saveBill(
      {
        name,
        amount,
        category: form.category,
        frequency: form.frequency,
        next_due_date: form.next_due_date,
        provider: form.provider,
        notes: form.notes
      },
      { id: editingId.value }
    )
    formOpen.value = false
    editingId.value = null
    await load()
  } catch (err) {
    formError.value = err?.message || 'Could not save the bill.'
  } finally {
    saving.value = false
  }
}

async function payBill(bill) {
  if (busy.value) return
  busy.value = `pay-${bill.id}`
  try {
    await markBillPaid(bill.id)
    await load()
  } catch (err) {
    ui.notify(err?.message || 'Could not mark the bill as paid.', 'error')
  } finally {
    busy.value = ''
  }
}

async function toggleBill(bill) {
  if (busy.value) return
  busy.value = `toggle-${bill.id}`
  try {
    await toggleBillActive(bill.id)
    await load()
  } catch (err) {
    ui.notify(err?.message || 'Could not update the bill.', 'error')
  } finally {
    busy.value = ''
  }
}

async function removeBill(id) {
  if (busy.value) return
  busy.value = `delete-${id}`
  try {
    await deleteBill(id)
    confirmDeleteId.value = null
    await load()
  } catch (err) {
    ui.notify(err?.message || 'Could not remove the bill.', 'error')
  } finally {
    busy.value = ''
  }
}

async function trackSuggestion(candidate) {
  if (busy.value) return
  busy.value = `suggest-${candidate.key}`
  try {
    await createBillFromSuggestion(candidate)
    await load()
  } catch (err) {
    ui.notify(err?.message || 'Could not add the bill.', 'error')
  } finally {
    busy.value = ''
  }
}

watch(
  () => props.modelValue,
  async open => {
    if (!open) {
      resetState()
      return
    }
    resetState()
    loading.value = true
    loaded.value = false
    await load()
  }
)
</script>

<style scoped>
.bills-loading {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 28px 16px;
}

.bill-card {
  background: var(--surface-muted);
  border-radius: 18px;
  padding: 12px 13px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.bill-card--paused {
  opacity: 0.78;
}

.bill-amount {
  font-size: 0.9rem;
  font-weight: 800;
  white-space: nowrap;
}

.bill-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.confirm-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  background: var(--surface);
  border-radius: 14px;
  padding: 8px 10px;
}

.icon-btn:disabled {
  opacity: 0.45;
}

.suggestions {
  margin-top: 4px;
  padding-top: 10px;
  border-top: 1px solid var(--border-soft);
}

.suggestion-row {
  display: flex;
  align-items: center;
  gap: 10px;
  background: var(--surface-muted);
  border-radius: 16px;
  padding: 10px 12px;
}

.spin {
  animation: spin 0.8s linear infinite;
}
</style>
