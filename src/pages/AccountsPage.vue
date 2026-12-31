<template>
  <q-page class="page page--with-fab">
    <PageHeader title="Accounts & Wallets" subtitle="Every wallet, bank and e-wallet in one place." :back="true" @back="goBack">
      <template #actions>
        <button type="button" class="icon-btn icon-btn--primary" aria-label="Add account" @click="openAccountSheet()">
          <Plus :size="21" />
        </button>
      </template>
    </PageHeader>

    <div v-if="loading && !loaded" class="page-loading">
      <div class="boot-spinner"></div>
      <p class="tiny">Gathering your accounts…</p>
    </div>

    <div v-else class="stack">
      <!-- Summary -->
      <div class="stat-grid">
        <StatTile label="Total balance" :value="money(summary.totalConvertedMinor, summary.currency)" :icon="Wallet" tone="mint" :hint="summary.missingRate ? 'Some currencies need a rate' : `in ${summary.currency}`" />
        <StatTile label="Active accounts" :value="activeAccounts.length" :icon="Landmark" tone="sky" />
        <StatTile label="Unassigned cash" :value="money(summary.unassignedConvertedMinor, summary.currency)" :icon="Coins" tone="butter" hint="Transactions without an account" />
        <StatTile label="Currencies" :value="Object.keys(summary.byCurrency).length || 0" :icon="ArrowLeftRight" tone="lavender" />
      </div>

      <p v-if="summary.missingRate" class="pill-note" role="status">
        Some balances use a currency without an exchange rate. Add a rate below to include them in the total.
      </p>

      <!-- Accounts -->
      <div class="section-head" style="margin: 2px 2px 0">
        <h2 class="section-title">Your accounts</h2>
        <button type="button" class="text-link" @click="openTransferSheet()">
          <ArrowLeftRight :size="14" /> Transfer
        </button>
      </div>

      <div v-if="accounts.length" class="stack-sm">
        <ClayCard v-for="account in accounts" :key="account.id" padding="md" :class="{ 'is-archived': Number(account.is_active) !== 1 }">
          <div class="row-start">
            <span class="icon-bubble" :style="{ background: account.color || '#C9E1FA', color: 'var(--tone-ink)' }">
              <component :is="accountIcon(account.account_type)" :size="20" />
            </span>
            <div class="grow">
              <div class="row-between" style="gap: 8px">
                <p class="list-title">{{ account.name }}</p>
                <span class="badge" :class="Number(account.current_balance_minor) < 0 ? 'badge--rose' : 'badge--mint'">
                  {{ money(account.current_balance_minor, account.currency) }}
                </span>
              </div>
              <p class="tiny">
                {{ typeLabel(account.account_type) }}<template v-if="account.institution"> · {{ account.institution }}</template>
                · {{ account.currency }}
                <template v-if="Number(account.is_active) !== 1"> · Archived</template>
              </p>
              <div class="chip-row" style="margin-top: 8px">
                <button type="button" class="chip" @click="openActivity(account)"><History :size="13" /> Activity</button>
                <button type="button" class="chip" @click="openAccountSheet(account)"><Pencil :size="13" /> Edit</button>
                <button type="button" class="chip" @click="toggleActive(account)">
                  <Archive :size="13" /> {{ Number(account.is_active) === 1 ? 'Archive' : 'Restore' }}
                </button>
                <button type="button" class="chip chip--plain danger-link" @click="removeAccount(account)"><Trash2 :size="13" /> Delete</button>
              </div>
            </div>
          </div>
        </ClayCard>
      </div>
      <ClayCard v-else padding="lg">
        <EmptyState :icon="Wallet" title="No accounts yet" text="Add a cash wallet, bank account or e-wallet to track real balances." action-label="Add account" @action="openAccountSheet()" />
      </ClayCard>

      <!-- Transfers -->
      <div class="section-head" style="margin: 6px 2px 0">
        <h2 class="section-title">Recent transfers</h2>
        <button type="button" class="text-link" @click="openTransferSheet()">New transfer</button>
      </div>
      <ClayCard v-if="transfers.length" padding="sm">
        <div v-for="transfer in transfers" :key="transfer.id" class="list-row">
          <div class="grow">
            <p class="list-title">{{ transfer.source_name }} → {{ transfer.destination_name }}</p>
            <p class="tiny">
              {{ date(transfer.transfer_date) }} · {{ money(transfer.amount_minor, transfer.currency) }}
              <template v-if="transfer.currency !== transfer.dest_currency"> → {{ money(transfer.dest_amount_minor, transfer.dest_currency) }}</template>
            </p>
            <p v-if="transfer.notes" class="tiny">{{ transfer.notes }}</p>
          </div>
          <button type="button" class="icon-btn icon-btn--sm" aria-label="Reverse transfer" @click="reverseTransfer(transfer)">
            <RotateCcw :size="15" />
          </button>
        </div>
      </ClayCard>
      <ClayCard v-else padding="md">
        <p class="tiny">No transfers yet. Moving money between your own accounts is recorded without changing income or expenses.</p>
      </ClayCard>

      <!-- Exchange rates -->
      <div class="section-head" style="margin: 6px 2px 0">
        <h2 class="section-title">Exchange rates</h2>
        <button type="button" class="text-link" @click="openRateSheet()">Add rate</button>
      </div>
      <ClayCard v-if="rates.length" padding="sm">
        <div v-for="row in rates" :key="row.id" class="list-row">
          <div class="grow">
            <p class="list-title">1 {{ row.base_currency }} = {{ scaledRate(row.rate_scaled) }} {{ row.quote_currency }}</p>
            <p class="tiny">Effective {{ date(row.effective_date) }}</p>
          </div>
        </div>
      </ClayCard>
      <ClayCard v-else padding="md">
        <p class="tiny">Only needed when you keep accounts in more than one currency.</p>
      </ClayCard>
    </div>

    <!-- Account sheet -->
    <ClaySheet v-model="accountSheetOpen" :title="editingAccount ? 'Edit account' : 'Add account'" subtitle="Balances are derived from your starting balance and recorded activity.">
      <form class="stack-sm" novalidate @submit.prevent="submitAccount">
        <label class="field">
          <span class="field-label">Account name</span>
          <input v-model.trim="accountForm.name" class="field-input" type="text" maxlength="80" placeholder="e.g. GCash, BPI Savings, Cash" />
        </label>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Type</span>
            <select v-model="accountForm.account_type" class="field-select">
              <option v-for="item in ACCOUNT_TYPES" :key="item.value" :value="item.value">{{ item.label }}</option>
            </select>
          </label>
          <label class="field">
            <span class="field-label">Currency</span>
            <select v-model="accountForm.currency" class="field-select">
              <option v-for="code in COMMON_CURRENCIES" :key="code" :value="code">{{ code }}</option>
            </select>
          </label>
        </div>
        <label class="field">
          <span class="field-label">Institution (optional)</span>
          <input v-model.trim="accountForm.institution" class="field-input" type="text" maxlength="80" placeholder="e.g. BPI, GCash" />
        </label>
        <label class="field">
          <span class="field-label">Starting balance ({{ accountForm.currency }})</span>
          <input v-model="accountForm.initial_balance" class="field-input" type="number" inputmode="decimal" step="0.01" placeholder="0.00" />
          <span class="field-hint">Current balance = starting balance + income − expenses + transfers.</span>
        </label>
        <label class="switch-row">
          <div class="switch-copy">
            <span class="switch-title">Include in net worth</span>
            <span class="tiny">Count this account's balance as an asset.</span>
          </div>
          <input v-model="accountForm.include_in_net_worth" type="checkbox" />
        </label>
        <label class="switch-row">
          <div class="switch-copy">
            <span class="switch-title">Allow negative balance</span>
            <span class="tiny">Permit spending or transfers beyond the available balance.</span>
          </div>
          <input v-model="accountForm.overdraft_allowed" type="checkbox" />
        </label>
        <label class="field">
          <span class="field-label">Notes</span>
          <input v-model.trim="accountForm.notes" class="field-input" type="text" maxlength="160" />
        </label>
        <p v-if="formError" class="form-error" role="alert">{{ formError }}</p>
      </form>
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="accountSheetOpen = false">Cancel</button>
        <button type="button" class="btn btn-primary" :disabled="saving" @click="submitAccount">{{ saving ? 'Saving…' : 'Save account' }}</button>
      </template>
    </ClaySheet>

    <!-- Transfer sheet -->
    <ClaySheet v-model="transferSheetOpen" title="Transfer between accounts" subtitle="Transfers never count as income or expenses.">
      <form class="stack-sm" novalidate @submit.prevent="submitTransfer">
        <div class="field-row">
          <label class="field">
            <span class="field-label">From</span>
            <select v-model="transferForm.source_account_id" class="field-select">
              <option value="">Choose account</option>
              <option v-for="account in activeAccounts" :key="account.id" :value="account.id">{{ account.name }} ({{ account.currency }})</option>
            </select>
          </label>
          <label class="field">
            <span class="field-label">To</span>
            <select v-model="transferForm.destination_account_id" class="field-select">
              <option value="">Choose account</option>
              <option v-for="account in activeAccounts" :key="account.id" :value="account.id">{{ account.name }} ({{ account.currency }})</option>
            </select>
          </label>
        </div>
        <p v-if="sourceAccount" class="tiny">Available: {{ money(sourceAccount.current_balance_minor, sourceAccount.currency) }}</p>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Amount ({{ sourceAccount?.currency || 'PHP' }})</span>
            <input v-model="transferForm.amount" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" />
          </label>
          <label v-if="crossCurrency" class="field">
            <span class="field-label">Received ({{ destinationAccount?.currency }})</span>
            <input v-model="transferForm.dest_amount" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" />
          </label>
        </div>
        <label class="field">
          <span class="field-label">Date</span>
          <input v-model="transferForm.transfer_date" class="field-input" type="date" />
        </label>
        <label class="field">
          <span class="field-label">Notes (optional)</span>
          <input v-model.trim="transferForm.notes" class="field-input" type="text" maxlength="120" />
        </label>
        <p v-if="formError" class="form-error" role="alert">{{ formError }}</p>
      </form>
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="transferSheetOpen = false">Cancel</button>
        <button type="button" class="btn btn-primary" :disabled="saving" @click="submitTransfer">{{ saving ? 'Saving…' : 'Record transfer' }}</button>
      </template>
    </ClaySheet>

    <!-- Activity sheet -->
    <ClaySheet v-model="activitySheetOpen" :title="activityAccount?.name || 'Account activity'" :subtitle="activityAccount ? `${typeLabel(activityAccount.account_type)} · ${activityAccount.currency}` : ''">
      <div v-if="activityRows.length" class="stack-sm">
        <div v-for="tx in activityRows" :key="tx.id" class="list-row">
          <div class="grow">
            <p class="list-title">{{ tx.note || tx.category || tx.type }}</p>
            <p class="tiny">{{ date(tx.transaction_date) }} · {{ tx.category }}</p>
          </div>
          <span class="strong" :class="tx.type === 'income' || (tx.type === 'transfer' && tx.transfer_direction === 'in') ? 'positive' : 'negative'">
            {{ tx.type === 'income' || (tx.type === 'transfer' && tx.transfer_direction === 'in') ? '+' : '−' }}{{ money(tx.amount_minor, tx.currency) }}
          </span>
        </div>
      </div>
      <EmptyState v-else :icon="History" title="No activity yet" text="Record a transaction and assign it to this account." />
    </ClaySheet>

    <!-- Rate sheet -->
    <ClaySheet v-model="rateSheetOpen" title="Add exchange rate" subtitle="Used when converting balances between currencies.">
      <form class="stack-sm" novalidate @submit.prevent="submitRate">
        <div class="field-row">
          <label class="field">
            <span class="field-label">From currency</span>
            <select v-model="rateForm.base_currency" class="field-select">
              <option v-for="code in COMMON_CURRENCIES" :key="code" :value="code">{{ code }}</option>
            </select>
          </label>
          <label class="field">
            <span class="field-label">To currency</span>
            <select v-model="rateForm.quote_currency" class="field-select">
              <option v-for="code in COMMON_CURRENCIES" :key="code" :value="code">{{ code }}</option>
            </select>
          </label>
        </div>
        <label class="field">
          <span class="field-label">Rate (1 {{ rateForm.base_currency }} equals)</span>
          <input v-model.trim="rateForm.rate" class="field-input" type="text" inputmode="decimal" placeholder="e.g. 58.25" />
        </label>
        <label class="field">
          <span class="field-label">Effective date</span>
          <input v-model="rateForm.effective_date" class="field-input" type="date" />
        </label>
        <p v-if="formError" class="form-error" role="alert">{{ formError }}</p>
      </form>
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="rateSheetOpen = false">Cancel</button>
        <button type="button" class="btn btn-primary" :disabled="saving" @click="submitRate">{{ saving ? 'Saving…' : 'Save rate' }}</button>
      </template>
    </ClaySheet>
  </q-page>
</template>

<script setup>
import { ref, reactive, computed, onMounted, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  Plus, Wallet, Landmark, Coins, ArrowLeftRight, Pencil, Trash2, History, Archive, RotateCcw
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
import {
  ACCOUNT_TYPES, listAccounts, getAccountSummary, saveAccount, setAccountActive, deleteAccountById,
  listAccountActivity, listTransfers, createTransfer, voidTransfer, listCurrencyRates, saveCurrencyRate
} from 'src/services/AccountService'

const router = useRouter()
const ui = useUiStore()
const { money, date } = useFinanceFormat()

const loading = ref(true)
const loaded = ref(false)
const saving = ref(false)
const formError = ref('')
const accounts = ref([])
const summary = ref({ currency: 'PHP', byCurrency: {}, totalConvertedMinor: 0, missingRate: false, hasUnassigned: false, unassignedConvertedMinor: 0 })
const transfers = ref([])
const rates = ref([])

const activeAccounts = computed(() => accounts.value.filter(item => Number(item.is_active) === 1))

const accountSheetOpen = ref(false)
const editingAccount = ref(null)
const accountForm = reactive({
  name: '', account_type: 'cash', institution: '', currency: 'PHP', initial_balance: '0',
  include_in_net_worth: true, overdraft_allowed: false, notes: ''
})

const transferSheetOpen = ref(false)
const transferForm = reactive({ source_account_id: '', destination_account_id: '', amount: '', dest_amount: '', transfer_date: todayISO(), notes: '' })
const sourceAccount = computed(() => accounts.value.find(item => Number(item.id) === Number(transferForm.source_account_id)) || null)
const destinationAccount = computed(() => accounts.value.find(item => Number(item.id) === Number(transferForm.destination_account_id)) || null)
const crossCurrency = computed(() => Boolean(sourceAccount.value && destinationAccount.value && sourceAccount.value.currency !== destinationAccount.value.currency))

const activitySheetOpen = ref(false)
const activityAccount = ref(null)
const activityRows = ref([])

const rateSheetOpen = ref(false)
const rateForm = reactive({ base_currency: 'USD', quote_currency: 'PHP', rate: '', effective_date: todayISO() })

function goBack() {
  router.push('/finance')
}

function typeLabel(value) {
  return ACCOUNT_TYPES.find(item => item.value === value)?.label || 'Account'
}

function accountIcon(type) {
  if (type === 'bank' || type === 'checking') return Landmark
  if (type === 'savings') return Wallet
  if (type === 'credit_card') return ArrowLeftRight
  return Coins
}

function scaledRate(scaled) {
  return String(Number(scaled || 0) / 1e8)
}

async function load({ silent = false } = {}) {
  if (!silent) loading.value = true
  try {
    const [accountRows, summaryRow, transferRows, rateRows] = await Promise.all([
      listAccounts({ includeArchived: true }),
      getAccountSummary(),
      listTransfers(30),
      listCurrencyRates()
    ])
    accounts.value = accountRows
    summary.value = summaryRow
    transfers.value = transferRows
    rates.value = rateRows.slice(0, 12)
    loaded.value = true
  } catch (error) {
    console.error('[Dawn Planner] Accounts load failed:', error)
    if (!silent) ui.notify(error?.message || 'Accounts could not be loaded.', 'error')
  } finally {
    if (!silent) loading.value = false
  }
}

function openAccountSheet(account = null) {
  editingAccount.value = account
  formError.value = ''
  if (account) {
    Object.assign(accountForm, {
      name: account.name || '',
      account_type: account.account_type || 'cash',
      institution: account.institution || '',
      currency: account.currency || 'PHP',
      initial_balance: String(Number(account.initial_balance_minor || 0) / currencyFactor(account.currency)),
      include_in_net_worth: Number(account.include_in_net_worth) === 1,
      overdraft_allowed: Number(account.overdraft_allowed) === 1,
      notes: account.notes || ''
    })
  } else {
    Object.assign(accountForm, {
      name: '', account_type: 'cash', institution: '', currency: summary.value.currency || 'PHP', initial_balance: '0',
      include_in_net_worth: true, overdraft_allowed: false, notes: ''
    })
  }
  accountSheetOpen.value = true
}

async function submitAccount() {
  formError.value = ''
  saving.value = true
  try {
    await saveAccount({
      name: accountForm.name,
      account_type: accountForm.account_type,
      institution: accountForm.institution,
      currency: accountForm.currency,
      initial_balance: accountForm.initial_balance === '' ? '0' : accountForm.initial_balance,
      include_in_net_worth: accountForm.include_in_net_worth,
      overdraft_allowed: accountForm.overdraft_allowed,
      notes: accountForm.notes,
      is_active: editingAccount.value ? Number(editingAccount.value.is_active) === 1 : true
    }, { id: editingAccount.value?.id ?? null })
    accountSheetOpen.value = false
    await load({ silent: true })
  } catch (error) {
    formError.value = error?.message || 'Could not save the account.'
  } finally {
    saving.value = false
  }
}

async function toggleActive(account) {
  try {
    await setAccountActive(account.id, Number(account.is_active) !== 1)
    await load({ silent: true })
  } catch (error) {
    ui.notify(error?.message || 'Could not update the account.', 'error')
  }
}

async function removeAccount(account) {
  try {
    await deleteAccountById(account.id)
    await load({ silent: true })
  } catch (error) {
    ui.notify(error?.message || 'Could not delete the account.', 'error')
  }
}

function openTransferSheet() {
  if (activeAccounts.value.length < 2) {
    ui.notify('Add at least two active accounts to record a transfer.', 'info')
    return
  }
  formError.value = ''
  Object.assign(transferForm, {
    source_account_id: activeAccounts.value[0]?.id ?? '',
    destination_account_id: activeAccounts.value[1]?.id ?? '',
    amount: '', dest_amount: '', transfer_date: todayISO(), notes: ''
  })
  transferSheetOpen.value = true
}

async function submitTransfer() {
  formError.value = ''
  saving.value = true
  try {
    await createTransfer({
      source_account_id: transferForm.source_account_id,
      destination_account_id: transferForm.destination_account_id,
      amount: transferForm.amount,
      dest_amount: crossCurrency.value ? transferForm.dest_amount : undefined,
      transfer_date: transferForm.transfer_date,
      notes: transferForm.notes
    })
    transferSheetOpen.value = false
    await load({ silent: true })
  } catch (error) {
    formError.value = error?.message || 'Could not record the transfer.'
  } finally {
    saving.value = false
  }
}

async function reverseTransfer(transfer) {
  try {
    await voidTransfer(transfer.id)
    await load({ silent: true })
  } catch (error) {
    ui.notify(error?.message || 'Could not reverse the transfer.', 'error')
  }
}

async function openActivity(account) {
  activityAccount.value = account
  activityRows.value = []
  activitySheetOpen.value = true
  try {
    activityRows.value = await listAccountActivity(account.id, 50)
  } catch (error) {
    ui.notify(error?.message || 'Could not load account activity.', 'error')
  }
}

function openRateSheet() {
  formError.value = ''
  Object.assign(rateForm, { base_currency: 'USD', quote_currency: summary.value.currency || 'PHP', rate: '', effective_date: todayISO() })
  rateSheetOpen.value = true
}

async function submitRate() {
  formError.value = ''
  saving.value = true
  try {
    await saveCurrencyRate({ ...rateForm })
    rateSheetOpen.value = false
    await load({ silent: true })
  } catch (error) {
    formError.value = error?.message || 'Could not save the exchange rate.'
  } finally {
    saving.value = false
  }
}

watch(() => ui.tick, () => load({ silent: true }))
onMounted(() => load())
</script>

<style scoped>
.page-loading {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 36px 16px;
}

.stat-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 10px;
}

.list-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 2px;
}

.list-row + .list-row {
  border-top: 1px solid var(--border-soft);
}

.is-archived {
  opacity: 0.62;
}

.danger-link {
  color: var(--negative);
}

.chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
</style>
