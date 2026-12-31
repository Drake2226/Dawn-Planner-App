<template>
  <q-page class="page page--with-fab">
    <PageHeader title="Recurring Bills" subtitle="Never miss a due date. Mark bills paid to log the expense." :back="true" @back="goBack">
      <template #actions>
        <button type="button" class="icon-btn icon-btn--primary" aria-label="Add recurring bill" @click="openBillSheet()">
          <Plus :size="21" />
        </button>
      </template>
    </PageHeader>

    <div v-if="loading && !loaded" class="page-loading">
      <div class="boot-spinner"></div>
      <p class="tiny">Gathering your bills…</p>
    </div>

    <div v-else class="stack">
      <div class="stat-grid">
        <StatTile label="Monthly estimate" :value="money(monthlyConverted, currency)" :icon="ReceiptText" tone="butter" hint="Active bills, base currency" />
        <StatTile label="Overdue" :value="dashboard.overdue.length" :icon="AlertTriangle" tone="rose" />
        <StatTile label="Due today" :value="dashboard.dueToday.length" :icon="CalendarClock" tone="peach" />
        <StatTile label="Upcoming" :value="dashboard.upcoming.length" :icon="CalendarDays" tone="sky" hint="Next 3 months" />
      </div>

      <!-- Overdue / due today -->
      <ClayCard v-if="dueSoonOccurrences.length" tone="butter" padding="md">
        <h2 class="section-title" style="margin-bottom: 8px">Needs attention</h2>
        <div class="stack-sm">
          <div v-for="occ in dueSoonOccurrences" :key="occ.id" class="list-row">
            <div class="grow">
              <p class="list-title">{{ occ.bill_name }}</p>
              <p class="tiny">{{ occ.occurrence_date < today ? 'Overdue' : 'Due today' }} · {{ date(occ.occurrence_date) }} · {{ money(occ.expected_amount_minor, occ.bill_currency) }}</p>
            </div>
            <button type="button" class="btn btn-soft btn-sm" @click="openPaySheet(billById(occ.bill_id), occ)">Mark paid</button>
          </div>
        </div>
      </ClayCard>

      <!-- Suggestions -->
      <ClayCard v-if="suggestions.length" padding="md">
        <div class="row-between" style="margin-bottom: 8px">
          <h2 class="section-title">Detected from spending</h2>
          <span class="tiny">Last 12 months</span>
        </div>
        <div class="stack-sm">
          <div v-for="candidate in suggestions.slice(0, 5)" :key="candidate.key" class="list-row">
            <div class="grow">
              <p class="list-title">{{ candidate.name }} · {{ money(Math.round(candidate.amount * 100), currency) }}</p>
              <p class="tiny">{{ titleCase(candidate.frequency) }} · {{ candidate.occurrences }} payments · next {{ date(candidate.nextPredictedDate) }}</p>
            </div>
            <button type="button" class="btn btn-soft btn-sm" @click="addSuggestion(candidate)">Add</button>
          </div>
        </div>
      </ClayCard>

      <!-- Bill list -->
      <div class="section-head" style="margin: 2px 2px 0">
        <h2 class="section-title">Your bills</h2>
        <span class="tiny">{{ bills.length }} total</span>
      </div>

      <div v-if="bills.length" class="stack-sm">
        <ClayCard v-for="bill in bills" :key="bill.id" padding="md" :class="{ 'is-dim': Number(bill.archived) === 1 || Number(bill.active) !== 1 }">
          <div class="row-between" style="gap: 8px">
            <div class="grow">
              <p class="list-title">{{ bill.name }}</p>
              <p class="tiny">
                {{ bill.category }}<template v-if="bill.provider"> · {{ bill.provider }}</template>
                · {{ frequencyLabel(bill) }}
              </p>
            </div>
            <div class="right-align">
              <p class="strong">{{ money(bill.amount_minor, bill.currency) }}</p>
              <p class="tiny">{{ bill.amount_type === 'variable' ? 'Variable' : 'Fixed' }}</p>
            </div>
          </div>
          <p class="tiny" style="margin-top: 8px">
            <template v-if="Number(bill.archived) === 1">Archived</template>
            <template v-else-if="Number(bill.active) !== 1">Paused</template>
            <template v-else>Next due {{ date(bill.next_due_date) }}</template>
            <template v-if="bill.account_name"> · {{ bill.account_name }}</template>
            <template v-if="bill.autopay"> · Autopay</template>
          </p>
          <div class="chip-row" style="margin-top: 10px">
            <button v-if="Number(bill.archived) !== 1" type="button" class="chip" @click="openPaySheet(bill)"><Check :size="13" /> Mark paid</button>
            <button v-if="Number(bill.archived) !== 1" type="button" class="chip" @click="toggleActive(bill)"><Pause :size="13" /> {{ Number(bill.active) === 1 ? 'Pause' : 'Resume' }}</button>
            <button type="button" class="chip" @click="openHistory(bill)"><History :size="13" /> History</button>
            <button type="button" class="chip" @click="openBillSheet(bill)"><Pencil :size="13" /> Edit</button>
            <button type="button" class="chip" @click="toggleArchive(bill)"><Archive :size="13" /> {{ Number(bill.archived) === 1 ? 'Restore' : 'Archive' }}</button>
            <button type="button" class="chip chip--plain danger-link" @click="removeBill(bill)"><Trash2 :size="13" /> Delete</button>
          </div>
        </ClayCard>
      </div>
      <ClayCard v-else padding="lg">
        <EmptyState :icon="ReceiptText" title="No recurring bills" text="Add rent, utilities or subscriptions you pay on a schedule." action-label="Add bill" @action="openBillSheet()" />
      </ClayCard>
    </div>

    <!-- Bill form -->
    <ClaySheet v-model="billSheetOpen" :title="editingBill ? 'Edit recurring bill' : 'Add recurring bill'" subtitle="Occurrences are generated automatically and shown in forecasts.">
      <form class="stack-sm" novalidate @submit.prevent="submitBill">
        <label class="field">
          <span class="field-label">Bill name</span>
          <input v-model.trim="billForm.name" class="field-input" type="text" maxlength="80" placeholder="e.g. Meralco, Rent, Internet" />
        </label>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Amount ({{ billForm.currency }})</span>
            <input v-model="billForm.amount" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" />
          </label>
          <label class="field">
            <span class="field-label">Category</span>
            <select v-model="billForm.category" class="field-select">
              <option v-for="category in EXPENSE_CATEGORIES" :key="category" :value="category">{{ category }}</option>
            </select>
          </label>
        </div>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Frequency</span>
            <select v-model="billForm.frequency" class="field-select">
              <option v-for="item in BILL_FREQUENCY_OPTIONS" :key="item.value" :value="item.value">{{ item.label }}</option>
            </select>
          </label>
          <label class="field">
            <span class="field-label">Next due date</span>
            <input v-model="billForm.next_due_date" class="field-input" type="date" />
          </label>
        </div>
        <div v-if="billForm.frequency === 'custom'" class="field-row">
          <label class="field">
            <span class="field-label">Every</span>
            <input v-model="billForm.interval_count" class="field-input" type="number" inputmode="numeric" min="1" step="1" />
          </label>
          <label class="field">
            <span class="field-label">Unit</span>
            <select v-model="billForm.interval_unit" class="field-select">
              <option value="day">Days</option>
              <option value="week">Weeks</option>
              <option value="month">Months</option>
              <option value="year">Years</option>
            </select>
          </label>
        </div>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Currency</span>
            <select v-model="billForm.currency" class="field-select">
              <option v-for="code in COMMON_CURRENCIES" :key="code" :value="code">{{ code }}</option>
            </select>
          </label>
          <label class="field">
            <span class="field-label">Amount type</span>
            <select v-model="billForm.amount_type" class="field-select">
              <option value="fixed">Fixed</option>
              <option value="variable">Variable</option>
            </select>
          </label>
        </div>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Provider (optional)</span>
            <input v-model.trim="billForm.provider" class="field-input" type="text" maxlength="80" />
          </label>
          <label class="field">
            <span class="field-label">End date (optional)</span>
            <input v-model="billForm.end_date" class="field-input" type="date" />
          </label>
        </div>
        <label class="field">
          <span class="field-label">Pay from account (optional)</span>
          <select v-model="billForm.account_id" class="field-select">
            <option value="">No linked account</option>
            <option v-for="account in accounts" :key="account.id" :value="account.id">{{ account.name }} ({{ account.currency }})</option>
          </select>
        </label>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Remind days before</span>
            <input v-model="billForm.reminder_days" class="field-input" type="number" inputmode="numeric" min="0" max="30" step="1" />
          </label>
          <label class="switch-row" style="margin-top: 18px">
            <div class="switch-copy">
              <span class="switch-title">Reminder</span>
            </div>
            <input v-model="billForm.reminder_enabled" type="checkbox" />
          </label>
        </div>
        <label class="switch-row">
          <div class="switch-copy">
            <span class="switch-title">Autopay</span>
            <span class="tiny">Just a note that this bill pays itself automatically.</span>
          </div>
          <input v-model="billForm.autopay" type="checkbox" />
        </label>
        <label class="field">
          <span class="field-label">Notes</span>
          <input v-model.trim="billForm.notes" class="field-input" type="text" maxlength="160" />
        </label>
        <p v-if="formError" class="form-error" role="alert">{{ formError }}</p>
      </form>
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="billSheetOpen = false">Cancel</button>
        <button type="button" class="btn btn-primary" :disabled="saving" @click="submitBill">{{ saving ? 'Saving…' : 'Save bill' }}</button>
      </template>
    </ClaySheet>

    <!-- Mark paid sheet -->
    <ClaySheet v-model="paySheetOpen" :title="`Mark paid · ${payBill?.name || ''}`" :subtitle="payOccurrence ? `Occurrence due ${date(payOccurrence.occurrence_date)}` : `Next due ${date(payBill?.next_due_date)}`">
      <form class="stack-sm" novalidate @submit.prevent="submitPay">
        <div class="field-row">
          <label class="field">
            <span class="field-label">Amount paid ({{ payBill?.currency }})</span>
            <input v-model="payForm.amount" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" />
          </label>
          <label class="field">
            <span class="field-label">Payment date</span>
            <input v-model="payForm.date" class="field-input" type="date" />
          </label>
        </div>
        <label class="field">
          <span class="field-label">Pay from account (optional)</span>
          <select v-model="payForm.account_id" class="field-select">
            <option value="">Just mark paid (no account expense)</option>
            <option v-for="account in payAccounts" :key="account.id" :value="account.id">{{ account.name }} · {{ money(account.current_balance_minor, account.currency) }}</option>
          </select>
          <span class="field-hint">Choose an account to automatically record the expense.</span>
        </label>
        <label class="field">
          <span class="field-label">Note (optional)</span>
          <input v-model.trim="payForm.note" class="field-input" type="text" maxlength="120" />
        </label>
        <p v-if="formError" class="form-error" role="alert">{{ formError }}</p>
      </form>
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="paySheetOpen = false">Cancel</button>
        <button type="button" class="btn btn-primary" :disabled="saving" @click="submitPay">{{ saving ? 'Saving…' : 'Mark as paid' }}</button>
      </template>
    </ClaySheet>

    <!-- History sheet -->
    <ClaySheet v-model="historySheetOpen" :title="`Bill history · ${historyBill?.name || ''}`" :subtitle="historyBill ? `Next due ${date(historyBill.next_due_date)}` : ''">
      <div class="stack-sm">
        <p class="eyebrow">Payments</p>
        <div v-if="paymentRows.length" class="stack-sm">
          <div v-for="row in paymentRows" :key="row.id" class="list-row">
            <div class="grow">
              <p class="list-title">{{ money(row.amount_minor, row.currency) }} · {{ date(row.payment_date) }}</p>
              <p class="tiny"><template v-if="row.account_name">{{ row.account_name }} · </template><template v-if="row.note">{{ row.note }}</template></p>
            </div>
            <button type="button" class="icon-btn icon-btn--sm" aria-label="Reverse payment" @click="reversePayment(row)"><RotateCcw :size="15" /></button>
          </div>
        </div>
        <p v-else class="tiny">No payments yet.</p>
        <p class="eyebrow" style="margin-top: 8px">Upcoming schedule</p>
        <div v-if="upcomingRows.length" class="stack-sm">
          <div v-for="row in upcomingRows" :key="row.id" class="list-row">
            <div class="grow">
              <p class="list-title">{{ date(row.occurrence_date) }}</p>
              <p class="tiny">{{ money(row.expected_amount_minor, row.bill_currency) }}</p>
            </div>
          </div>
        </div>
        <p v-else class="tiny">No upcoming occurrences.</p>
      </div>
    </ClaySheet>
  </q-page>
</template>

<script setup>
import { ref, reactive, computed, onMounted, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  Plus, ReceiptText, AlertTriangle, CalendarClock, CalendarDays, Check, Pause, History,
  Pencil, Archive, Trash2, RotateCcw
} from 'lucide-vue-next'
import PageHeader from 'src/components/PageHeader.vue'
import ClayCard from 'src/components/ClayCard.vue'
import ClaySheet from 'src/components/ClaySheet.vue'
import StatTile from 'src/components/StatTile.vue'
import EmptyState from 'src/components/EmptyState.vue'
import { useUiStore } from 'src/stores/ui'
import { useFinanceFormat, COMMON_CURRENCIES } from 'src/composables/useFinanceFormat'
import { todayISO } from 'src/utils/dates'
import { currencyFactor, monthlyEquivalentMinor, normalizeCurrency } from 'src/utils/money'
import { EXPENSE_CATEGORIES } from 'src/utils/budgetCategories'
import { listAccounts, convertMinor, reportingCurrency } from 'src/services/AccountService'
import {
  BILL_FREQUENCY_OPTIONS, listBills, getBillDashboard, getBillSuggestions, saveBill, toggleBillActive,
  deleteBill, archiveBill, markBillPaid, voidBillPayment, listBillPayments, listBillOccurrences,
  createBillFromSuggestion
} from 'src/services/RecurringBillService'

const router = useRouter()
const ui = useUiStore()
const { money, date } = useFinanceFormat()
const today = todayISO()
const currency = reportingCurrency()

const loading = ref(true)
const loaded = ref(false)
const saving = ref(false)
const formError = ref('')
const bills = ref([])
const accounts = ref([])
const suggestions = ref([])
const dashboard = ref({ bills: [], occurrences: [], dueToday: [], overdue: [], upcoming: [], paid: [], monthlyEstimateMinor: 0 })
const monthlyConverted = ref(0)

const dueSoonOccurrences = computed(() => {
  const rows = [...dashboard.value.overdue, ...dashboard.value.dueToday]
  return rows.slice(0, 8)
})

function billById(id) {
  return bills.value.find(item => Number(item.id) === Number(id)) || null
}

function goBack() { router.push('/finance') }
function titleCase(value) { return String(value || '').charAt(0).toUpperCase() + String(value || '').slice(1) }
function frequencyLabel(bill) {
  if (bill.frequency === 'custom') return `Every ${bill.interval_count} ${bill.interval_unit}${bill.interval_count > 1 ? 's' : ''}`
  return titleCase(bill.frequency)
}
function major(minor, cur) { return String(Number(minor || 0) / currencyFactor(cur)) }

const billSheetOpen = ref(false)
const editingBill = ref(null)
const billForm = reactive({
  name: '', category: 'Bills', amount: '', currency, provider: '', frequency: 'monthly',
  interval_count: 1, interval_unit: 'month', next_due_date: today, end_date: '', account_id: '',
  autopay: false, reminder_days: 3, reminder_enabled: true, amount_type: 'fixed', notes: ''
})

const paySheetOpen = ref(false)
const payBill = ref(null)
const payOccurrence = ref(null)
const payForm = reactive({ amount: '', date: today, account_id: '', note: '' })
const payAccounts = computed(() => accounts.value.filter(account => !payBill.value || account.currency === payBill.value.currency))

const historySheetOpen = ref(false)
const historyBill = ref(null)
const paymentRows = ref([])
const upcomingRows = ref([])

async function load({ silent = false } = {}) {
  if (!silent) loading.value = true
  try {
    const [billRows, dashboardRow, suggestionRows, accountRows] = await Promise.all([
      listBills({ includeArchived: true }),
      getBillDashboard(today),
      getBillSuggestions(today),
      listAccounts({ includeArchived: false })
    ])
    bills.value = billRows
    dashboard.value = dashboardRow
    suggestions.value = suggestionRows
    accounts.value = accountRows
    let converted = 0
    for (const bill of dashboardRow.bills) {
      if (Number(bill.active) !== 1 || Number(bill.archived) === 1) continue
      const monthly = monthlyEquivalentMinor(bill.amount_minor, bill.frequency, bill.interval_count, bill.interval_unit)
      const result = await convertMinor(monthly, normalizeCurrency(bill.currency || currency), currency, today)
      if (!result.missingRate) converted += result.amount_minor
    }
    monthlyConverted.value = converted
    loaded.value = true
  } catch (error) {
    console.error('[Dawn Planner] Bills load failed:', error)
    if (!silent) ui.notify(error?.message || 'Bills could not be loaded.', 'error')
  } finally {
    if (!silent) loading.value = false
  }
}

function openBillSheet(bill = null) {
  editingBill.value = bill
  formError.value = ''
  if (bill) {
    Object.assign(billForm, {
      name: bill.name || '', category: bill.category || 'Bills',
      amount: major(bill.amount_minor, bill.currency), currency: bill.currency || currency,
      provider: bill.provider || '', frequency: bill.frequency || 'monthly',
      interval_count: bill.interval_count || 1, interval_unit: bill.interval_unit || 'month',
      next_due_date: bill.next_due_date || today, end_date: bill.end_date || '',
      account_id: bill.account_id ?? '', autopay: Number(bill.autopay) === 1,
      reminder_days: bill.reminder_days ?? 0, reminder_enabled: Number(bill.reminder_enabled) !== 0,
      amount_type: bill.amount_type || 'fixed', notes: bill.notes || ''
    })
  } else {
    Object.assign(billForm, {
      name: '', category: 'Bills', amount: '', currency, provider: '', frequency: 'monthly',
      interval_count: 1, interval_unit: 'month', next_due_date: today, end_date: '', account_id: '',
      autopay: false, reminder_days: 3, reminder_enabled: true, amount_type: 'fixed', notes: ''
    })
  }
  billSheetOpen.value = true
}

async function submitBill() {
  formError.value = ''
  saving.value = true
  try {
    await saveBill({
      name: billForm.name, category: billForm.category, amount: billForm.amount, currency: billForm.currency,
      provider: billForm.provider, frequency: billForm.frequency, interval_count: billForm.interval_count,
      interval_unit: billForm.interval_unit, next_due_date: billForm.next_due_date,
      due_date: editingBill.value?.due_date || billForm.next_due_date, end_date: billForm.end_date || null,
      account_id: billForm.account_id || null, autopay: billForm.autopay,
      reminder_days: billForm.reminder_days, reminder_enabled: billForm.reminder_enabled,
      amount_type: billForm.amount_type, notes: billForm.notes
    }, { id: editingBill.value?.id ?? null })
    billSheetOpen.value = false
    await load({ silent: true })
  } catch (error) {
    formError.value = error?.message || 'Could not save the bill.'
  } finally {
    saving.value = false
  }
}

async function toggleActive(bill) {
  try {
    await toggleBillActive(bill.id)
    await load({ silent: true })
  } catch (error) {
    ui.notify(error?.message || 'Could not update the bill.', 'error')
  }
}

async function toggleArchive(bill) {
  try {
    await archiveBill(bill.id, Number(bill.archived) !== 1)
    await load({ silent: true })
  } catch (error) {
    ui.notify(error?.message || 'Could not update the bill.', 'error')
  }
}

async function removeBill(bill) {
  try {
    await deleteBill(bill.id)
    await load({ silent: true })
  } catch (error) {
    ui.notify(error?.message || 'Could not delete the bill.', 'error')
  }
}

async function addSuggestion(candidate) {
  try {
    await createBillFromSuggestion(candidate)
    await load({ silent: true })
  } catch (error) {
    ui.notify(error?.message || 'Could not add the suggested bill.', 'error')
  }
}

function openPaySheet(bill, occurrence = null) {
  if (!bill) return
  formError.value = ''
  payBill.value = bill
  payOccurrence.value = occurrence
  Object.assign(payForm, {
    amount: major(occurrence?.expected_amount_minor ?? bill.amount_minor, bill.currency),
    date: today, account_id: occurrence?.default_account_id ?? bill.account_id ?? '', note: ''
  })
  paySheetOpen.value = true
}

async function submitPay() {
  formError.value = ''
  saving.value = true
  try {
    await markBillPaid(payBill.value.id, {
      amount: payForm.amount,
      date: payForm.date,
      occurrence_date: payOccurrence.value?.occurrence_date || payBill.value.next_due_date,
      account_id: payForm.account_id || null,
      note: payForm.note
    })
    paySheetOpen.value = false
    await load({ silent: true })
  } catch (error) {
    formError.value = error?.message || 'Could not mark the bill as paid.'
  } finally {
    saving.value = false
  }
}

async function openHistory(bill) {
  historyBill.value = bill
  historySheetOpen.value = true
  await refreshHistory()
}

async function refreshHistory() {
  if (!historyBill.value) return
  try {
    const [payments, upcoming] = await Promise.all([
      listBillPayments(historyBill.value.id),
      listBillOccurrences({ billId: historyBill.value.id, from: today, status: 'upcoming', limit: 12 })
    ])
    paymentRows.value = payments
    upcomingRows.value = upcoming
    const fresh = billById(historyBill.value.id)
    if (fresh) historyBill.value = fresh
  } catch (error) {
    ui.notify(error?.message || 'Could not load bill history.', 'error')
  }
}

async function reversePayment(row) {
  try {
    await voidBillPayment(row.id)
    await refreshHistory()
    await load({ silent: true })
  } catch (error) {
    ui.notify(error?.message || 'Could not reverse the payment.', 'error')
  }
}

watch(() => ui.tick, () => load({ silent: true }))
onMounted(() => load())
</script>

<style scoped>
.page-loading { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 36px 16px; }
.stat-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; }
.list-row { display: flex; align-items: center; gap: 10px; padding: 9px 2px; }
.stack-sm .list-row + .list-row { border-top: 1px solid var(--border-soft); }
.right-align { text-align: right; }
.is-dim { opacity: 0.62; }
.danger-link { color: var(--negative); }
.chip { display: inline-flex; align-items: center; gap: 4px; }
</style>
