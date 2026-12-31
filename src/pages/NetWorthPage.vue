<template>
  <q-page class="page page--with-fab">
    <PageHeader title="Net Worth" subtitle="Everything you own minus everything you owe." :back="true" @back="goBack">
      <template #actions>
        <button type="button" class="icon-btn icon-btn--primary" aria-label="Add asset" @click="openAssetSheet()">
          <Plus :size="21" />
        </button>
      </template>
    </PageHeader>

    <div v-if="loading && !loaded" class="page-loading">
      <div class="boot-spinner"></div>
      <p class="tiny">Calculating your net worth…</p>
    </div>

    <div v-else class="stack">
      <div class="stat-grid">
        <StatTile label="Net worth" :value="money(netWorth.netWorthMinor, currency)" :icon="Scale" :tone="netWorth.netWorthMinor >= 0 ? 'mint' : 'rose'" :hint="changeHint" />
        <StatTile label="Total assets" :value="money(netWorth.totalAssetsMinor, currency)" :icon="TrendingUp" tone="sky" />
        <StatTile label="Total liabilities" :value="money(netWorth.totalLiabilitiesMinor, currency)" :icon="Landmark" tone="rose" />
        <StatTile label="Liquid cash" :value="money(netWorth.liquidAssetsMinor, currency)" :icon="Wallet" tone="butter" hint="Accounts + linked assets" />
      </div>

      <p v-if="netWorth.warnings.length" class="pill-note" role="status">
        {{ netWorth.warnings[0] }}<template v-if="netWorth.warnings.length > 1"> (+{{ netWorth.warnings.length - 1 }} more)</template>
      </p>

      <!-- Trend -->
      <ClayCard padding="md">
        <div class="row-between" style="margin-bottom: 8px">
          <h2 class="section-title">Net worth trend</h2>
          <button type="button" class="text-link" @click="openSnapshotSheet()">Save snapshot</button>
        </div>
        <ClayChart v-if="trendRows.length >= 2" type="line" :data="trendChartData" :options="trendChartOptions" :height="200" aria-label="Net worth trend chart" />
        <div v-else class="small-empty">
          <p class="tiny">Save snapshots over time to see how your net worth moves. Daily snapshots are created automatically once you have accounts, assets or debts.</p>
          <button type="button" class="btn btn-soft btn-sm" @click="openSnapshotSheet()">Save a snapshot now</button>
        </div>
      </ClayCard>

      <!-- Breakdown -->
      <div class="breakdown-grid">
        <ClayCard padding="md">
          <h2 class="section-title" style="margin-bottom: 8px">What you own</h2>
          <div class="stack-sm">
            <div v-for="row in ownershipRows" :key="row.key" class="list-row">
              <div class="grow">
                <p class="list-title">{{ row.name }}</p>
                <p class="tiny">{{ row.type }}</p>
              </div>
              <span class="strong">{{ money(row.value_minor, currency) }}</span>
            </div>
            <p v-if="!ownershipRows.length" class="tiny">No accounts or assets included yet.</p>
          </div>
        </ClayCard>

        <ClayCard padding="md">
          <h2 class="section-title" style="margin-bottom: 8px">What you owe</h2>
          <div class="stack-sm">
            <div v-for="row in netWorth.breakdown.liabilities" :key="row.id" class="list-row">
              <div class="grow">
                <p class="list-title">{{ row.name }}</p>
                <p class="tiny">{{ titleCase(row.type) }}</p>
              </div>
              <span class="strong negative">{{ money(row.value_minor, currency) }}</span>
            </div>
            <p v-if="!netWorth.breakdown.liabilities.length" class="tiny">No active debt balances.</p>
          </div>
        </ClayCard>
      </div>

      <!-- Allocation -->
      <ClayCard v-if="netWorth.allocation.length" padding="md">
        <h2 class="section-title" style="margin-bottom: 8px">Asset allocation</h2>
        <div class="stack-sm">
          <div v-for="row in netWorth.allocation" :key="row.type">
            <div class="row-between" style="margin-bottom: 4px">
              <p class="list-title">{{ assetTypeLabel(row.type) }}</p>
              <span class="tiny">{{ Math.round(row.percent) }}% · {{ money(row.value_minor, currency) }}</span>
            </div>
            <ProgressBar :value="row.percent" :height="7" color="var(--lavender)" />
          </div>
        </div>
      </ClayCard>

      <!-- Assets -->
      <div class="section-head" style="margin: 2px 2px 0">
        <h2 class="section-title">Assets</h2>
        <span class="tiny">{{ assets.length }} total</span>
      </div>
      <div v-if="assets.length" class="stack-sm">
        <ClayCard v-for="asset in assets" :key="asset.id" padding="md" :class="{ 'is-dim': Number(asset.is_archived) === 1 }">
          <div class="row-start">
            <span class="icon-bubble" :style="{ background: '#E7D8F0', color: 'var(--tone-ink)' }">
              <component :is="assetIcon(asset.asset_type)" :size="19" />
            </span>
            <div class="grow">
              <div class="row-between" style="gap: 8px">
                <p class="list-title">{{ asset.name }}</p>
                <span class="strong">{{ money(assetDisplayMinor(asset), asset.currency) }}</span>
              </div>
              <p class="tiny">
                {{ assetTypeLabel(asset.asset_type) }} · {{ asset.currency }}
                <template v-if="asset.linked_account_id"> · Mirrors {{ linkedAccountName(asset.linked_account_id) }}</template>
                <template v-if="asset.acquisition_date"> · Acquired {{ date(asset.acquisition_date) }}</template>
                <template v-if="Number(asset.include_in_net_worth) === 0"> · Excluded</template>
                <template v-if="Number(asset.is_archived) === 1"> · Archived</template>
              </p>
              <p v-if="asset.description" class="tiny">{{ asset.description }}</p>
              <div class="chip-row" style="margin-top: 8px">
                <button v-if="!asset.linked_account_id" type="button" class="chip" @click="openValueSheet(asset)"><TrendingUp :size="13" /> Update value</button>
                <button type="button" class="chip" @click="openHistory(asset)"><History :size="13" /> History</button>
                <button type="button" class="chip" @click="openAssetSheet(asset)"><Pencil :size="13" /> Edit</button>
                <button type="button" class="chip" @click="toggleArchive(asset)"><Archive :size="13" /> {{ Number(asset.is_archived) === 1 ? 'Restore' : 'Archive' }}</button>
                <button type="button" class="chip chip--plain danger-link" @click="removeAsset(asset)"><Trash2 :size="13" /> Delete</button>
              </div>
            </div>
          </div>
        </ClayCard>
      </div>
      <ClayCard v-else padding="lg">
        <EmptyState :icon="Landmark" title="No assets yet" text="Add property, a vehicle, investments or valuables. Account balances are already counted from Accounts." action-label="Add asset" @action="openAssetSheet()" />
      </ClayCard>

      <!-- Snapshots -->
      <div class="section-head" style="margin: 6px 2px 0">
        <h2 class="section-title">Saved snapshots</h2>
        <button type="button" class="text-link" @click="openSnapshotSheet()">Save snapshot</button>
      </div>
      <ClayCard v-if="snapshots.length" padding="sm">
        <div v-for="row in snapshotList" :key="row.id" class="list-row">
          <div class="grow">
            <p class="list-title">{{ money(row.net_worth_minor, row.currency) }}</p>
            <p class="tiny">{{ date(row.snapshot_date) }} · {{ titleCase(row.period_type) }}<template v-if="row.note"> · {{ row.note }}</template></p>
          </div>
          <button type="button" class="icon-btn icon-btn--sm" aria-label="Delete snapshot" @click="removeSnapshot(row)"><Trash2 :size="15" /></button>
        </div>
      </ClayCard>
      <ClayCard v-else padding="md">
        <p class="tiny">No snapshots saved yet.</p>
      </ClayCard>
    </div>

    <!-- Asset sheet -->
    <ClaySheet v-model="assetSheetOpen" :title="editingAsset ? 'Edit asset' : 'Add asset'" subtitle="Assets can be standalone values or mirror an account balance.">
      <form class="stack-sm" novalidate @submit.prevent="submitAsset">
        <label class="field">
          <span class="field-label">Asset name</span>
          <input v-model.trim="assetForm.name" class="field-input" type="text" maxlength="80" placeholder="e.g. House and lot, Car, Stocks" />
        </label>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Type</span>
            <select v-model="assetForm.asset_type" class="field-select">
              <option v-for="item in ASSET_TYPES" :key="item.value" :value="item.value">{{ item.label }}</option>
            </select>
          </label>
          <label class="field">
            <span class="field-label">Currency</span>
            <select v-model="assetForm.currency" class="field-select" :disabled="Boolean(linkedAccount)">
              <option v-for="code in COMMON_CURRENCIES" :key="code" :value="code">{{ code }}</option>
            </select>
          </label>
        </div>
        <label class="field">
          <span class="field-label">Linked account (optional)</span>
          <select v-model="assetForm.linked_account_id" class="field-select">
            <option value="">None — standalone asset</option>
            <option v-for="account in accounts" :key="account.id" :value="account.id">{{ account.name }} ({{ account.currency }})</option>
          </select>
          <span class="field-hint">Linked assets automatically mirror that account's balance and are never counted twice.</span>
        </label>
        <label class="field">
          <span class="field-label">Current value ({{ assetForm.currency }})</span>
          <input v-model="assetForm.value" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" :disabled="Boolean(linkedAccount)" placeholder="0.00" />
        </label>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Acquisition date (optional)</span>
            <input v-model="assetForm.acquisition_date" class="field-input" type="date" />
          </label>
          <label class="field">
            <span class="field-label">Description (optional)</span>
            <input v-model.trim="assetForm.description" class="field-input" type="text" maxlength="120" />
          </label>
        </div>
        <label class="switch-row">
          <div class="switch-copy">
            <span class="switch-title">Include in net worth</span>
            <span class="tiny">Turn off for assets you want to track but exclude from totals.</span>
          </div>
          <input v-model="assetForm.include_in_net_worth" type="checkbox" />
        </label>
        <p v-if="formError" class="form-error" role="alert">{{ formError }}</p>
      </form>
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="assetSheetOpen = false">Cancel</button>
        <button type="button" class="btn btn-primary" :disabled="saving" @click="submitAsset">{{ saving ? 'Saving…' : 'Save asset' }}</button>
      </template>
    </ClaySheet>

    <!-- Valuation sheet -->
    <ClaySheet v-model="valueSheetOpen" :title="`Update value · ${valueAsset?.name || ''}`" subtitle="Each valuation is kept in the asset's history.">
      <form class="stack-sm" novalidate @submit.prevent="submitValue">
        <div class="field-row">
          <label class="field">
            <span class="field-label">New value ({{ valueAsset?.currency }})</span>
            <input v-model="valueForm.value" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" />
          </label>
          <label class="field">
            <span class="field-label">Valuation date</span>
            <input v-model="valueForm.recorded_date" class="field-input" type="date" />
          </label>
        </div>
        <label class="field">
          <span class="field-label">Note (optional)</span>
          <input v-model.trim="valueForm.note" class="field-input" type="text" maxlength="120" placeholder="e.g. Annual appraisal" />
        </label>
        <p v-if="formError" class="form-error" role="alert">{{ formError }}</p>
      </form>
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="valueSheetOpen = false">Cancel</button>
        <button type="button" class="btn btn-primary" :disabled="saving" @click="submitValue">{{ saving ? 'Saving…' : 'Update value' }}</button>
      </template>
    </ClaySheet>

    <!-- History sheet -->
    <ClaySheet v-model="historySheetOpen" :title="`Valuation history · ${historyAsset?.name || ''}`">
      <div v-if="historyRows.length" class="stack-sm">
        <div v-for="row in historyRows" :key="row.id" class="list-row">
          <div class="grow">
            <p class="list-title">{{ money(row.value_minor, historyAsset?.currency) }}</p>
            <p class="tiny">{{ date(row.recorded_date) }}<template v-if="row.note"> · {{ row.note }}</template></p>
          </div>
        </div>
      </div>
      <p v-else class="tiny">No valuation history yet.</p>
    </ClaySheet>

    <!-- Snapshot sheet -->
    <ClaySheet v-model="snapshotSheetOpen" title="Save net worth snapshot" subtitle="Use snapshots to track your progress over time.">
      <form class="stack-sm" novalidate @submit.prevent="submitSnapshot">
        <div class="field-row">
          <label class="field">
            <span class="field-label">Snapshot date</span>
            <input v-model="snapshotForm.date" class="field-input" type="date" />
          </label>
          <label class="field">
            <span class="field-label">Period</span>
            <select v-model="snapshotForm.period_type" class="field-select">
              <option value="manual">Manual</option>
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
              <option value="yearly">Yearly</option>
            </select>
          </label>
        </div>
        <label class="field">
          <span class="field-label">Note (optional)</span>
          <input v-model.trim="snapshotForm.note" class="field-input" type="text" maxlength="120" />
        </label>
        <p v-if="formError" class="form-error" role="alert">{{ formError }}</p>
      </form>
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="snapshotSheetOpen = false">Cancel</button>
        <button type="button" class="btn btn-primary" :disabled="saving" @click="submitSnapshot">{{ saving ? 'Saving…' : 'Save snapshot' }}</button>
      </template>
    </ClaySheet>
  </q-page>
</template>

<script setup>
import { ref, reactive, computed, onMounted, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  Plus, Scale, TrendingUp, Landmark, Wallet, Pencil, History, Archive, Trash2, Home, Car, Gem, Coins
} from 'lucide-vue-next'
import PageHeader from 'src/components/PageHeader.vue'
import ClayCard from 'src/components/ClayCard.vue'
import ClaySheet from 'src/components/ClaySheet.vue'
import ClayChart from 'src/components/ClayChart.vue'
import StatTile from 'src/components/StatTile.vue'
import EmptyState from 'src/components/EmptyState.vue'
import ProgressBar from 'src/components/ProgressBar.vue'
import { useUiStore } from 'src/stores/ui'
import { useFinanceFormat, COMMON_CURRENCIES } from 'src/composables/useFinanceFormat'
import { todayISO } from 'src/utils/dates'
import { toMajor } from 'src/utils/money'
import { listAccounts, reportingCurrency } from 'src/services/AccountService'
import {
  ASSET_TYPES, getNetWorth, snapshotNetWorth, listSnapshots, deleteSnapshot, saveAsset, recordAssetValue,
  setAssetArchived, deleteAssetById, listAssetHistory
} from 'src/services/NetWorthService'

const router = useRouter()
const ui = useUiStore()
const { money, date } = useFinanceFormat()

const loading = ref(true)
const loaded = ref(false)
const saving = ref(false)
const formError = ref('')
const currency = reportingCurrency()
const today = todayISO()

function blankNetWorth() {
  return {
    currency, totalAssetsMinor: 0, totalLiabilitiesMinor: 0, netWorthMinor: 0,
    accountTotalMinor: 0, unlinkedAssetTotalMinor: 0, linkedAssetTotalMinor: 0, liquidAssetsMinor: 0,
    breakdown: { accounts: [], assets: [], liabilities: [] }, assets: [], warnings: [], allocation: [],
    hasPrevious: false, changeMinor: 0, changePercent: null
  }
}

const netWorth = ref(blankNetWorth())
const snapshots = ref([])
const accounts = ref([])
const historyRows = ref([])

const assets = computed(() => netWorth.value.assets || [])
const snapshotList = computed(() => [...snapshots.value].reverse().slice(0, 12))
const trendRows = computed(() => snapshots.value.filter(row => row.currency === currency))
const changeHint = computed(() => {
  if (!netWorth.value.hasPrevious) return 'No previous snapshot yet'
  const pct = netWorth.value.changePercent
  const sign = netWorth.value.changeMinor >= 0 ? '+' : '−'
  return `${sign}${money(Math.abs(netWorth.value.changeMinor), currency)}${pct === null ? '' : ` (${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%)`} since last snapshot`
})
const ownershipRows = computed(() => {
  const rows = []
  for (const account of netWorth.value.breakdown.accounts || []) {
    rows.push({ key: `account-${account.id}`, name: account.name, type: 'Account', value_minor: account.value_minor })
  }
  for (const asset of netWorth.value.breakdown.assets || []) {
    rows.push({ key: `asset-${asset.id}`, name: asset.name, type: assetTypeLabel(asset.type), value_minor: asset.value_minor })
  }
  return rows.sort((a, b) => b.value_minor - a.value_minor)
})

const trendChartData = computed(() => ({
  labels: trendRows.value.map(row => String(row.snapshot_date).slice(5)),
  datasets: [{
    label: 'Net worth',
    data: trendRows.value.map(row => toMajor(row.net_worth_minor, row.currency)),
    borderColor: '#A97862',
    backgroundColor: 'rgba(169, 120, 98, 0.12)',
    fill: true,
    tension: 0.35,
    pointRadius: 2
  }]
}))
const trendChartOptions = { plugins: { legend: { display: false } }, scales: { y: { ticks: { maxTicksLimit: 5 } } } }

const assetSheetOpen = ref(false)
const editingAsset = ref(null)
const assetForm = reactive({
  name: '', asset_type: 'other', currency, value: '', linked_account_id: '',
  acquisition_date: '', description: '', include_in_net_worth: true
})
const linkedAccount = computed(() => accounts.value.find(item => Number(item.id) === Number(assetForm.linked_account_id)) || null)

const valueSheetOpen = ref(false)
const valueAsset = ref(null)
const valueForm = reactive({ value: '', recorded_date: today, note: '' })

const historySheetOpen = ref(false)
const historyAsset = ref(null)

const snapshotSheetOpen = ref(false)
const snapshotForm = reactive({ date: today, period_type: 'manual', note: '' })

function goBack() { router.push('/finance') }
function titleCase(value) { return String(value || '').replace(/_/g, ' ').replace(/\b\w/g, ch => ch.toUpperCase()) }
function assetTypeLabel(value) { return ASSET_TYPES.find(item => item.value === value)?.label || 'Other Asset' }
function assetIcon(type) {
  if (type === 'real_estate') return Home
  if (type === 'vehicle') return Car
  if (type === 'valuables' || type === 'investment') return Gem
  return Coins
}
function linkedAccountName(id) {
  return accounts.value.find(item => Number(item.id) === Number(id))?.name || 'linked account'
}
function assetDisplayMinor(asset) {
  if (!asset.linked_account_id) return Number(asset.value_minor) || 0
  const account = accounts.value.find(item => Number(item.id) === Number(asset.linked_account_id))
  return Number(account?.current_balance_minor) || 0
}

async function load({ silent = false } = {}) {
  if (!silent) loading.value = true
  try {
    const [worth, snapshotRows, accountRows] = await Promise.all([
      getNetWorth({ asOf: today }),
      listSnapshots(24),
      listAccounts({ includeArchived: true })
    ])
    netWorth.value = worth
    snapshots.value = snapshotRows
    accounts.value = accountRows
    loaded.value = true
  } catch (error) {
    console.error('[Dawn Planner] Net worth load failed:', error)
    if (!silent) ui.notify(error?.message || 'Net worth could not be loaded.', 'error')
  } finally {
    if (!silent) loading.value = false
  }
}

function openAssetSheet(asset = null) {
  editingAsset.value = asset
  formError.value = ''
  if (asset) {
    Object.assign(assetForm, {
      name: asset.name || '',
      asset_type: asset.asset_type || 'other',
      currency: asset.currency || currency,
      value: String(toMajor(asset.value_minor, asset.currency || currency)),
      linked_account_id: asset.linked_account_id ?? '',
      acquisition_date: asset.acquisition_date || '',
      description: asset.description || '',
      include_in_net_worth: Number(asset.include_in_net_worth) !== 0
    })
  } else {
    Object.assign(assetForm, {
      name: '', asset_type: 'other', currency, value: '', linked_account_id: '',
      acquisition_date: '', description: '', include_in_net_worth: true
    })
  }
  assetSheetOpen.value = true
}

async function submitAsset() {
  formError.value = ''
  saving.value = true
  try {
    const payload = {
      name: assetForm.name,
      asset_type: assetForm.asset_type,
      currency: linkedAccount.value ? linkedAccount.value.currency : assetForm.currency,
      value: assetForm.value === '' ? '0' : assetForm.value,
      linked_account_id: assetForm.linked_account_id || null,
      acquisition_date: assetForm.acquisition_date || null,
      description: assetForm.description,
      include_in_net_worth: assetForm.include_in_net_worth
    }
    await saveAsset(payload, { id: editingAsset.value?.id ?? null })
    assetSheetOpen.value = false
    await load({ silent: true })
  } catch (error) {
    formError.value = error?.message || 'Could not save the asset.'
  } finally {
    saving.value = false
  }
}

async function toggleArchive(asset) {
  try {
    await setAssetArchived(asset.id, Number(asset.is_archived) !== 1)
    await load({ silent: true })
  } catch (error) {
    ui.notify(error?.message || 'Could not update the asset.', 'error')
  }
}

async function removeAsset(asset) {
  try {
    await deleteAssetById(asset.id)
    await load({ silent: true })
  } catch (error) {
    ui.notify(error?.message || 'Could not delete the asset.', 'error')
  }
}

function openValueSheet(asset) {
  formError.value = ''
  valueAsset.value = asset
  Object.assign(valueForm, {
    value: String(toMajor(asset.value_minor, asset.currency)),
    recorded_date: today,
    note: ''
  })
  valueSheetOpen.value = true
}

async function submitValue() {
  formError.value = ''
  saving.value = true
  try {
    await recordAssetValue(valueAsset.value.id, { ...valueForm })
    valueSheetOpen.value = false
    await load({ silent: true })
  } catch (error) {
    formError.value = error?.message || 'Could not update the value.'
  } finally {
    saving.value = false
  }
}

async function openHistory(asset) {
  historyAsset.value = asset
  historyRows.value = []
  historySheetOpen.value = true
  try {
    historyRows.value = await listAssetHistory(asset.id)
  } catch (error) {
    ui.notify(error?.message || 'Could not load the valuation history.', 'error')
  }
}

function openSnapshotSheet() {
  formError.value = ''
  Object.assign(snapshotForm, { date: today, period_type: 'manual', note: '' })
  snapshotSheetOpen.value = true
}

async function submitSnapshot() {
  formError.value = ''
  saving.value = true
  try {
    await snapshotNetWorth({ date: snapshotForm.date, period_type: snapshotForm.period_type, note: snapshotForm.note })
    snapshotSheetOpen.value = false
    await load({ silent: true })
  } catch (error) {
    formError.value = error?.message || 'Could not save the snapshot.'
  } finally {
    saving.value = false
  }
}

async function removeSnapshot(row) {
  try {
    await deleteSnapshot(row.id)
    await load({ silent: true })
  } catch (error) {
    ui.notify(error?.message || 'Could not delete the snapshot.', 'error')
  }
}

watch(() => ui.tick, () => load({ silent: true }))
onMounted(() => load())
</script>

<style scoped>
.page-loading { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 36px 16px; }
.stat-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; }
.breakdown-grid { display: grid; gap: 12px; }
.list-row { display: flex; align-items: center; gap: 10px; padding: 8px 2px; }
.stack-sm .list-row + .list-row { border-top: 1px solid var(--border-soft); }
.is-dim { opacity: 0.62; }
.danger-link { color: var(--negative); }
.chip { display: inline-flex; align-items: center; gap: 4px; }
.small-empty { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; }
</style>
