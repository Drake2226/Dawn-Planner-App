<template>
  <q-page class="page page--with-fab">
    <PageHeader title="Finance" subtitle="Track income, expenses, budgets and savings.">
      <template #actions>
        <button type="button" class="icon-btn icon-btn--primary" aria-label="Add transaction" @click="openTransaction()">
          <Plus :size="21" />
        </button>
      </template>
    </PageHeader>

    <SegmentedControl v-model="activeTab" :options="tabOptions" aria-label="Finance tabs" style="margin-bottom: 14px" />

    <div class="month-nav" style="margin-bottom: 14px">
      <button type="button" class="icon-btn icon-btn--sm" aria-label="Previous month" @click="shiftMonth(-1)">
        <ChevronLeft :size="18" />
      </button>
      <div class="grow center">
        <p class="cal-period-label">{{ monthLabel }}</p>
      </div>
      <button type="button" class="icon-btn icon-btn--sm" aria-label="Next month" @click="shiftMonth(1)">
        <ChevronRight :size="18" />
      </button>
    </div>

    <div v-if="loading" class="page-loading">
      <div class="boot-spinner"></div>
      <p class="tiny">Loading finance data…</p>
    </div>

    <template v-else>
      <!-- OVERVIEW -->
      <template v-if="activeTab === 'Overview'">
        <div class="overview-grid">
          <ClayCard padding="md">
            <p class="eyebrow">Balance</p>
            <p class="hero-number" :style="{ color: summary.balance >= 0 ? 'var(--mint-strong)' : 'var(--warning)' }">{{ money(summary.balance) }}</p>
            <p class="tiny">{{ summary.balance >= 0 ? 'You are in the green' : 'Expenses exceed income' }}</p>
            <ProgressBar :value="summary.budgetUsedPercent" :height="8" color="var(--lavender)" style="margin-top: 10px" />
            <p class="tiny" style="margin-top: 6px">
              Budget used: {{ Math.round(summary.budgetUsedPercent) }}% · Remaining {{ money(summary.remainingBudget) }}
            </p>
          </ClayCard>

          <div class="stat-grid">
            <StatTile label="Income" :value="money(summary.income)" tone="mint" />
            <StatTile label="Expenses" :value="money(summary.expenses)" tone="rose" />
            <StatTile label="Savings rate" :value="`${Math.round(summary.savingsRate)}%`" tone="sky" />
            <StatTile label="Budget" :value="money(summary.budget)" tone="butter" />
          </div>

          <ClayCard padding="md">
            <div class="row-between" style="margin-bottom: 8px">
              <h2 class="section-title">Spending breakdown</h2>
              <button type="button" class="text-link" @click="activeTab = 'Transactions'">View transactions</button>
            </div>
            <ClayChart v-if="breakdown.length" type="doughnut" :data="breakdownChartData" height="220" aria-label="Expense breakdown chart" />
            <EmptyState v-else :icon="PieChart" title="No spending yet" text="Record an expense to see where your money goes." />
          </ClayCard>

          <ClayCard padding="md">
            <div class="row-between" style="margin-bottom: 8px">
              <h2 class="section-title">Savings goals</h2>
              <button type="button" class="text-link" @click="activeTab = 'Savings'">Manage</button>
            </div>
            <div v-if="savingsGoals.length" class="stack-sm">
              <div v-for="goal in savingsGoals.slice(0, 4)" :key="goal.id" class="savings-row">
                <div class="grow">
                  <p class="list-title">{{ goal.title }}</p>
                  <p class="tiny">{{ money(goal.current_amount) }} of {{ money(goal.target_amount) }}</p>
                  <ProgressBar :value="goalPercent(goal)" :height="6" color="var(--mint)" style="margin-top: 6px" />
                </div>
                <span class="badge">{{ Math.round(goalPercent(goal)) }}%</span>
              </div>
            </div>
            <EmptyState v-else :icon="PiggyBank" title="No savings goals" text="Add a goal to start tracking." action-label="Add goal" @action="openSavingsSheet()" />
          </ClayCard>

          <ClayCard v-if="recurring.length" padding="md">
            <h2 class="section-title" style="margin-bottom: 8px">Recurring transactions</h2>
            <div class="stack-sm">
              <div v-for="tx in recurring" :key="tx.id" class="recurring-row">
                <div class="grow">
                  <p class="list-title">{{ tx.category }}</p>
                  <p class="tiny">{{ money(tx.amount) }} · next {{ money(tx.next_date) ? fmtShortDate(tx.next_date) : '' }}</p>
                </div>
                <button type="button" class="icon-btn icon-btn--sm" aria-label="Edit recurring transaction" @click="openTransaction(tx)">
                  <Pencil :size="16" />
                </button>
              </div>
            </div>
          </ClayCard>
        </div>
      </template>

      <!-- INSIGHTS -->
      <template v-if="activeTab === 'Insights'">
        <BudgetInsights :month="selectedMonth" />
      </template>

      <!-- TRANSACTIONS -->
      <template v-if="activeTab === 'Transactions'">
        <div class="transactions-section">
          <div class="chip-row wrap" style="margin-bottom: 10px">
            <button type="button" class="chip" :class="{ 'chip--active': transactionFilter === 'all' }" @click="transactionFilter = 'all'">All</button>
            <button type="button" class="chip" :class="{ 'chip--active': transactionFilter === 'income' }" @click="transactionFilter = 'income'">Income</button>
            <button type="button" class="chip" :class="{ 'chip--active': transactionFilter === 'expense' }" @click="transactionFilter = 'expense'">Expense</button>
            <label class="field grow" style="margin: 0">
              <span class="sr-only">Search transactions</span>
              <input v-model="searchTerm" class="field-input" type="search" placeholder="Search note or category…" />
            </label>
          </div>

          <div v-if="filteredTransactions.length" class="stack">
            <ClayCard v-for="tx in filteredTransactions" :key="tx.id" padding="sm">
              <div class="row-between">
                <div class="grow">
                  <p class="list-title">{{ money(tx.amount) }}</p>
                  <p class="list-sub">{{ tx.category }} · {{ fmtShortDate(tx.transaction_date) }}</p>
                  <p v-if="tx.note" class="tiny">{{ tx.note }}</p>
                </div>
                <div class="row" style="gap: 6px">
                  <button type="button" class="icon-btn icon-btn--sm" aria-label="Edit transaction" @click="openTransaction(tx)">
                    <Pencil :size="16" />
                  </button>
                  <button type="button" class="icon-btn icon-btn--sm" aria-label="Delete transaction" @click="deleteTransaction(tx.id)">
                    <Trash2 :size="16" />
                  </button>
                </div>
              </div>
            </ClayCard>
          </div>
          <EmptyState v-else :icon="ReceiptText" title="No transactions" text="Nothing matches in this month." action-label="Add transaction" @action="openTransaction()" />
        </div>
      </template>

      <!-- BUDGETS -->
      <template v-if="activeTab === 'Budgets'">
        <div class="budgets-section">
          <ClayCard padding="md">
            <div class="row-between" style="margin-bottom: 10px">
              <h2 class="section-title">Monthly budgets</h2>
              <button type="button" class="btn btn-soft btn-sm" @click="openBudgetSheet()">Add budget</button>
            </div>
            <div v-if="budgetRows.length" class="stack-sm">
              <div v-for="budget in budgetRows" :key="budget.category" class="budget-row">
                <div class="row-between" style="margin-bottom: 4px">
                  <p class="list-title">{{ budget.category }}</p>
                  <span class="tiny">{{ Math.round(budget.usedPercent) }}%</span>
                </div>
                <ProgressBar :value="budget.usedPercent" :height="8" color="var(--lavender)" />
                <p class="tiny" style="margin-top: 4px">
                  {{ money(budget.spent) }} of {{ money(budget.amount) }} · Remaining {{ money(budget.remaining) }}
                </p>
                <div class="row" style="gap: 6px; margin-top: 6px">
                  <button type="button" class="text-link tiny" @click="openBudgetSheet(budget)">Edit</button>
                  <button type="button" class="text-link tiny" style="color: var(--warning)" @click="deleteBudget(budget.category)">Remove</button>
                </div>
              </div>
            </div>
            <EmptyState v-else :icon="Wallet" title="No budgets yet" text="Add a monthly budget to track spending." action-label="Add budget" @action="openBudgetSheet()" />
          </ClayCard>
        </div>
      </template>

      <!-- SAVINGS -->
      <template v-if="activeTab === 'Savings'">
        <div class="savings-section">
          <div v-if="savingsGoals.length" class="stack">
            <ClayCard v-for="goal in savingsGoals" :key="goal.id" padding="md">
              <div class="row-between" style="margin-bottom: 8px">
                <div class="grow">
                  <p class="eyebrow">{{ goal.title }}</p>
                  <p class="list-title">{{ money(goal.current_amount) }} of {{ money(goal.target_amount) }}</p>
                  <p class="tiny" v-if="goal.target_date">Target {{ fmtShortDate(goal.target_date) }}</p>
                </div>
                <ProgressRing :value="goalPercent(goal)" :size="68" :stroke="7" color="var(--clay)" aria-label="Savings goal progress" />
              </div>
              <ProgressBar :value="goalPercent(goal)" :height="8" color="var(--mint)" />
              <div class="row" style="gap: 8px; margin-top: 10px">
                <button type="button" class="btn btn-soft btn-sm" @click="addToSavings(goal.id, 100)">+100</button>
                <button type="button" class="btn btn-soft btn-sm" @click="addToSavings(goal.id, 500)">+500</button>
                <button type="button" class="btn btn-ghost btn-sm" @click="openSavingsSheet(goal)">Edit</button>
                <button type="button" class="btn btn-danger btn-sm" @click="deleteSavingsGoal(goal.id)">Delete</button>
              </div>
            </ClayCard>
          </div>
          <ClayCard v-else padding="lg">
            <EmptyState :icon="PiggyBank" title="No savings goals" text="Add a savings goal to start tracking." action-label="Add goal" @action="openSavingsSheet()" />
          </ClayCard>

          <button type="button" class="btn btn-soft btn-block" style="margin-top: 12px" @click="openSavingsSheet()">
            Add savings goal
          </button>
        </div>
      </template>
    </template>

    <!-- Transaction editor -->
    <TransactionSheet v-model="transactionSheetOpen" :transaction="editingTransaction" @saved="onTransactionSaved" />

    <!-- Budget sheet -->
    <ClaySheet v-model="budgetSheetOpen" title="Budget" subtitle="Set a monthly limit for a category.">
      <div class="stack-sm">
        <label class="field">
          <span class="field-label">Category</span>
          <select v-model="budgetForm.category" class="field-select">
            <option v-for="category in budgetCategories" :key="category" :value="category">{{ category }}</option>
          </select>
        </label>
        <label class="field">
          <span class="field-label">Amount</span>
          <input v-model.number="budgetForm.amount" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" />
        </label>
      </div>
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="budgetSheetOpen = false">Cancel</button>
        <button type="button" class="btn btn-primary" :disabled="budgetSaving" @click="saveBudgetSheet()">
          {{ budgetSaving ? 'Saving…' : 'Save budget' }}
        </button>
      </template>
    </ClaySheet>

    <!-- Savings goal sheet -->
    <ClaySheet v-model="savingsSheetOpen" :title="editingSavingsGoal ? 'Edit savings goal' : 'New savings goal'" subtitle="Every peso saved is a quiet win.">
      <div class="stack-sm">
        <label class="field">
          <span class="field-label">Title</span>
          <input v-model.trim="savingsForm.title" class="field-input" type="text" maxlength="120" />
        </label>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Target amount</span>
            <input v-model.number="savingsForm.target_amount" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" />
          </label>
          <label class="field">
            <span class="field-label">Already saved</span>
            <input v-model.number="savingsForm.current_amount" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" />
          </label>
        </div>
        <label class="field">
          <span class="field-label">Target date</span>
          <input v-model="savingsForm.target_date" class="field-input" type="date" />
        </label>
        <label class="field">
          <span class="field-label">Note</span>
          <input v-model.trim="savingsForm.note" class="field-input" type="text" maxlength="160" />
        </label>
      </div>
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="savingsSheetOpen = false">Cancel</button>
        <button type="button" class="btn btn-primary" :disabled="savingsSaving" @click="saveSavingsSheet()">
          {{ savingsSaving ? 'Saving…' : 'Save goal' }}
        </button>
      </template>
    </ClaySheet>
  </q-page>
</template>

<script setup>
import { ref, reactive, computed, onMounted, watch } from 'vue'
import {
  Plus, ChevronLeft, ChevronRight, PieChart, PiggyBank, Pencil, Trash2, ReceiptText, Wallet, RefreshCw
} from 'lucide-vue-next'
import PageHeader from 'src/components/PageHeader.vue'
import SegmentedControl from 'src/components/SegmentedControl.vue'
import ClayCard from 'src/components/ClayCard.vue'
import ClaySheet from 'src/components/ClaySheet.vue'
import ClayChart from 'src/components/ClayChart.vue'
import StatTile from 'src/components/StatTile.vue'
import EmptyState from 'src/components/EmptyState.vue'
import ProgressBar from 'src/components/ProgressBar.vue'
import ProgressRing from 'src/components/ProgressRing.vue'
import TransactionSheet from 'src/components/TransactionSheet.vue'
import BudgetInsights from 'src/components/BudgetInsights.vue'
import { useUiStore } from 'src/stores/ui'
import { useSettingsStore } from 'src/stores/settings'
import { useFormat } from 'src/composables/useFormat'
import { todayISO, shiftMonth as shiftMonthUtil } from 'src/utils/dates'
import { formatShortDate as fmtShortDate } from 'src/utils/dates'
import { getMonthFinance } from 'src/services/FinanceService'
import { saveTransaction, deleteTransactionById } from 'src/services/FinanceService'
import { saveBudget, deleteBudgetById } from 'src/services/FinanceService'
import { saveSavingsGoal, deleteSavingsGoalById, addToSavings as addToSavingsAmount } from 'src/services/FinanceService'
import { listCategories } from 'src/database/repositories/categoryRepository'

const ui = useUiStore()
const settings = useSettingsStore()
const { money } = useFormat()

const tabOptions = ['Overview', 'Insights', 'Transactions', 'Budgets', 'Savings']
const activeTab = ref('Overview')
const selectedMonth = ref(todayISO().slice(0, 7))
const loading = ref(true)
const summary = ref({ income: 0, expenses: 0, balance: 0, budget: 0, remainingBudget: 0, budgetUsedPercent: 0, savingsRate: 0 })
const transactions = ref([])
const budgetRows = ref([])
const breakdown = ref([])
const savingsGoals = ref([])
const recurring = ref([])

const transactionFilter = ref('all')
const searchTerm = ref('')
const transactionSheetOpen = ref(false)
const editingTransaction = ref(null)

const budgetSheetOpen = ref(false)
const budgetSaving = ref(false)
const budgetForm = reactive({ category: 'Food', amount: 0 })
const budgetCategories = ref(['Overall', 'Food', 'Transport', 'Bills', 'Shopping', 'Health', 'Fun', 'Education', 'Other'])

const savingsSheetOpen = ref(false)
const savingsSaving = ref(false)
const editingSavingsGoal = ref(null)
const savingsForm = reactive({ title: '', target_amount: 0, current_amount: 0, target_date: '', note: '' })

const filteredTransactions = computed(() => {
  let list = transactions.value
  if (transactionFilter.value !== 'all') list = list.filter(tx => tx.type === transactionFilter.value)
  if (searchTerm.value.trim()) {
    const term = searchTerm.value.trim().toLowerCase()
    list = list.filter(tx => String(tx.note || '').toLowerCase().includes(term) || String(tx.category || '').toLowerCase().includes(term))
  }
  return list
})

const breakdownChartData = computed(() => ({
  labels: breakdown.value.map(item => item.category),
  datasets: [{ data: breakdown.value.map(item => item.amount), backgroundColor: ['#FFC9B5', '#DCD2FF', '#C9EBD9', '#C9E1FA', '#FFE8A8', '#F5C9D9'] }]
}))

const monthLabel = computed(() => {
  const [year, month] = selectedMonth.value.split('-').map(Number)
  return new Date(year, month - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
})

function shiftMonth(amount) {
  const [year, month] = selectedMonth.value.split('-').map(Number)
  const d = new Date(year, month - 1 + amount, 1)
  selectedMonth.value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

function goalPercent(goal) {
  const target = Number(goal.target_amount) || 0
  const current = Number(goal.current_amount) || 0
  return target > 0 ? Math.min(Math.round((current / target) * 100), 100) : 0
}

async function loadMonth({ silent = false } = {}) {
  if (!silent) loading.value = true
  try {
    const data = await getMonthFinance(selectedMonth.value)
    transactions.value = data.transactions
    budgetRows.value = data.budgetRows
    summary.value = data.summary
    breakdown.value = data.breakdown
    savingsGoals.value = data.savingsGoals
    recurring.value = data.transactions.filter(tx => Number(tx.is_recurring) === 1 && tx.next_date)
    try {
      const expenseCategories = await listCategories('finance_expense')
      budgetCategories.value = ['Overall', ...new Set(expenseCategories.map(c => c.name))]
    } catch {
      // keep defaults
    }
  } catch (err) {
    console.error('[Dawn Planner] Finance load failed:', err)
    if (!silent) ui.notify(err?.message || 'Finance data could not be loaded.', 'error')
  } finally {
    if (!silent) loading.value = false
  }
}

function openTransaction(tx = null) {
  editingTransaction.value = tx
  transactionSheetOpen.value = true
}

async function onTransactionSaved() {
  transactionSheetOpen.value = false
  await loadMonth({ silent: true })
}

async function deleteTransaction(id) {
  try {
    await deleteTransactionById(id)
    ui.notify('Transaction deleted', 'info')
    await loadMonth({ silent: true })
  } catch (err) {
    ui.notify(err?.message || 'Could not delete transaction.', 'error')
  }
}

function openBudgetSheet(budget = null) {
  if (budget) {
    budgetForm.category = budget.category
    budgetForm.amount = Number(budget.amount) || 0
  } else {
    budgetForm.category = budgetCategories.value[1] || 'Food'
    budgetForm.amount = 0
  }
  budgetSheetOpen.value = true
}

async function saveBudgetSheet() {
  budgetSaving.value = true
  try {
    await saveBudget(budgetForm.category, selectedMonth.value, budgetForm.amount)
    budgetSheetOpen.value = false
    await loadMonth({ silent: true })
  } catch (err) {
    ui.notify(err?.message || 'Could not save budget.', 'error')
  } finally {
    budgetSaving.value = false
  }
}

async function deleteBudget(category) {
  const budget = budgetRows.value.find(item => item.category === category)
  if (!budget?.id) return
  try {
    await deleteBudgetById(budget.id)
    ui.notify('Budget removed', 'info')
    await loadMonth({ silent: true })
  } catch (err) {
    ui.notify(err?.message || 'Could not remove budget.', 'error')
  }
}

function openSavingsSheet(goal = null) {
  editingSavingsGoal.value = goal
  if (goal) {
    Object.assign(savingsForm, {
      title: goal.title || '',
      target_amount: Number(goal.target_amount) || 0,
      current_amount: Number(goal.current_amount) || 0,
      target_date: goal.target_date || '',
      note: goal.note || ''
    })
  } else {
    Object.assign(savingsForm, { title: '', target_amount: 0, current_amount: 0, target_date: '', note: '' })
  }
  savingsSheetOpen.value = true
}

async function saveSavingsSheet() {
  savingsSaving.value = true
  try {
    await saveSavingsGoal(
      {
        title: savingsForm.title,
        target_amount: savingsForm.target_amount,
        current_amount: savingsForm.current_amount,
        target_date: savingsForm.target_date || null,
        note: savingsForm.note
      },
      { id: editingSavingsGoal.value?.id ?? null }
    )
    savingsSheetOpen.value = false
    await loadMonth({ silent: true })
  } catch (err) {
    ui.notify(err?.message || 'Could not save savings goal.', 'error')
  } finally {
    savingsSaving.value = false
  }
}

async function deleteSavingsGoal(id) {
  try {
    await deleteSavingsGoalById(id)
    ui.notify('Savings goal deleted', 'info')
    await loadMonth({ silent: true })
  } catch (err) {
    ui.notify(err?.message || 'Could not delete savings goal.', 'error')
  }
}

async function addToSavings(id, delta) {
  try {
    await addToSavingsAmount(id, delta)
    ui.notify(`Added ${money(delta)}`, 'success')
    await loadMonth({ silent: true })
  } catch (err) {
    ui.notify(err?.message || 'Could not add to savings.', 'error')
  }
}

watch(selectedMonth, () => loadMonth())
watch(() => ui.tick, () => loadMonth({ silent: true }))

onMounted(() => loadMonth())
</script>

<style scoped>
.month-nav {
  display: flex;
  align-items: center;
  gap: 8px;
}

.cal-period-label {
  font-size: 0.92rem;
  font-weight: 800;
  line-height: 1.25;
}

.overview-grid {
  display: grid;
  gap: 14px;
}

.hero-number {
  font-size: 2.2rem;
  font-weight: 800;
  line-height: 1.05;
  margin: 4px 0 2px;
}

.stat-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 10px;
}

.savings-row,
.recurring-row,
.budget-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.transactions-section,
.budgets-section,
.savings-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.chip-row {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.chip {
  font-size: 0.76rem;
  padding: 6px 12px;
  border-radius: 20px;
  background: var(--surface-muted);
  color: var(--text);
  box-shadow: var(--clay-inset);
  cursor: pointer;
  transition: background 0.15s ease;
}

.chip--active {
  background: var(--clay);
  color: var(--tone-ink);
}

.page-loading {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 36px 16px;
}

.center {
  text-align: center;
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
