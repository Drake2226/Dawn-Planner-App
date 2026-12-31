<template>
  <q-page class="page page--with-fab">
    <PageHeader title="Receipt Scanner" subtitle="Snap or import receipts, review the details, then record the expense." :back="true" @back="goBack">
      <template #actions>
        <button type="button" class="icon-btn icon-btn--primary" aria-label="Add manual receipt" @click="openManualSheet()">
          <Plus :size="21" />
        </button>
      </template>
    </PageHeader>

    <input ref="fileInput" class="sr-only" type="file" accept="image/*,application/pdf" @change="onFileChosen" />
    <input ref="cameraInput" class="sr-only" type="file" accept="image/*" capture="environment" @change="onFileChosen" />

    <div class="quick-actions">
      <button type="button" class="btn btn-soft" :disabled="importing" @click="fileInput?.click()">
        <Upload :size="16" /> {{ importing ? 'Importing…' : 'Upload image or PDF' }}
      </button>
      <button type="button" class="btn btn-soft" :disabled="importing" @click="cameraInput?.click()">
        <Camera :size="16" /> Take photo
      </button>
      <button type="button" class="btn btn-ghost" @click="openManualSheet()">
        <Pencil :size="16" /> Type it in
      </button>
    </div>
    <p class="tiny" style="margin: 8px 2px 12px">
      Files stay on this device. Text extraction runs offline on pasted or scanned text and is only a suggestion — always review before confirming.
    </p>

    <div class="chip-row wrap" style="margin-bottom: 12px">
      <button
        v-for="option in filterOptions"
        :key="option.value"
        type="button"
        class="chip"
        :class="{ 'chip--active': filter === option.value }"
        @click="filter = option.value"
      >
        {{ option.label }}<template v-if="option.count !== null"> · {{ option.count }}</template>
      </button>
    </div>

    <div v-if="loading && !loaded" class="page-loading">
      <div class="boot-spinner"></div>
      <p class="tiny">Loading receipts…</p>
    </div>

    <div v-else class="stack">
      <div class="stat-grid">
        <StatTile label="Needs review" :value="summary.pending" :icon="ScanLine" tone="butter" />
        <StatTile label="Confirmed" :value="summary.counts.confirmed" :icon="BadgeCheck" tone="mint" />
        <StatTile label="All receipts" :value="totalCount" :icon="ReceiptText" tone="sky" />
        <StatTile label="Discarded" :value="summary.counts.discarded" :icon="Archive" tone="lavender" />
      </div>

      <div v-if="filteredReceipts.length" class="stack-sm">
        <ClayCard v-for="receipt in filteredReceipts" :key="receipt.id" padding="md">
          <div class="row-start">
            <span class="icon-bubble" :style="{ background: statusBg(receipt.status), color: 'var(--tone-ink)' }">
              <component :is="receipt.mime_type === 'application/pdf' ? FileText : ReceiptText" :size="19" />
            </span>
            <div class="grow">
              <div class="row-between" style="gap: 8px">
                <p class="list-title">{{ receipt.merchant || receipt.file_name || 'Untitled receipt' }}</p>
                <span class="strong">{{ receipt.total_minor !== null ? money(receipt.total_minor, receipt.currency) : 'No total yet' }}</span>
              </div>
              <p class="tiny">
                {{ statusLabel(receipt.status) }}
                <template v-if="receipt.transaction_date"> · {{ date(receipt.transaction_date) }}</template>
                <template v-if="receipt.category"> · {{ receipt.category }}</template>
                · {{ receipt.currency }}
              </p>
              <p v-if="receipt.file_name" class="tiny">{{ receipt.file_name }}</p>
              <div class="chip-row" style="margin-top: 8px">
                <button type="button" class="chip" @click="openReview(receipt.id)">
                  <component :is="receipt.status === 'confirmed' ? History : Pencil" :size="13" />
                  {{ receipt.status === 'confirmed' ? 'View' : receipt.status === 'discarded' ? 'View' : 'Review' }}
                </button>
                <button v-if="receipt.status !== 'confirmed' && receipt.status !== 'discarded'" type="button" class="chip" @click="discardFromList(receipt)">
                  <X :size="13" /> Discard
                </button>
                <button v-if="receipt.status !== 'confirmed'" type="button" class="chip chip--plain danger-link" @click="removeFromList(receipt)">
                  <Trash2 :size="13" /> Delete
                </button>
              </div>
            </div>
          </div>
        </ClayCard>
      </div>
      <ClayCard v-else padding="lg">
        <EmptyState :icon="ReceiptText" :title="filter === 'all' ? 'No receipts yet' : 'Nothing here'" :text="filter === 'all' ? 'Import a photo or PDF, or type in a receipt to record an expense from it.' : 'Try another filter to see your receipts.'" :action-label="filter === 'all' ? 'Type a receipt' : ''" @action="openManualSheet()" />
      </ClayCard>
    </div>

    <!-- Manual receipt sheet -->
    <ClaySheet v-model="manualSheetOpen" title="Type in a receipt" subtitle="Enter the basics now and add line items during review.">
      <form class="stack-sm" novalidate @submit.prevent="submitManual">
        <label class="field">
          <span class="field-label">Merchant or store</span>
          <input v-model.trim="manualForm.merchant" class="field-input" type="text" maxlength="120" placeholder="e.g. Savemore Market" />
        </label>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Total ({{ manualForm.currency }})</span>
            <input v-model="manualForm.total" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" />
          </label>
          <label class="field">
            <span class="field-label">Date</span>
            <input v-model="manualForm.transaction_date" class="field-input" type="date" />
          </label>
        </div>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Category</span>
            <select v-model="manualForm.category" class="field-select">
              <option value="">Choose later</option>
              <option v-for="category in EXPENSE_CATEGORIES" :key="category" :value="category">{{ category }}</option>
            </select>
          </label>
          <label class="field">
            <span class="field-label">Currency</span>
            <select v-model="manualForm.currency" class="field-select">
              <option v-for="code in COMMON_CURRENCIES" :key="code" :value="code">{{ code }}</option>
            </select>
          </label>
        </div>
        <p v-if="formError" class="form-error" role="alert">{{ formError }}</p>
      </form>
      <template #footer>
        <button type="button" class="btn btn-ghost" @click="manualSheetOpen = false">Cancel</button>
        <button type="button" class="btn btn-primary" :disabled="saving" @click="submitManual">{{ saving ? 'Creating…' : 'Create draft' }}</button>
      </template>
    </ClaySheet>

    <!-- Review sheet -->
    <ClaySheet
      v-model="reviewSheetOpen"
      :title="reviewReceipt?.status === 'confirmed' ? 'Confirmed receipt' : 'Review receipt'"
      :subtitle="reviewReceipt ? `${statusLabel(reviewReceipt.status)} · ${reviewReceipt.file_name || 'Manual entry'}` : ''"
    >
      <div v-if="reviewReceipt" class="stack-sm">
        <div v-if="reviewReceipt.status === 'confirmed'" class="pill-note" role="status">
          <Check :size="15" style="flex-shrink: 0" />
          <span>Expense recorded{{ confirmAccountName ? ` from ${confirmAccountName}` : '' }}. Confirmed receipts are locked for your records.</span>
        </div>
        <div v-else-if="reviewReceipt.status === 'discarded'" class="pill-note" role="status">
          This receipt was discarded and can only be deleted.
        </div>

        <template v-if="reviewReceipt.status !== 'confirmed' && reviewReceipt.status !== 'discarded'">
          <div class="field-row">
            <label class="field">
              <span class="field-label">Merchant</span>
              <input v-model.trim="reviewForm.merchant" class="field-input" type="text" maxlength="120" />
            </label>
            <label class="field">
              <span class="field-label">Date</span>
              <input v-model="reviewForm.transaction_date" class="field-input" type="date" />
            </label>
          </div>
          <div class="field-row">
            <label class="field">
              <span class="field-label">Total ({{ reviewForm.currency }})</span>
              <input v-model="reviewForm.total" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" />
            </label>
            <label class="field">
              <span class="field-label">Currency</span>
              <select v-model="reviewForm.currency" class="field-select" @change="reviewForm.account_id = ''">
                <option v-for="code in COMMON_CURRENCIES" :key="code" :value="code">{{ code }}</option>
              </select>
            </label>
          </div>
          <div class="field-row">
            <label class="field">
              <span class="field-label">Subtotal</span>
              <input v-model="reviewForm.subtotal" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" />
            </label>
            <label class="field">
              <span class="field-label">Tax</span>
              <input v-model="reviewForm.tax" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" />
            </label>
            <label class="field">
              <span class="field-label">Discount</span>
              <input v-model="reviewForm.discount" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" />
            </label>
          </div>
          <div class="field-row">
            <label class="field">
              <span class="field-label">Category</span>
              <select v-model="reviewForm.category" class="field-select">
                <option value="">Other</option>
                <option v-for="category in EXPENSE_CATEGORIES" :key="category" :value="category">{{ category }}</option>
              </select>
            </label>
            <label class="field">
              <span class="field-label">Payment method</span>
              <input v-model.trim="reviewForm.payment_method" class="field-input" type="text" maxlength="60" placeholder="e.g. Cash, Card" />
            </label>
          </div>

          <label class="field">
            <span class="field-label">Receipt text (optional)</span>
            <textarea v-model="reviewForm.raw_text" class="field-input field-textarea" rows="4" placeholder="Paste receipt text here, then tap Extract details."></textarea>
          </label>
          <button type="button" class="btn btn-soft btn-sm" :disabled="processing" @click="extractFromText">
            <ScanLine :size="15" /> {{ processing ? 'Reading…' : 'Extract details from text' }}
          </button>
        </template>

        <div v-else-if="reviewReceipt.status === 'confirmed'">
          <div class="summary-grid">
            <div><p class="tiny">Merchant</p><p class="strong">{{ reviewReceipt.merchant || '—' }}</p></div>
            <div><p class="tiny">Total</p><p class="strong">{{ money(reviewReceipt.total_minor, reviewReceipt.currency) }}</p></div>
            <div><p class="tiny">Date</p><p class="strong">{{ date(reviewReceipt.transaction_date) }}</p></div>
            <div><p class="tiny">Category</p><p class="strong">{{ reviewReceipt.category || 'Other' }}</p></div>
          </div>
        </div>

        <!-- Line items -->
        <div class="row-between" style="margin-top: 4px">
          <p class="eyebrow">Line items</p>
          <button v-if="editable" type="button" class="text-link" @click="addItem()"><Plus :size="13" /> Add item</button>
        </div>
        <div v-if="reviewItems.length" class="stack-sm">
          <div v-for="(item, index) in reviewItems" :key="index" class="item-row">
            <input v-model.trim="item.description" class="field-input" type="text" maxlength="160" placeholder="Item description" :disabled="!editable" />
            <div class="item-numbers">
              <input v-model="item.quantity" class="field-input" type="text" inputmode="decimal" placeholder="Qty" aria-label="Quantity" :disabled="!editable" />
              <input v-model="item.unit_price" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="Unit price" aria-label="Unit price" :disabled="!editable" />
              <input v-model="item.total" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="Line total" aria-label="Line total" :disabled="!editable" />
              <button v-if="editable" type="button" class="icon-btn icon-btn--sm" aria-label="Remove item" @click="reviewItems.splice(index, 1)"><X :size="15" /></button>
            </div>
          </div>
        </div>
        <p v-else class="tiny">No line items. You can add them manually or paste receipt text and extract.</p>

        <!-- Confirm section -->
        <template v-if="editable">
          <div class="confirm-box">
            <p class="eyebrow">Record as expense</p>
            <div class="field-row">
              <label class="field">
                <span class="field-label">Expense date</span>
                <input v-model="reviewForm.confirm_date" class="field-input" type="date" />
              </label>
              <label class="field">
                <span class="field-label">Confirm category</span>
                <select v-model="reviewForm.confirm_category" class="field-select">
                  <option v-for="category in EXPENSE_CATEGORIES" :key="category" :value="category">{{ category }}</option>
                </select>
              </label>
            </div>
            <label class="field">
              <span class="field-label">Pay from account (optional)</span>
              <select v-model="reviewForm.account_id" class="field-select">
                <option value="">No account — record expense only</option>
                <option v-for="account in matchingAccounts" :key="account.id" :value="account.id">{{ account.name }} · {{ money(account.current_balance_minor, account.currency) }}</option>
              </select>
              <span class="field-hint">The expense is linked to this receipt and can only be reversed by voiding it in Finance.</span>
            </label>
          </div>
        </template>

        <p v-if="formError" class="form-error" role="alert">{{ formError }}</p>
      </div>
      <template #footer>
        <template v-if="editable">
          <button type="button" class="btn btn-ghost" @click="reviewSheetOpen = false">Close</button>
          <button type="button" class="btn btn-soft" :disabled="saving" @click="saveReview()">{{ saving ? 'Saving…' : 'Save draft' }}</button>
          <button type="button" class="btn btn-primary" :disabled="saving" @click="confirmReview()">{{ saving ? 'Recording…' : 'Confirm & record' }}</button>
        </template>
        <template v-else>
          <button type="button" class="btn btn-ghost" @click="reviewSheetOpen = false">Close</button>
          <button v-if="reviewReceipt?.status !== 'confirmed'" type="button" class="btn btn-danger" @click="removeFromReview()">Delete receipt</button>
        </template>
      </template>
    </ClaySheet>
  </q-page>
</template>

<script setup>
import { ref, reactive, computed, onMounted, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  Plus, Upload, Camera, Pencil, Trash2, Check, X, ScanLine, ReceiptText, FileText, BadgeCheck, Archive, History
} from 'lucide-vue-next'
import PageHeader from 'src/components/PageHeader.vue'
import ClayCard from 'src/components/ClayCard.vue'
import ClaySheet from 'src/components/ClaySheet.vue'
import StatTile from 'src/components/StatTile.vue'
import EmptyState from 'src/components/EmptyState.vue'
import { useUiStore } from 'src/stores/ui'
import { useFinanceFormat, COMMON_CURRENCIES } from 'src/composables/useFinanceFormat'
import { todayISO } from 'src/utils/dates'
import { toMajor } from 'src/utils/money'
import { EXPENSE_CATEGORIES } from 'src/utils/budgetCategories'
import { listAccounts, reportingCurrency } from 'src/services/AccountService'
import {
  listReceipts, getReceipt, importReceiptFile, createManualReceipt, processReceiptText, updateReceipt,
  confirmReceipt, discardReceipt, deleteReceipt, getReceiptSummary
} from 'src/services/ReceiptService'

const router = useRouter()
const ui = useUiStore()
const { money, date } = useFinanceFormat()
const currency = reportingCurrency()

const loading = ref(true)
const loaded = ref(false)
const saving = ref(false)
const processing = ref(false)
const importing = ref(false)
const formError = ref('')
const fileInput = ref(null)
const cameraInput = ref(null)

const receipts = ref([])
const accounts = ref([])
const summary = ref({ counts: { draft: 0, processing: 0, needs_review: 0, confirmed: 0, failed: 0, discarded: 0 }, pending: 0, confirmedByCurrency: {} })
const filter = ref('all')

const filterOptions = computed(() => [
  { value: 'all', label: 'All', count: receipts.value.length },
  { value: 'needs_review', label: 'Needs review', count: receipts.value.filter(row => ['needs_review', 'draft', 'processing', 'failed'].includes(row.status)).length },
  { value: 'confirmed', label: 'Confirmed', count: receipts.value.filter(row => row.status === 'confirmed').length },
  { value: 'discarded', label: 'Discarded', count: receipts.value.filter(row => row.status === 'discarded').length }
])
const totalCount = computed(() => receipts.value.length)
const filteredReceipts = computed(() => {
  if (filter.value === 'all') return receipts.value
  if (filter.value === 'needs_review') return receipts.value.filter(row => ['needs_review', 'draft', 'processing', 'failed'].includes(row.status))
  return receipts.value.filter(row => row.status === filter.value)
})

const manualSheetOpen = ref(false)
const manualForm = reactive({ merchant: '', total: '', transaction_date: todayISO(), category: '', currency })

const reviewSheetOpen = ref(false)
const reviewReceipt = ref(null)
const reviewItems = ref([])
const reviewForm = reactive({
  merchant: '', transaction_date: '', currency: 'PHP', total: '', subtotal: '', tax: '', discount: '',
  payment_method: '', category: '', raw_text: '', account_id: '', confirm_date: todayISO(), confirm_category: 'Other'
})

const editable = computed(() => Boolean(reviewReceipt.value && !['confirmed', 'discarded'].includes(reviewReceipt.value.status)))
const matchingAccounts = computed(() => accounts.value.filter(account => Number(account.is_active) === 1 && account.currency === reviewForm.currency))
const confirmAccountName = computed(() => {
  const id = reviewReceipt.value?.account_id
  if (!id) return ''
  return accounts.value.find(account => Number(account.id) === Number(id))?.name || ''
})

function goBack() { router.push('/finance') }
function statusLabel(status) {
  if (status === 'needs_review') return 'Needs review'
  if (status === 'confirmed') return 'Confirmed'
  if (status === 'discarded') return 'Discarded'
  if (status === 'draft') return 'Draft'
  if (status === 'processing') return 'Processing'
  if (status === 'failed') return 'Failed'
  return status || 'Draft'
}
function statusBg(status) {
  if (status === 'confirmed') return '#CDEBDD'
  if (status === 'discarded') return '#E5DCE9'
  if (status === 'needs_review') return '#FBE3C2'
  return '#D6E6F8'
}
function majorOrBlank(minor, cur) {
  return minor === null || minor === undefined ? '' : String(toMajor(minor, cur))
}

async function load({ silent = false } = {}) {
  if (!silent) loading.value = true
  try {
    const [receiptRows, summaryRow, accountRows] = await Promise.all([
      listReceipts({ limit: 200 }),
      getReceiptSummary(),
      listAccounts({ includeArchived: false })
    ])
    receipts.value = receiptRows
    summary.value = summaryRow
    accounts.value = accountRows
    loaded.value = true
  } catch (error) {
    console.error('[Dawn Planner] Receipts load failed:', error)
    if (!silent) ui.notify(error?.message || 'Receipts could not be loaded.', 'error')
  } finally {
    if (!silent) loading.value = false
  }
}

async function onFileChosen(event) {
  const file = event.target?.files?.[0]
  event.target.value = ''
  if (!file) return
  formError.value = ''
  importing.value = true
  try {
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result || ''))
      reader.onerror = () => reject(new Error('Could not read the selected file.'))
      reader.readAsDataURL(file)
    })
    const base64 = dataUrl.includes(',') ? dataUrl.slice(dataUrl.indexOf(',') + 1) : dataUrl
    const result = await importReceiptFile({
      base64,
      mime_type: file.type || 'image/jpeg',
      file_name: file.name || 'receipt',
      source: 'upload',
      currency
    })
    await load({ silent: true })
    if (result?.receipt) {
      if (result.duplicate) ui.notify('That receipt was already imported — opening it instead.', 'info')
      openReview(result.receipt.id)
    }
  } catch (error) {
    ui.notify(error?.message || 'Could not import the receipt.', 'error')
  } finally {
    importing.value = false
  }
}

function openManualSheet() {
  formError.value = ''
  Object.assign(manualForm, { merchant: '', total: '', transaction_date: todayISO(), category: '', currency })
  manualSheetOpen.value = true
}

async function submitManual() {
  formError.value = ''
  saving.value = true
  try {
    const receipt = await createManualReceipt({ ...manualForm })
    manualSheetOpen.value = false
    await load({ silent: true })
    openReview(receipt.id)
  } catch (error) {
    formError.value = error?.message || 'Could not create the receipt draft.'
  } finally {
    saving.value = false
  }
}

function populateReview(receipt) {
  reviewReceipt.value = receipt
  const cur = receipt.currency || currency
  const category = EXPENSE_CATEGORIES.includes(receipt.category) ? receipt.category : 'Other'
  Object.assign(reviewForm, {
    merchant: receipt.merchant || '',
    transaction_date: receipt.transaction_date || todayISO(),
    currency: cur,
    total: majorOrBlank(receipt.total_minor, cur),
    subtotal: majorOrBlank(receipt.subtotal_minor, cur),
    tax: majorOrBlank(receipt.tax_minor, cur),
    discount: majorOrBlank(receipt.discount_minor, cur),
    payment_method: receipt.payment_method || '',
    category: receipt.category || '',
    raw_text: receipt.raw_text || '',
    account_id: receipt.account_id && accounts.value.some(a => Number(a.id) === Number(receipt.account_id) && a.currency === cur)
      ? receipt.account_id
      : '',
    confirm_date: receipt.transaction_date || todayISO(),
    confirm_category: category
  })
  reviewItems.value = (receipt.items || []).map(item => ({
    description: item.description || '',
    quantity: item.quantity ?? '1',
    unit_price: majorOrBlank(item.unit_price_minor, cur),
    total: majorOrBlank(item.total_minor, cur)
  }))
}

async function openReview(id) {
  formError.value = ''
  try {
    if (!accounts.value.length) accounts.value = await listAccounts({ includeArchived: false })
    const receipt = await getReceipt(id)
    if (!receipt) {
      ui.notify('Receipt not found.', 'error')
      return
    }
    populateReview(receipt)
    reviewSheetOpen.value = true
  } catch (error) {
    ui.notify(error?.message || 'Could not open the receipt.', 'error')
  }
}

function addItem() {
  reviewItems.value.push({ description: '', quantity: '1', unit_price: '', total: '' })
}

function reviewPayload() {
  return {
    merchant: reviewForm.merchant,
    transaction_date: reviewForm.transaction_date || null,
    currency: reviewForm.currency,
    total: reviewForm.total === '' ? null : reviewForm.total,
    subtotal: reviewForm.subtotal === '' ? null : reviewForm.subtotal,
    tax: reviewForm.tax === '' ? null : reviewForm.tax,
    discount: reviewForm.discount === '' ? null : reviewForm.discount,
    payment_method: reviewForm.payment_method,
    category: reviewForm.category,
    items: reviewItems.value.filter(item => String(item.description || '').trim()).map(item => ({
      description: item.description,
      quantity: item.quantity || '1',
      unit_price: item.unit_price === '' ? null : item.unit_price,
      total: item.total === '' ? null : item.total
    }))
  }
}

async function extractFromText() {
  if (!reviewReceipt.value) return
  formError.value = ''
  processing.value = true
  try {
    if (!reviewForm.raw_text.trim()) throw new Error('Paste or type some receipt text first.')
    const updated = await processReceiptText(reviewReceipt.value.id, reviewForm.raw_text)
    populateReview(updated)
    await load({ silent: true })
  } catch (error) {
    formError.value = error?.message || 'Could not extract details from the text.'
  } finally {
    processing.value = false
  }
}

async function saveReview({ silentClose = false } = {}) {
  if (!reviewReceipt.value) return false
  formError.value = ''
  saving.value = true
  try {
    const updated = await updateReceipt(reviewReceipt.value.id, reviewPayload())
    populateReview(updated)
    await load({ silent: true })
    if (silentClose) reviewSheetOpen.value = false
    return true
  } catch (error) {
    formError.value = error?.message || 'Could not save the receipt.'
    return false
  } finally {
    saving.value = false
  }
}

async function confirmReview() {
  if (!reviewReceipt.value) return
  formError.value = ''
  const confirmOptions = {
    account_id: reviewForm.account_id ? Number(reviewForm.account_id) : null,
    category: reviewForm.confirm_category,
    transaction_date: reviewForm.confirm_date || reviewForm.transaction_date || todayISO()
  }
  const saved = await saveReview()
  if (!saved) return
  saving.value = true
  try {
    const updated = await confirmReceipt(reviewReceipt.value.id, confirmOptions)
    populateReview(updated)
    await load({ silent: true })
  } catch (error) {
    formError.value = error?.message || 'Could not confirm the receipt.'
  } finally {
    saving.value = false
  }
}

async function discardFromList(receipt) {
  try {
    await discardReceipt(receipt.id)
    await load({ silent: true })
  } catch (error) {
    ui.notify(error?.message || 'Could not discard the receipt.', 'error')
  }
}

async function removeFromList(receipt) {
  try {
    await deleteReceipt(receipt.id)
    await load({ silent: true })
  } catch (error) {
    ui.notify(error?.message || 'Could not delete the receipt.', 'error')
  }
}

async function removeFromReview() {
  if (!reviewReceipt.value) return
  try {
    await deleteReceipt(reviewReceipt.value.id)
    reviewSheetOpen.value = false
    await load({ silent: true })
  } catch (error) {
    formError.value = error?.message || 'Could not delete the receipt.'
  }
}

watch(() => ui.tick, () => load({ silent: true }))
onMounted(() => load())
</script>

<style scoped>
.page-loading { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 36px 16px; }
.stat-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; }
.quick-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.quick-actions .btn { flex: 1 1 auto; justify-content: center; gap: 6px; }
.chip { display: inline-flex; align-items: center; gap: 4px; }
.danger-link { color: var(--negative); }
.field-textarea { min-height: 96px; resize: vertical; padding-top: 10px; }
.item-row { display: grid; gap: 6px; padding: 10px; border-radius: 16px; background: var(--surface-muted); box-shadow: var(--clay-inset); }
.item-numbers { display: grid; grid-template-columns: 70px 1fr 1fr auto; gap: 6px; align-items: center; }
.item-numbers .field-input { padding-left: 10px; padding-right: 10px; }
.confirm-box { display: grid; gap: 10px; padding: 12px; border-radius: 18px; background: var(--surface-muted); box-shadow: var(--clay-inset); }
.summary-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; }
</style>
