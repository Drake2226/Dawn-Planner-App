<template>
  <q-page class="page page--with-fab">
    <PageHeader title="Subscription Manager" subtitle="See what renews, what it costs and when trials end." :back="true" @back="goBack">
      <template #actions>
        <button type="button" class="icon-btn icon-btn--primary" aria-label="Add subscription" @click="openSubSheet()">
          <Plus :size="21" />
        </button>
      </template>
    </PageHeader>

    <div v-if="loading && !loaded" class="page-loading">
      <div class="boot-spinner"></div>
      <p class="tiny">Gathering your subscriptions…</p>
    </div>

    <div v-else class="stack">
      <div class="stat-grid">
        <StatTile label="Monthly total" :value="money(dash.monthlyTotalMinor, currency)" :icon="Repeat" tone="lavender" />
        <StatTile label="Yearly total" :value="money(dash.annualTotalMinor, currency)" :icon="CalendarRange" tone="sky" />
        <StatTile label="Active" :value="dash.active.length" :icon="BadgeCheck" tone="mint" :hint="`${dash.paused.length} paused · ${dash.cancelled.length} cancelled`" />
        <StatTile label="Most expensive" :value="dash.mostExpensive ? money(dash.mostExpensive.monthlyMinor, currency) : money(0, currency)" :icon="TrendingUp" tone="butter" :hint="dash.mostExpensive ? `${dash.mostExpensive.name} / month` : ''" />
      </div>

      <p v-if="multiCurrency" class="pill-note">
        Totals add amounts across currencies without conversion. Check each subscription's currency below.
      </p>

      <!-- Alerts -->
      <ClayCard v-if="dash.trialsEndingSoon.length" tone="butter" padding="md">
        <h2 class="section-title" style="margin-bottom: 8px">Trials ending soon</h2>
        <div class="stack-sm">
          <div v-for="sub in dash.trialsEndingSoon" :key="sub.id" class="list-row">
            <div class="grow">
              <p class="list-title">{{ sub.name }}</p>
              <p class="tiny">Trial ends {{ date(sub.trial_end_date) }} · then {{ money(sub.amount_minor, sub.currency) }} / {{ titleCase(sub.billing_frequency) }}</p>
            </div>
            <button type="button" class="btn btn-soft btn-sm" @click="cancelSub(sub)">Cancel</button>
          </div>
        </div>
      </ClayCard>

      <ClayCard v-if="dash.priceIncreases.length" padding="md">
        <h2 class="section-title" style="margin-bottom: 8px">Price increases</h2>
        <div class="stack-sm">
          <div v-for="item in dash.priceIncreases" :key="item.subscription_id" class="list-row">
            <div class="grow">
              <p class="list-title">{{ item.name }}</p>
              <p class="tiny">Latest increase +{{ money(item.latest_increase_minor, item.currency) }}</p>
            </div>
          </div>
        </div>
      </ClayCard>

      <!-- Upcoming renewals -->
      <ClayCard v-if="upcomingRenewals.length" padding="md">
        <h2 class="section-title" style="margin-bottom: 8px">Upcoming renewals</h2>
        <div class="stack-sm">
          <div v-for="occ in upcomingRenewals" :key="occ.id" class="list-row">
            <div class="grow">
              <p class="list-title">{{ occ.subscription_name }} · {{ money(occ.expected_amount_minor, occ.currency) }}</p>
              <p class="tiny">{{ date(occ.occurrence_date) }} · {{ occ.category }}</p>
            </div>
            <button type="button" class="btn btn-soft btn-sm" @click="openChargeSheet(subById(occ.subscription_id), occ)">Record charge</button>
          </div>
        </div>
      </ClayCard>

      <!-- List -->
      <div class="section-head" style="margin: 2px 2px 0">
        <h2 class="section-title">All subscriptions</h2>
        <span class="tiny">{{ dash.subscriptions.length }} total</span>
      </div>

      <div v-if="dash.subscriptions.length" class="stack-sm">
        <ClayCard v-for="sub in dash.subscriptions" :key="sub.id" padding="md" :class="{ 'is-dim': sub.status !== 'active' }">
          <div class="row-between" style="gap: 8px">
            <div class="grow">
              <p class="list-title">{{ sub.name }}</p>
              <p class="tiny">
                {{ sub.category }}<template v-if="sub.provider"> · {{ sub.provider }}</template>
                <template v-if="sub.plan_name"> · {{ sub.plan_name }}</template>
                · {{ frequencyLabel(sub) }}
              </p>
            </div>
            <div class="right-align">
              <p class="strong">{{ money(sub.amount_minor, sub.currency) }}</p>
              <span class="badge" :class="statusClass(sub.status)">{{ titleCase(sub.status) }}</span>
            </div>
          </div>
          <p class="tiny" style="margin-top: 8px">
            <template v-if="sub.status === 'active' && sub.next_billing_date">Next billing {{ date(sub.next_billing_date) }}</template>
            <template v-else-if="sub.status === 'paused'">Paused</template>
            <template v-else>Cancelled in Dawn Planner</template>
            <template v-if="sub.account_name"> · {{ sub.account_name }}</template>
            <template v-if="sub.trial_end_date"> · Trial ends {{ date(sub.trial_end_date) }}</template>
            <template v-if="Number(sub.auto_renew) === 0"> · Auto-renew off</template>
          </p>
          <div class="chip-row" style="margin-top: 10px">
            <button v-if="sub.status === 'active'" type="button" class="chip" @click="openChargeSheet(sub)"><CircleDollarSign :size="13" /> Record charge</button>
            <button v-if="sub.status === 'active'" type="button" class="chip" @click="pauseSub(sub)"><Pause :size="13" /> Pause</button>
            <button v-if="sub.status === 'paused'" type="button" class="chip" @click="resumeSub(sub)"><Play :size="13" /> Resume</button>
            <button v-if="sub.status === 'active'" type="button" class="chip" @click="cancelSub(sub)"><Ban :size="13" /> Cancel</button>
            <button v-if="sub.status === 'cancelled'" type="button" class="chip" @click="reactivateSub(sub)"><RotateCcw :size="13" /> Reactivate</button>
            <button type="button" class="chip" @click="openHistory(sub)"><History :size="13" /> History</button>
            <button type="button" class="chip" @click="openSubSheet(sub)"><Pencil :size="13" /> Edit</button>
            <button type="button" class="chip chip--plain danger-link" @click="removeSub(sub)"><Trash2 :size="13" /> Delete</button>
          </div>
        </ClayCard>
      </div>
      <ClayCard v-else padding="lg">
        <EmptyState :icon="Repeat" title="No subscriptions yet" text="Track streaming, software, gym or any recurring plan." action-label="Add subscription" @action="openSubSheet()" />
      </ClayCard>
    </div>

    <!-- Subscription form -->
    <ClaySheet v-model="subSheetOpen" :title="editingSub ? 'Edit subscription' : 'Add subscription'" subtitle="Cancelling here only stops tracking in Dawn Planner.">
      <form class="stack-sm" novalidate @submit.prevent="submitSub">
        <label class="field">
          <span class="field-label">Name</span>
          <input v-model.trim="subForm.name" class="field-input" type="text" maxlength="80" placeholder="e.g. Netflix, Spotify, iCloud" />
        </label>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Amount ({{ subForm.currency }})</span>
            <input v-model="subForm.amount" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" />
          </label>
          <label class="field">
            <span class="field-label">Currency</span>
            <select v-model="subForm.currency" class="field-select">
              <option v-for="code in COMMON_CURRENCIES" :key="code" :value="code">{{ code }}</option>
            </select>
          </label>
        </div>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Billing frequency</span>
            <select v-model="subForm.billing_frequency" class="field-select">
              <option v-for="item in SUBSCRIPTION_FREQUENCIES" :key="item.value" :value="item.value">{{ item.label }}</option>
            </select>
          </label>
          <label class="field">
            <span class="field-label">Next billing date</span>
            <input v-model="subForm.next_billing_date" class="field-input" type="date" />
          </label>
        </div>
        <div v-if="subForm.billing_frequency === 'custom'" class="field-row">
          <label class="field">
            <span class="field-label">Every</span>
            <input v-model="subForm.interval_count" class="field-input" type="number" inputmode="numeric" min="1" step="1" />
          </label>
          <label class="field">
            <span class="field-label">Unit</span>
            <select v-model="subForm.interval_unit" class="field-select">
              <option value="day">Days</option>
              <option value="week">Weeks</option>
              <option value="month">Months</option>
              <option value="year">Years</option>
            </select>
          </label>
        </div>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Category</span>
            <select v-model="subForm.category" class="field-select">
              <option v-for="category in EXPENSE_CATEGORIES" :key="category" :value="category">{{ category }}</option>
            </select>
          </label>
          <label class="field">
            <span class="field-label">Provider (optional)</span>
            <input v-model.trim="subForm.provider" class="field-input" type="text" maxlength="80" />
          </label>
        </div>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Plan (optional)</span>
            <input v-model.trim="subForm.plan_name" class="field-input" type="text" maxlength="80" placeholder="e.g. Premium" />
          </label>
          <label class="field">
            <span class="field-label">Payment method (optional)</span>
            <input v-model.trim="subForm.payment_method" class="field-input" type="text" maxlength="60" placeholder="e.g. GCash" />
          </label>
        </div>
        <label class="field">
          <span class="field-label">Pay from account (optional)</span>
          <select v-model="subForm.account_id" class="field-select">
            <option value="">No linked account</option>
            <option v-for="account in accounts" :key="account.id" :value="account.id">{{ account.name }} ({{ account.currency }})</option>
          </select>
        </label>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Trial start (optional)</span>
            <input v-model="subForm.trial_start_date" class="field-input" type="date" />
          </label>
          <label class="field">
            <span class="field-label">Trial end (optional)</span>
            <input v-model="subForm.trial_end_date" class="field-input" type="date" />
          </label>
        </div>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Remind days before</span>
            <input v-model="subForm.reminder_days" class="field-input" type="number" inputmode="numeric" min="0" max="30" step="1" />
          </label>
          <label class="switch-row" style="margin-top: 18px">
            <div class="switch-copy">
              <span class="switch-title">Auto-renew</span>
            </div>
            <input v-model="subForm.auto_renew" type="checkbox" />
          </label>
        </div>
        <label class="field">
          <span class="field-label">Notes</span>
          <input v-model.trim="subForm.notes" class="field-input" type="text" maxlength="160" />
        </label>
        <p v-if="formError" class="form-error" role="alert">{{ formError }}</p>
      </form>
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="subSheetOpen = false">Cancel</button>
        <button type="button" class="btn btn-primary" :disabled="saving" @click="submitSub">{{ saving ? 'Saving…' : 'Save subscription' }}</button>
      </template>
    </ClaySheet>

    <!-- Charge sheet -->
    <ClaySheet v-model="chargeSheetOpen" :title="`Record charge · ${chargeSub?.name || ''}`" :subtitle="chargeOccurrence ? `Billing date ${date(chargeOccurrence.occurrence_date)}` : ''">
      <form class="stack-sm" novalidate @submit.prevent="submitCharge">
        <div class="field-row">
          <label class="field">
            <span class="field-label">Amount ({{ chargeSub?.currency }})</span>
            <input v-model="chargeForm.amount" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" />
          </label>
          <label class="field">
            <span class="field-label">Charge date</span>
            <input v-model="chargeForm.date" class="field-input" type="date" />
          </label>
        </div>
        <label class="field">
          <span class="field-label">Charge to account (optional)</span>
          <select v-model="chargeForm.account_id" class="field-select">
            <option value="">Just record the charge (no account expense)</option>
            <option v-for="account in chargeAccounts" :key="account.id" :value="account.id">{{ account.name }} · {{ money(account.current_balance_minor, account.currency) }}</option>
          </select>
        </label>
        <label class="field">
          <span class="field-label">Category</span>
          <select v-model="chargeForm.category" class="field-select">
            <option v-for="category in EXPENSE_CATEGORIES" :key="category" :value="category">{{ category }}</option>
          </select>
        </label>
        <p v-if="formError" class="form-error" role="alert">{{ formError }}</p>
      </form>
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="chargeSheetOpen = false">Cancel</button>
        <button type="button" class="btn btn-primary" :disabled="saving" @click="submitCharge">{{ saving ? 'Saving…' : 'Record charge' }}</button>
      </template>
    </ClaySheet>

    <!-- History sheet -->
    <ClaySheet v-model="historySheetOpen" :title="`History · ${historySub?.name || ''}`" :subtitle="historySub ? `${money(historySub.amount_minor, historySub.currency)} · ${frequencyLabel(historySub)}` : ''">
      <div class="stack-sm">
        <p class="eyebrow">Billing occurrences</p>
        <div v-if="occurrenceRows.length" class="stack-sm">
          <div v-for="row in occurrenceRows" :key="row.id" class="list-row">
            <div class="grow">
              <p class="list-title">{{ date(row.occurrence_date) }} · {{ money(row.expected_amount_minor, row.currency) }}</p>
              <p class="tiny">{{ titleCase(row.status) }}</p>
            </div>
            <button v-if="row.status === 'charged'" type="button" class="icon-btn icon-btn--sm" aria-label="Reverse charge" @click="reverseCharge(row)"><RotateCcw :size="15" /></button>
          </div>
        </div>
        <p v-else class="tiny">No billing dates generated yet.</p>
        <p class="eyebrow" style="margin-top: 8px">Price history</p>
        <div v-if="priceRows.length" class="stack-sm">
          <div v-for="row in priceRows" :key="row.id" class="list-row">
            <div class="grow">
              <p class="list-title">
                {{ row.old_amount_minor === null ? 'Initial price' : `${money(row.old_amount_minor, row.currency)} → ` }}{{ money(row.new_amount_minor, row.currency) }}
              </p>
              <p class="tiny">{{ date(row.effective_date) }}<template v-if="row.reason"> · {{ row.reason }}</template></p>
            </div>
          </div>
        </div>
        <p v-else class="tiny">No price changes recorded.</p>
      </div>
    </ClaySheet>
  </q-page>
</template>

<script setup>
import { ref, reactive, computed, onMounted, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  Plus, Repeat, CalendarRange, BadgeCheck, TrendingUp, CircleDollarSign, Pause, Play, Ban, RotateCcw,
  History, Pencil, Trash2
} from 'lucide-vue-next'
import PageHeader from 'src/components/PageHeader.vue'
import ClayCard from 'src/components/ClayCard.vue'
import ClaySheet from 'src/components/ClaySheet.vue'
import StatTile from 'src/components/StatTile.vue'
import EmptyState from 'src/components/EmptyState.vue'
import { useUiStore } from 'src/stores/ui'
import { useFinanceFormat, COMMON_CURRENCIES } from 'src/composables/useFinanceFormat'
import { todayISO } from 'src/utils/dates'
import { currencyFactor } from 'src/utils/money'
import { EXPENSE_CATEGORIES } from 'src/utils/budgetCategories'
import { listAccounts, reportingCurrency } from 'src/services/AccountService'
import {
  SUBSCRIPTION_FREQUENCIES, listSubscriptions, saveSubscription, pauseSubscription, resumeSubscription,
  cancelSubscription, reactivateSubscription, deleteSubscriptionById, listSubscriptionOccurrences,
  listSubscriptionPriceHistory, recordSubscriptionCharge, voidSubscriptionCharge, getSubscriptionDashboard
} from 'src/services/SubscriptionService'

const router = useRouter()
const ui = useUiStore()
const { money, date } = useFinanceFormat()
const today = todayISO()
const currency = reportingCurrency()

const loading = ref(true)
const loaded = ref(false)
const saving = ref(false)
const formError = ref('')
const accounts = ref([])
const dash = ref({
  subscriptions: [], active: [], paused: [], cancelled: [], monthlyTotalMinor: 0, annualTotalMinor: 0,
  mostExpensive: null, byProvider: [], byCategory: [], upcoming: [], renewalsThisMonth: [],
  trialsEndingSoon: [], priceIncreases: []
})

const upcomingRenewals = computed(() => dash.value.upcoming.slice(0, 8))
const multiCurrency = computed(() => new Set(dash.value.active.map(sub => sub.currency)).size > 1)

function goBack() { router.push('/finance') }
function titleCase(value) { return String(value || '').charAt(0).toUpperCase() + String(value || '').slice(1) }
function statusClass(value) { return value === 'active' ? 'badge--mint' : value === 'paused' ? 'badge--butter' : 'badge--rose' }
function frequencyLabel(sub) {
  if (sub.billing_frequency === 'custom') return `Every ${sub.interval_count} ${sub.interval_unit}${sub.interval_count > 1 ? 's' : ''}`
  return titleCase(sub.billing_frequency)
}
function subById(id) { return dash.value.subscriptions.find(item => Number(item.id) === Number(id)) || null }
function major(minor, cur) { return String(Number(minor || 0) / currencyFactor(cur)) }

const subSheetOpen = ref(false)
const editingSub = ref(null)
const subForm = reactive({
  name: '', amount: '', currency, billing_frequency: 'monthly', interval_count: 1, interval_unit: 'month',
  next_billing_date: today, category: 'Bills', provider: '', plan_name: '', payment_method: '',
  account_id: '', trial_start_date: '', trial_end_date: '', reminder_days: 3, auto_renew: true, notes: ''
})

const chargeSheetOpen = ref(false)
const chargeSub = ref(null)
const chargeOccurrence = ref(null)
const chargeForm = reactive({ amount: '', date: today, account_id: '', category: 'Bills' })
const chargeAccounts = computed(() => accounts.value.filter(account => !chargeSub.value || account.currency === chargeSub.value.currency))

const historySheetOpen = ref(false)
const historySub = ref(null)
const occurrenceRows = ref([])
const priceRows = ref([])

async function load({ silent = false } = {}) {
  if (!silent) loading.value = true
  try {
    const [dashboardRow, accountRows] = await Promise.all([
      getSubscriptionDashboard(today),
      listAccounts({ includeArchived: false })
    ])
    dash.value = dashboardRow
    accounts.value = accountRows
    loaded.value = true
  } catch (error) {
    console.error('[Dawn Planner] Subscriptions load failed:', error)
    if (!silent) ui.notify(error?.message || 'Subscriptions could not be loaded.', 'error')
  } finally {
    if (!silent) loading.value = false
  }
}

function openSubSheet(sub = null) {
  editingSub.value = sub
  formError.value = ''
  if (sub) {
    Object.assign(subForm, {
      name: sub.name || '', amount: major(sub.amount_minor, sub.currency), currency: sub.currency || currency,
      billing_frequency: sub.billing_frequency || 'monthly', interval_count: sub.interval_count || 1,
      interval_unit: sub.interval_unit || 'month', next_billing_date: sub.next_billing_date || today,
      category: sub.category || 'Bills', provider: sub.provider || '', plan_name: sub.plan_name || '',
      payment_method: sub.payment_method || '', account_id: sub.account_id ?? '',
      trial_start_date: sub.trial_start_date || '', trial_end_date: sub.trial_end_date || '',
      reminder_days: sub.reminder_days ?? 3, auto_renew: Number(sub.auto_renew) !== 0, notes: sub.notes || ''
    })
  } else {
    Object.assign(subForm, {
      name: '', amount: '', currency, billing_frequency: 'monthly', interval_count: 1, interval_unit: 'month',
      next_billing_date: today, category: 'Bills', provider: '', plan_name: '', payment_method: '',
      account_id: '', trial_start_date: '', trial_end_date: '', reminder_days: 3, auto_renew: true, notes: ''
    })
  }
  subSheetOpen.value = true
}

async function submitSub() {
  formError.value = ''
  saving.value = true
  try {
    await saveSubscription({
      name: subForm.name, amount: subForm.amount, currency: subForm.currency,
      billing_frequency: subForm.billing_frequency, interval_count: subForm.interval_count,
      interval_unit: subForm.interval_unit, next_billing_date: subForm.next_billing_date || null,
      category: subForm.category, provider: subForm.provider, plan_name: subForm.plan_name,
      payment_method: subForm.payment_method, account_id: subForm.account_id || null,
      trial_start_date: subForm.trial_start_date || null, trial_end_date: subForm.trial_end_date || null,
      reminder_days: subForm.reminder_days, auto_renew: subForm.auto_renew, notes: subForm.notes
    }, { id: editingSub.value?.id ?? null })
    subSheetOpen.value = false
    await load({ silent: true })
  } catch (error) {
    formError.value = error?.message || 'Could not save the subscription.'
  } finally {
    saving.value = false
  }
}

async function runAction(action, sub) {
  try {
    await action(sub.id)
    await load({ silent: true })
  } catch (error) {
    ui.notify(error?.message || 'Could not update the subscription.', 'error')
  }
}
const pauseSub = sub => runAction(pauseSubscription, sub)
const resumeSub = sub => runAction(resumeSubscription, sub)
const cancelSub = sub => runAction(cancelSubscription, sub)
const reactivateSub = sub => runAction(reactivateSubscription, sub)

async function removeSub(sub) {
  try {
    await deleteSubscriptionById(sub.id)
    await load({ silent: true })
  } catch (error) {
    ui.notify(error?.message || 'Could not delete the subscription.', 'error')
  }
}

function openChargeSheet(sub, occurrence = null) {
  if (!sub) return
  formError.value = ''
  chargeSub.value = sub
  chargeOccurrence.value = occurrence
  Object.assign(chargeForm, {
    amount: major(occurrence?.expected_amount_minor ?? sub.amount_minor, sub.currency),
    date: today,
    account_id: sub.account_id ?? '',
    category: sub.category || 'Bills'
  })
  chargeSheetOpen.value = true
}

async function submitCharge() {
  formError.value = ''
  saving.value = true
  try {
    await recordSubscriptionCharge(chargeSub.value.id, {
      amount: chargeForm.amount,
      date: chargeForm.date,
      occurrence_date: chargeOccurrence.value?.occurrence_date || chargeSub.value.next_billing_date,
      account_id: chargeForm.account_id || null,
      category: chargeForm.category
    })
    chargeSheetOpen.value = false
    await load({ silent: true })
  } catch (error) {
    formError.value = error?.message || 'Could not record the charge.'
  } finally {
    saving.value = false
  }
}

async function openHistory(sub) {
  historySub.value = sub
  historySheetOpen.value = true
  await refreshHistory()
}

async function refreshHistory() {
  if (!historySub.value) return
  try {
    const [occurrences, prices] = await Promise.all([
      listSubscriptionOccurrences({ subscriptionId: historySub.value.id, limit: 30 }),
      listSubscriptionPriceHistory(historySub.value.id)
    ])
    occurrenceRows.value = occurrences
    priceRows.value = prices
    const fresh = subById(historySub.value.id)
    if (fresh) historySub.value = fresh
  } catch (error) {
    ui.notify(error?.message || 'Could not load subscription history.', 'error')
  }
}

async function reverseCharge(row) {
  try {
    await voidSubscriptionCharge(row.id)
    await refreshHistory()
    await load({ silent: true })
  } catch (error) {
    ui.notify(error?.message || 'Could not reverse the charge.', 'error')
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
