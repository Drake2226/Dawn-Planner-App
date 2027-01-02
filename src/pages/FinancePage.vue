<template>
  <q-page class="page page--with-fab">
    <PageHeader title="Finance" subtitle="Track income, expenses, budgets and savings.">
      <template #actions>
        <button type="button" class="icon-btn icon-btn--primary" aria-label="Add transaction" @click="openTransaction()">
          <Plus :size="21" />
        </button>
      </template>
    </PageHeader>

    <SegmentedControl v-model="activeTab" :options="tabOptions" aria-label="Finance sections" class="finance-tabs" />

    <div v-if="showMonthNav" class="month-nav">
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
      <div v-if="activeTab === 'Overview'" class="overview-layout">
        <div class="overview-main">
          <ClayCard padding="md" class="balance-card">
            <div class="balance-card__head">
              <div class="grow">
                <p class="eyebrow">Monthly balance</p>
                <p class="hero-number" :class="summary.balance >= 0 ? 'positive' : 'negative'">{{ money(summary.balance) }}</p>
                <p class="tiny">{{ summary.balance >= 0 ? 'You are in the green this month' : 'Expenses exceed income this month' }}</p>
              </div>
              <ProgressRing
                :value="summary.budgetUsedPercent"
                :size="78"
                :stroke="8"
                color="var(--lavender)"
                aria-label="Budget used"
              />
            </div>
            <div class="balance-card__budget">
              <div class="row-between">
                <span class="tiny strong">Budget used</span>
                <span class="tiny">{{ money(summary.budget) }}</span>
              </div>
              <ProgressBar :value="summary.budgetUsedPercent" :height="8" color="var(--lavender)" />
              <p class="tiny">Remaining {{ money(summary.remainingBudget) }}</p>
            </div>
          </ClayCard>

          <div class="stat-grid">
            <StatTile label="Income" :value="money(summary.income)" tone="mint" />
            <StatTile label="Expenses" :value="money(summary.expenses)" tone="rose" />
            <StatTile label="Savings rate" :value="`${Math.round(summary.savingsRate)}%`" tone="sky" />
            <StatTile label="Budget" :value="money(summary.budget)" tone="butter" />
          </div>

          <div class="chip-row">
            <button type="button" class="chip" @click="openSimulator('affordability')">
              <Calculator :size="14" /> Check affordability
            </button>
          </div>
        </div>

        <ClayCard padding="md" class="overview-chart">
          <div class="row-between chart-head">
            <div>
              <p class="eyebrow">This month</p>
              <h2 class="section-title">Spending breakdown</h2>
            </div>
            <button type="button" class="text-link" @click="activeTab = 'Transactions'">
              Transactions <ChevronRight :size="14" />
            </button>
          </div>
          <ClayChart
            v-if="breakdown.length"
            type="doughnut"
            :data="breakdownChartData"
            :height="220"
            aria-label="Expense breakdown chart"
          />
          <EmptyState
            v-else
            :icon="PieChart"
            title="No spending yet"
            text="Record an expense to see where your money goes."
          />
        </ClayCard>

        <ClayCard padding="md" class="overview-tools">
          <div class="row-between tools-head">
            <div>
              <p class="eyebrow">Toolbox</p>
              <h2 class="section-title">Manage your money</h2>
            </div>
            <span class="tiny">On this device</span>
          </div>
          <div class="tool-groups">
            <section
              v-for="group in moneyToolGroups"
              :key="group.id"
              class="tool-group"
              :aria-labelledby="`tool-group-${group.id}`"
            >
              <p :id="`tool-group-${group.id}`" class="tool-group__label">{{ group.title }}</p>
              <div class="tool-grid">
                <button
                  v-for="tool in group.tools"
                  :key="tool.path"
                  type="button"
                  class="tool-btn"
                  :aria-label="`Open ${tool.name}`"
                  @click="router.push(tool.path === '/finance/shopping' ? { path: tool.path, query: { from: 'finance' } } : tool.path)"
                >
                  <span class="icon-bubble icon-bubble--sm" :class="`tone-${tool.tone}`">
                    <component :is="tool.icon" :size="18" />
                  </span>
                  <span class="tool-name">{{ tool.shortName }}</span>
                </button>
              </div>
            </section>
          </div>
        </ClayCard>
      </div>

      <!-- TRANSACTIONS -->
      <section v-else-if="activeTab === 'Transactions'" class="tab-section">
        <div class="view-head">
          <div>
            <p class="eyebrow">{{ monthLabel }}</p>
            <h2 class="section-title">Transactions</h2>
          </div>
          <span class="badge">{{ filteredTransactions.length }}</span>
        </div>

        <div class="filter-panel">
          <div class="filter-chips" role="group" aria-label="Filter transactions by type">
            <button
              type="button"
              class="chip"
              :class="{ 'chip--active': transactionFilter === 'all' }"
              :aria-pressed="transactionFilter === 'all'"
              @click="transactionFilter = 'all'"
            >All</button>
            <button
              type="button"
              class="chip"
              :class="{ 'chip--active': transactionFilter === 'income' }"
              :aria-pressed="transactionFilter === 'income'"
              @click="transactionFilter = 'income'"
            >Income</button>
            <button
              type="button"
              class="chip"
              :class="{ 'chip--active': transactionFilter === 'expense' }"
              :aria-pressed="transactionFilter === 'expense'"
              @click="transactionFilter = 'expense'"
            >Expense</button>
          </div>
          <label class="search-box">
            <span class="sr-only">Search transactions</span>
            <Search :size="17" class="search-box__icon" aria-hidden="true" />
            <input
              v-model="searchTerm"
              class="field-input search-box__input"
              type="search"
              placeholder="Search note or category…"
            />
          </label>
        </div>

        <div v-if="filteredTransactions.length" class="stack-sm">
          <ClayCard v-for="tx in filteredTransactions" :key="tx.id" padding="sm" class="tx-card">
            <div class="row-between tx-row">
              <div class="grow">
                <p class="list-title">{{ money(tx.amount) }}</p>
                <p class="list-sub">{{ tx.category }} · {{ fmtShortDate(tx.transaction_date) }}</p>
                <p v-if="tx.note" class="tiny">{{ tx.note }}</p>
              </div>
              <div class="tx-actions">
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
        <ClayCard v-else padding="lg">
          <EmptyState
            :icon="ReceiptText"
            title="No transactions"
            text="Nothing matches in this month."
            action-label="Add transaction"
            @action="openTransaction()"
          />
        </ClayCard>
      </section>

      <!-- BUDGETS -->
      <section v-else-if="activeTab === 'Budgets'" class="tab-section">
        <div class="view-head">
          <div>
            <p class="eyebrow">{{ monthLabel }}</p>
            <h2 class="section-title">Monthly budgets</h2>
          </div>
          <button type="button" class="btn btn-soft btn-sm" @click="openBudgetSheet()">
            <Plus :size="15" /> Add budget
          </button>
        </div>
        <div class="chip-row">
          <button type="button" class="chip" @click="openSimulator('monthly_budget')">
            <Calculator :size="14" /> Monthly budget simulator
          </button>
        </div>

        <div v-if="budgetRows.length" class="stack-sm">
          <ClayCard v-for="budget in budgetRows" :key="budget.category" padding="sm" class="budget-card">
            <div class="row-between budget-card__head">
              <div class="grow">
                <p class="list-title">{{ budget.category }}</p>
                <p class="tiny">{{ money(budget.spent) }} of {{ money(budget.amount) }}</p>
              </div>
              <span class="budget-percent">{{ Math.round(budget.usedPercent) }}%</span>
            </div>
            <ProgressBar :value="budget.usedPercent" :height="8" color="var(--lavender)" />
            <div class="row-between budget-card__foot">
              <span class="tiny">Remaining {{ money(budget.remaining) }}</span>
              <div class="budget-actions">
                <button type="button" class="text-link" @click="openBudgetSheet(budget)">Edit</button>
                <button type="button" class="text-link danger-link" @click="deleteBudget(budget.category)">Remove</button>
              </div>
            </div>
          </ClayCard>
        </div>
        <ClayCard v-else padding="lg">
          <EmptyState
            :icon="Wallet"
            title="No budgets yet"
            text="Add a monthly budget to track spending."
            action-label="Add budget"
            @action="openBudgetSheet()"
          />
        </ClayCard>
      </section>

      <!-- SAVINGS -->
      <section v-else-if="activeTab === 'Savings'" class="tab-section">
        <div class="view-head">
          <div>
            <p class="eyebrow">Goals</p>
            <h2 class="section-title">Savings goals</h2>
          </div>
          <button type="button" class="btn btn-soft btn-sm" @click="openSavingsSheet()">
            <Plus :size="15" /> Add goal
          </button>
        </div>
        <div class="chip-row">
          <button type="button" class="chip" @click="openSimulator('savings')">
            <Calculator :size="14" /> Savings goal simulator
          </button>
          <button type="button" class="chip" @click="openSimulator('emergency_fund')">
            <Calculator :size="14" /> Emergency fund simulator
          </button>
        </div>

        <div v-if="savingsGoals.length" class="stack-sm">
          <ClayCard v-for="goal in savingsGoals" :key="goal.id" padding="md" class="savings-card">
            <div class="row-between savings-card__head">
              <div class="grow">
                <p class="eyebrow">{{ goal.title }}</p>
                <p class="list-title">{{ money(goal.current_amount) }} of {{ money(goal.target_amount) }}</p>
                <p v-if="goal.target_date" class="tiny">Target {{ fmtShortDate(goal.target_date) }}</p>
              </div>
              <ProgressRing
                :value="goalPercent(goal)"
                :size="64"
                :stroke="7"
                color="var(--clay)"
                :aria-label="`${goal.title} progress`"
              />
            </div>
            <ProgressBar :value="goalPercent(goal)" :height="8" color="var(--mint)" />
            <div class="savings-card__actions">
              <div class="quick-add">
                <button type="button" class="chip" @click="addToSavings(goal.id, 100)">+100</button>
                <button type="button" class="chip" @click="addToSavings(goal.id, 500)">+500</button>
              </div>
              <div class="manage-actions">
                <button type="button" class="btn btn-ghost btn-sm" @click="openSavingsSheet(goal)">Edit</button>
                <button type="button" class="btn btn-ghost btn-sm danger-link" @click="deleteSavingsGoal(goal.id)">Delete</button>
              </div>
            </div>
          </ClayCard>
        </div>
        <ClayCard v-else padding="lg">
          <EmptyState
            :icon="PiggyBank"
            title="No savings goals"
            text="Add a savings goal to start tracking."
            action-label="Add goal"
            @action="openSavingsSheet()"
          />
        </ClayCard>
      </section>

      <!-- INSIGHTS -->
      <section v-else-if="activeTab === 'Insights'" class="tab-section">
        <BudgetInsights :month="selectedMonth" />
      </section>

      <!-- AI SHOPPING INTELLIGENCE -->
      <section v-else-if="activeTab === 'AI Shopping'" class="tab-section">
        <ClayCard padding="lg" class="shopping-entry">
          <div class="row-start" style="gap: 11px">
            <span class="icon-bubble" style="background: var(--mint); color: var(--tone-ink); flex-shrink: 0">
              <ShoppingBasket :size="22" />
            </span>
            <div class="grow">
              <p class="eyebrow">Finance → AI Shopping Intelligence</p>
              <h2 class="section-title" style="margin-top: 2px">Plan smarter shopping around real prices and your budget</h2>
              <p class="tiny" style="margin-top: 5px; line-height: 1.55">
                Discover nearby Puregold, Robinsons Supermarket, SM Supermarket and other grocery branches with OpenStreetMap, compare available actual price observations, build grocery and shopping plans with Dawn AI, save lists and carts, track prices, and record an expense in Finance only after you confirm a purchase.
              </p>
              <div class="row-center" style="gap: 7px; flex-wrap: wrap; margin-top: 10px">
                <span class="badge badge--mint">Grocery price comparison</span>
                <span class="badge badge--butter">Budget optimizer</span>
                <span class="badge badge--sky">Lists, cart &amp; history</span>
                <span class="badge badge--pastel">Price alerts</span>
              </div>
            </div>
          </div>
          <div class="row-center" style="gap: 8px; flex-wrap: wrap; margin-top: 13px">
            <button type="button" class="btn btn-primary" @click="router.push({ path: '/finance/shopping', query: { from: 'finance' } })">
              <ShoppingBasket :size="16" /> Open AI Shopping Intelligence
            </button>
            <span class="tiny">Planned carts never become expenses until you confirm a purchase.</span>
          </div>
        </ClayCard>
      </section>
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
import { useRouter } from 'vue-router'
import {
  Plus, ChevronLeft, ChevronRight, PieChart, PiggyBank, Pencil, Trash2, ReceiptText, Wallet, Search,
  Landmark, Repeat, Scale, TrendingUp, ScanLine, RotateCcw, Calculator, ShoppingBasket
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
import { useFormat } from 'src/composables/useFormat'
import { todayISO } from 'src/utils/dates'
import { formatShortDate as fmtShortDate } from 'src/utils/dates'
import { getMonthFinance } from 'src/services/FinanceService'
import { saveTransaction, deleteTransactionById } from 'src/services/FinanceService'
import { saveBudget, deleteBudgetById } from 'src/services/FinanceService'
import { saveSavingsGoal, deleteSavingsGoalById, addToSavings as addToSavingsAmount } from 'src/services/FinanceService'
import { listCategories } from 'src/database/repositories/categoryRepository'

const router = useRouter()
const ui = useUiStore()
const { money } = useFormat()

const moneyToolGroups = [
  {
    id: 'spending',
    title: 'Spending & bills',
    tools: [
      { path: '/finance/bills', name: 'Recurring Bills', shortName: 'Bills', icon: ReceiptText, tone: 'butter' },
      { path: '/finance/subscriptions', name: 'Subscriptions', shortName: 'Subscriptions', icon: Repeat, tone: 'lavender' },
      { path: '/finance/receipts', name: 'Receipt Scanner', shortName: 'Receipts', icon: ScanLine, tone: 'butter' },
      { path: '/finance/shopping', name: 'AI Shopping Intelligence', shortName: 'AI Shopping', icon: ShoppingBasket, tone: 'mint' }
    ]
  },
  {
    id: 'management',
    title: 'Money management',
    tools: [
      { path: '/finance/accounts', name: 'Accounts & Wallets', shortName: 'Accounts', icon: Wallet, tone: 'mint' },
      { path: '/finance/forecast', name: 'Cash Flow Forecast', shortName: 'Forecast', icon: TrendingUp, tone: 'peach' },
      { path: '/finance/simulator', name: 'Financial Simulator', shortName: 'Simulator', icon: Calculator, tone: 'lavender' }
    ]
  },
  {
    id: 'wealth',
    title: 'Budgets & wealth',
    tools: [
      { path: '/finance/rollover', name: 'Budget Rollover', shortName: 'Rollover', icon: RotateCcw, tone: 'mint' },
      { path: '/finance/debts', name: 'Debt Manager', shortName: 'Debts', icon: Landmark, tone: 'rose' },
      { path: '/finance/net-worth', name: 'Net Worth', shortName: 'Net worth', icon: Scale, tone: 'sky' }
    ]
  }
]

const tabOptions = ['Overview', 'Transactions', 'Budgets', 'Savings', 'Insights', 'AI Shopping']
const activeTab = ref('Overview')
const selectedMonth = ref(todayISO().slice(0, 7))
const loading = ref(true)
const summary = ref({ income: 0, expenses: 0, balance: 0, budget: 0, remainingBudget: 0, budgetUsedPercent: 0, savingsRate: 0 })
const transactions = ref([])
const budgetRows = ref([])
const breakdown = ref([])
const savingsGoals = ref([])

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

const monthTabs = ['Overview', 'Transactions', 'Budgets', 'Insights']
const showMonthNav = computed(() => monthTabs.includes(activeTab.value))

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

function openSimulator(type) {
  router.push({ path: '/finance/simulator', query: { type } })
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
.finance-tabs {
  margin-bottom: 12px;
}

.month-nav {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 14px;
  padding: 0 2px;
}

.cal-period-label {
  font-size: 0.92rem;
  font-weight: 800;
  line-height: 1.25;
}

.overview-layout {
  display: grid;
  gap: 14px;
  align-items: start;
}

.overview-main {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
}

.balance-card__head {
  display: flex;
  align-items: center;
  gap: 14px;
}

.hero-number {
  font-size: 2.15rem;
  font-weight: 800;
  line-height: 1.05;
  letter-spacing: -0.02em;
  margin: 4px 0 2px;
  overflow-wrap: anywhere;
}

.balance-card__budget {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px solid var(--border-soft);
}

.stat-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.chart-head {
  align-items: flex-start;
  margin-bottom: 10px;
}

.overview-chart,
.overview-tools {
  min-width: 0;
}

.tools-head {
  align-items: flex-start;
  margin-bottom: 14px;
}

.tool-groups {
  display: grid;
  gap: 14px;
}

.tool-group {
  min-width: 0;
}

.tool-group__label {
  margin: 0 2px 7px;
  font-size: 0.7rem;
  font-weight: 800;
  letter-spacing: 0.07em;
  text-transform: uppercase;
  color: var(--text-soft);
}

.tool-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.tool-btn {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 7px;
  min-width: 0;
  min-height: 86px;
  padding: 10px 6px;
  border: 0;
  border-radius: 18px;
  background: var(--surface-muted);
  box-shadow: var(--clay-inset);
  text-align: center;
  cursor: pointer;
  transition: transform 0.12s ease, box-shadow 0.12s ease;
}

.tool-btn:active {
  transform: translateY(1px);
  box-shadow: var(--clay-pressed);
}

.tool-name {
  max-width: 100%;
  font-size: 0.73rem;
  font-weight: 800;
  line-height: 1.2;
  color: var(--text);
  overflow-wrap: anywhere;
}

.tab-section {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.view-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 0 2px;
}

.filter-panel {
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.filter-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.chip-row {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.chip {
  font-size: 0.76rem;
  padding: 7px 13px;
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

.search-box {
  position: relative;
  display: block;
}

.search-box__icon {
  position: absolute;
  left: 14px;
  top: 50%;
  transform: translateY(-50%);
  color: var(--text-soft);
  pointer-events: none;
}

.search-box__input {
  padding-left: 40px;
}

.tx-row {
  align-items: flex-start;
}

.tx-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.budget-card {
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.budget-card__head {
  align-items: flex-start;
}

.budget-percent {
  flex-shrink: 0;
  font-size: 1.05rem;
  font-weight: 800;
  line-height: 1.1;
  color: var(--text);
}

.budget-card__foot {
  align-items: center;
}

.budget-actions {
  display: flex;
  align-items: center;
  gap: 4px;
}

.budget-actions .text-link {
  font-size: 0.78rem;
}

.danger-link {
  color: var(--danger) !important;
}

.savings-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.savings-card__head {
  align-items: center;
}

.savings-card__actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 2px;
}

.quick-add,
.manage-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.manage-actions .btn {
  padding: 0 10px;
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

@media (min-width: 900px) {
  .tool-groups {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 16px;
  }
}

@media (min-width: 960px) {
  .overview-layout {
    grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr);
  }

  .overview-main {
    grid-column: 1;
  }

  .overview-chart {
    grid-column: 2;
    grid-row: 1;
  }

  .overview-tools {
    grid-column: 1 / -1;
  }
}

@media (min-width: 1200px) {
  .overview-main .stat-grid {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}
</style>
