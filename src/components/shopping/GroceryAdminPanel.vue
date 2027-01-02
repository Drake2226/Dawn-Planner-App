<template>
  <div class="stack">
    <ClayCard padding="md">
      <div class="row-between" style="gap: 8px; flex-wrap: wrap; align-items: flex-start">
        <div>
          <p class="eyebrow">Local administrator</p>
          <h2 class="section-title" style="margin-top: 2px">Grocery provider & coverage status</h2>
          <p class="tiny" style="margin-top: 3px; line-height: 1.45">
            Provider keys stay on the server gateway. This device stores only status, quota metadata and sync logs. Local moderation is device-admin only; shared multi-user admin needs separate accounts and backend.
          </p>
        </div>
        <div class="row-center" style="gap: 6px; flex-wrap: wrap">
          <button type="button" class="btn btn-soft btn-sm" :disabled="loading" @click="loadAll">
            <LoaderCircle v-if="loading" :size="14" class="spin" /><RefreshCw v-else :size="14" /> Refresh status
          </button>
          <button type="button" class="btn btn-ghost btn-sm" :disabled="coverageBusy" @click="syncCoverage">
            <LoaderCircle v-if="coverageBusy" :size="14" class="spin" /><CloudDownload v-else :size="14" /> Sync AZ Labs coverage
          </button>
        </div>
      </div>
      <p v-if="gatewayError" class="tiny" style="margin-top: 8px; line-height: 1.45">{{ gatewayError }}</p>
      <p v-if="coverageMessage" class="tiny" style="margin-top: 8px; line-height: 1.45">{{ coverageMessage }}</p>

      <div class="admin-provider-list">
        <div v-for="provider in providers" :key="provider.provider_name" class="admin-provider">
          <div class="row-between" style="gap: 8px; flex-wrap: wrap; align-items: flex-start">
            <div class="grow" style="min-width: 0">
              <p class="strong" style="font-size: 0.84rem">{{ providerLabel(provider.provider_name) }}</p>
              <p class="tiny" style="margin-top: 2px; line-height: 1.4">{{ provider.provider_type }} · credentials: {{ provider.credential_location }}</p>
            </div>
            <div class="row-center" style="gap: 5px; flex-wrap: wrap">
              <span class="badge" :class="provider.enabled ? 'badge--mint' : 'badge--pastel'">{{ provider.enabled ? 'Enabled' : 'Disabled' }}</span>
              <span class="badge" :class="providerStatusClass(provider.integration_status)">{{ statusLabel(provider.integration_status) }}</span>
            </div>
          </div>
          <div v-if="provider.quota" class="admin-quota">
            <span class="tiny">Today {{ provider.quota.daily_used ?? 0 }} / {{ provider.quota.daily_limit ?? '—' }}</span>
            <span class="tiny">Month {{ provider.quota.monthly_used ?? 0 }} / {{ provider.quota.monthly_limit ?? '—' }}</span>
            <span v-if="provider.quota.credits_charged !== undefined" class="tiny">Credits {{ provider.quota.credits_charged }}</span>
          </div>
          <p v-if="provider.server?.permanent_archive_allowed === false" class="tiny" style="margin-top: 5px; line-height: 1.4">Short-lived cache only; permanent local price archiving is not permitted for this provider.</p>
          <p v-if="provider.message" class="tiny" style="margin-top: 5px; line-height: 1.4">{{ provider.message }}</p>
          <p class="tiny" style="margin-top: 4px">Last success: {{ provider.last_successful_sync || 'Never' }}<template v-if="provider.last_error"> · Last error: {{ provider.last_error }}</template></p>
        </div>
      </div>
    </ClayCard>

    <ClayCard padding="md">
      <div class="row-between" style="gap: 8px; flex-wrap: wrap; margin-bottom: 7px">
        <div>
          <h2 class="section-title">Retailer management</h2>
          <p class="tiny" style="margin-top: 2px">12 supported retailers with honest API/fallback status.</p>
        </div>
        <span class="badge badge--pastel">{{ retailers.length }} retailers</span>
      </div>
      <div class="admin-retailer-list">
        <div v-for="retailer in retailers" :key="retailer.id" class="admin-retailer">
          <span class="admin-retailer__dot" :style="{ background: retailer.color || '#E3DEE2' }"></span>
          <div class="grow" style="min-width: 0">
            <p class="strong" style="font-size: 0.8rem">{{ retailer.name }}</p>
            <p class="tiny">{{ integrationStatusLabel(retailer.integration_status) }} · {{ retailer.branch_count }} branch{{ retailer.branch_count === 1 ? '' : 'es' }}<template v-if="retailer.source_providers?.length"> · {{ retailer.source_providers.join(', ') }}</template></p>
            <p v-if="retailer.notes" class="tiny" style="margin-top: 2px; line-height: 1.4">{{ retailer.notes }}</p>
          </div>
        </div>
      </div>
    </ClayCard>

    <ClayCard padding="md">
      <div class="row-between" style="gap: 8px; flex-wrap: wrap; margin-bottom: 7px">
        <div>
          <h2 class="section-title">Price reports moderation</h2>
          <p class="tiny" style="margin-top: 2px">Pending user reports never become verified automatically.</p>
        </div>
        <span class="badge" :class="pendingReports.length ? 'badge--butter' : 'badge--pastel'">{{ pendingReports.length }} pending</span>
      </div>
      <p v-if="!pendingReports.length" class="tiny">No pending price reports.</p>
      <div v-else class="stack-sm">
        <div v-for="report in pendingReports" :key="report.id" class="admin-report">
          <div class="row-between" style="gap: 8px; flex-wrap: wrap; align-items: flex-start">
            <div class="grow" style="min-width: 0">
              <p class="strong" style="font-size: 0.82rem">{{ report.product_name }}<template v-if="report.variant_label"> · {{ report.variant_label }}</template> — {{ money(report.price_minor) }}</p>
              <p class="tiny">{{ report.store_name || report.branch_name || 'No branch selected' }} · {{ report.quantity }} {{ report.unit }} · observed {{ report.observation_date }}</p>
              <p v-if="report.promotional_price_minor" class="tiny">Promotional: {{ money(report.promotional_price_minor) }}</p>
              <p v-if="report.receipt_image_ref || report.shelf_image_ref" class="tiny">Photo evidence attached locally</p>
              <p v-if="report.verification_note" class="tiny">Note: {{ report.verification_note }}</p>
            </div>
          </div>
          <div class="row-center" style="gap: 6px; flex-wrap: wrap; justify-content: flex-start; margin-top: 7px">
            <button type="button" class="btn btn-primary btn-sm" :disabled="busyId === report.id" @click="review(report, 'verified')"><Check :size="13" /> Verify</button>
            <button type="button" class="btn btn-soft btn-sm" :disabled="busyId === report.id" @click="review(report, 'needs_evidence')"><FileQuestion :size="13" /> Request evidence</button>
            <button type="button" class="btn btn-ghost btn-sm" :disabled="busyId === report.id" @click="review(report, 'rejected')">Reject</button>
          </div>
        </div>
      </div>
    </ClayCard>

    <ClayCard padding="md">
      <div class="row-between" style="gap: 8px; flex-wrap: wrap; margin-bottom: 7px">
        <h2 class="section-title">Product mappings & duplicates</h2>
        <span class="badge badge--pastel">{{ mappings.length }} mapping{{ mappings.length === 1 ? '' : 's' }}</span>
      </div>
      <p v-if="!mappings.length" class="tiny">No retailer product mappings saved yet. Mappings are created by barcode/name matches or manual corrections.</p>
      <div v-else class="stack-sm">
        <div v-for="mapping in mappings.slice(0, 12)" :key="mapping.id" class="admin-mapping">
          <div class="grow" style="min-width: 0">
            <p class="strong" style="font-size: 0.78rem">{{ mapping.external_product_name || mapping.external_product_id }}</p>
            <p class="tiny">{{ mapping.retailer_name }} → {{ mapping.product_name || 'Unmatched variant' }} · {{ mapping.match_method }} · {{ Math.round((mapping.match_confidence || 0) * 100) }}%</p>
          </div>
          <span class="badge" :class="mapping.variant_id ? 'badge--mint' : 'badge--butter'">{{ mapping.variant_id ? 'Mapped' : 'Needs match' }}</span>
        </div>
      </div>
    </ClayCard>

    <ClayCard padding="md">
      <h2 class="section-title" style="margin-bottom: 7px">Recent provider sync logs</h2>
      <p v-if="!logs.length" class="tiny">No provider requests logged yet.</p>
      <div v-else class="stack-sm">
        <div v-for="(entry, index) in logs.slice(0, 20)" :key="`${entry.at || entry.created_at}-${index}`" class="admin-log">
          <span class="badge" :class="entry.status === 'ok' ? 'badge--mint' : 'badge--peach'">{{ entry.status }}</span>
          <div class="grow" style="min-width: 0">
            <p class="tiny"><strong>{{ entry.provider || entry.provider_name }}</strong> · {{ entry.action }} · {{ entry.http_status || '—' }} · {{ entry.duration_ms || 0 }} ms</p>
            <p class="tiny" style="overflow-wrap: anywhere">{{ entry.message }}</p>
            <p class="tiny">{{ formatWhen(entry.at || entry.created_at) }}</p>
          </div>
        </div>
      </div>
    </ClayCard>
  </div>
</template>

<script setup>
import { onMounted, ref } from 'vue'
import { Check, CloudDownload, FileQuestion, LoaderCircle, RefreshCw } from 'lucide-vue-next'
import ClayCard from 'src/components/ClayCard.vue'
import { useUiStore } from 'src/stores/ui'
import { formatMoney } from 'src/utils/money'
import { integrationStatusLabel } from 'src/utils/shopping/retailers'
import * as shoppingRepo from 'src/database/repositories/shoppingRepository'
import {
  getProviderIntegrationStatus, getProviderLogs, syncAzLabsStoreCoverage
} from 'src/services/shopping/groceryProviderService'
import { reviewCommunitySubmission } from 'src/services/shopping/groceryPriceService'

const ui = useUiStore()
const loading = ref(false)
const coverageBusy = ref(false)
const coverageMessage = ref('')
const gatewayError = ref('')
const providers = ref([])
const logs = ref([])
const retailers = ref([])
const mappings = ref([])
const pendingReports = ref([])
const busyId = ref(null)

function providerLabel(key) {
  return {
    azlabs: 'AZ Labs Grocery API',
    apihubph: 'API Hub PH — SM Markets',
    open_prices: 'Open Prices (Open Food Facts)',
    community: 'Local community / receipts',
    government_reference: 'Government reference (DTI / PSA / DA)'
  }[key] || key
}
function statusLabel(value) {
  return {
    live: 'Live', configured: 'Configured', supported_pending_key: 'Key required',
    disabled: 'Disabled', unavailable: 'Unavailable'
  }[value] || value || 'Unavailable'
}
function providerStatusClass(value) {
  if (value === 'live' || value === 'configured') return 'badge--mint'
  if (value === 'supported_pending_key') return 'badge--butter'
  return 'badge--pastel'
}
function money(value) {
  return formatMoney(Number(value) || 0, 'PHP')
}
function formatWhen(value) {
  if (!value) return ''
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return String(value).slice(0, 16)
  return date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

async function loadAll() {
  loading.value = true
  gatewayError.value = ''
  try {
    const status = await getProviderIntegrationStatus().catch(error => ({ providers: [], gatewayError: String(error?.message || '') }))
    providers.value = status.providers || []
    gatewayError.value = status.gatewayConfigured ? '' : (status.gatewayError || 'Grocery gateway is not configured. Local-only providers remain available.')
    const [retailerRows, mappingRows, reports, logRows] = await Promise.all([
      shoppingRepo.listGroceryRetailers(),
      shoppingRepo.listRetailerProductMappings({ limit: 100 }),
      shoppingRepo.listCommunitySubmissions({ status: 'pending', limit: 100 }),
      getProviderLogs().catch(() => [])
    ])
    retailers.value = retailerRows
    mappings.value = mappingRows
    pendingReports.value = reports
    logs.value = logRows
  } finally {
    loading.value = false
  }
}

async function syncCoverage() {
  if (coverageBusy.value) return
  coverageBusy.value = true
  coverageMessage.value = ''
  try {
    const result = await syncAzLabsStoreCoverage()
    coverageMessage.value = result.ok
      ? `AZ Labs ${result.plan} plan directory listed ${result.count} retailers and matched ${result.matched.length} to the 12-retailer registry.`
      : result.message
    if (result.ok) await loadAll()
  } finally {
    coverageBusy.value = false
  }
}

async function review(report, decision) {
  if (busyId.value) return
  busyId.value = report.id
  try {
    await reviewCommunitySubmission(report.id, {
      decision,
      note: decision === 'verified'
        ? 'Verified by local administrator in Dawn Planner'
        : decision === 'needs_evidence'
          ? 'Additional receipt or shelf-label evidence requested'
          : 'Rejected by local administrator in Dawn Planner',
      reviewedBy: 'local-admin'
    })
    ui.notify(decision === 'verified' ? 'Report verified and saved as an observation' : decision === 'needs_evidence' ? 'Evidence requested' : 'Report rejected', decision === 'rejected' ? 'info' : 'success')
    await loadAll()
  } catch (error) {
    ui.notify(String(error?.message || 'Could not review this report.'), 'error')
  } finally {
    busyId.value = null
  }
}

onMounted(loadAll)
</script>

<style scoped>
.admin-provider-list, .admin-retailer-list {
  display: grid;
  gap: 8px;
  margin-top: 10px;
}
.admin-provider, .admin-retailer, .admin-report, .admin-mapping, .admin-log {
  padding: 9px 10px;
  border-radius: 15px;
  background: var(--surface-muted);
}
.admin-retailer, .admin-log {
  display: flex;
  align-items: flex-start;
  gap: 8px;
}
.admin-retailer__dot {
  width: 22px;
  height: 22px;
  border-radius: 8px;
  flex-shrink: 0;
  margin-top: 1px;
}
.admin-quota {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 6px;
}
</style>
