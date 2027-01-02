<template>
  <div class="shopping-list stack-sm">
    <div v-if="loading" class="shopping-list__loading">
      <div class="boot-spinner"></div>
      <p class="tiny">Recalculating list totals…</p>
    </div>
    <p v-if="error" class="form-error" role="alert" style="margin: 0">
      <CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" />
      <span>{{ error }}</span>
    </p>

    <template v-if="list">
      <div class="shopping-list__head">
        <div class="grow" style="min-width: 0">
          <p class="eyebrow">Shopping list</p>
          <h2 class="shopping-list__title">{{ list.name }}</h2>
          <p class="tiny">{{ list.item_count || list.items.length }} item(s) · {{ list.status === 'completed' ? 'Completed' : list.status }}</p>
        </div>
        <div class="row-center" style="gap: 6px; flex-wrap: wrap">
          <button type="button" class="btn btn-ghost btn-sm" @click="duplicate">
            <Copy :size="14" /> Duplicate
          </button>
          <button type="button" class="btn btn-ghost btn-sm" @click="removeList">
            <Trash2 :size="14" /> Delete
          </button>
        </div>
      </div>

      <div class="shopping-list__budget">
        <label class="field" style="margin: 0; flex: 1; min-width: 140px">
          <span class="field-label">List budget (optional)</span>
          <input v-model.trim="budgetDraft" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="No budget set" />
        </label>
        <button type="button" class="btn btn-soft btn-sm" :disabled="saving" @click="saveBudget">
          <Check :size="14" /> Save budget
        </button>
      </div>

      <!-- Summary -->
      <ClayCard padding="sm" class="shopping-list__summary">
        <div class="shopping-list__totals">
          <div>
            <p class="eyebrow">Known subtotal</p>
            <p class="shopping-list__total">{{ money(list.summary.subtotalMinor) }}</p>
          </div>
          <div v-if="list.summary.budgetMinor !== null">
            <p class="eyebrow">Budget left</p>
            <p class="shopping-list__total" :class="{ 'is-over': list.summary.remainingBudgetMinor < 0 }">{{ money(list.summary.remainingBudgetMinor) }}</p>
          </div>
          <div>
            <p class="eyebrow">Price status</p>
            <p class="tiny" style="margin-top: 3px">
              {{ list.summary.fullyPriced ? 'All items priced' : `${list.summary.missingCount} item(s) without price` }}
              <template v-if="list.summary.estimatedCount"> · {{ list.summary.estimatedCount }} unverified/estimated</template>
            </p>
            <span v-if="list.summary.withinBudget === true" class="badge badge--mint">Within budget</span>
            <span v-else-if="list.summary.withinBudget === false" class="badge badge--peach">Over budget by {{ money(list.summary.overBudgetMinor) }}</span>
            <span v-else-if="list.summary.missingCount" class="badge badge--butter">Budget status incomplete</span>
          </div>
        </div>
        <p class="tiny" style="margin-top: 8px; line-height: 1.45">
          Totals recalculate on this device from stored prices. Planned lists are not expenses.
        </p>
      </ClayCard>

      <!-- Add item -->
      <ClayCard padding="sm">
        <div class="row-between" style="gap: 8px; flex-wrap: wrap">
          <p class="strong" style="font-size: 0.84rem">Add item</p>
          <button type="button" class="text-link" @click="showAdd = !showAdd">{{ showAdd ? 'Hide' : 'Show form' }}</button>
        </div>
        <div v-if="showAdd" class="shopping-list__add">
          <div class="field-row shopping-field-row">
            <label class="field">
              <span class="field-label">Product name</span>
              <input v-model.trim="addForm.product_name" class="field-input" type="text" maxlength="140" placeholder="e.g. Rice 5 kg" @keydown.enter.prevent="addItem" />
            </label>
            <label class="field">
              <span class="field-label">Quantity</span>
              <input v-model.trim="addForm.quantity" class="field-input" type="number" inputmode="decimal" min="0.01" step="any" />
            </label>
          </div>
          <div class="field-row shopping-field-row">
            <label class="field">
              <span class="field-label">Unit</span>
              <select v-model="addForm.unit" class="field-select">
                <option v-for="unit in UNITS" :key="unit.value" :value="unit.value">{{ unit.label }}</option>
              </select>
            </label>
            <label class="field">
              <span class="field-label">Preferred store (optional)</span>
              <select v-model="addForm.preferred_branch_id" class="field-select">
                <option value="">Any store</option>
                <option v-for="branch in branches" :key="branch.id" :value="String(branch.id)">{{ branchLabel(branch) }}</option>
              </select>
            </label>
          </div>
          <p class="tiny" style="line-height: 1.4">Catalog matches by name/barcode so prices can be calculated. Custom items stay unpriced until you enter the actual price.</p>
          <button type="button" class="btn btn-primary btn-sm" style="margin-top: 7px" :disabled="saving || !addForm.product_name" @click="addItem">
            <Plus :size="14" /> Add to list
          </button>
        </div>
      </ClayCard>

      <!-- Items grouped by store -->
      <div v-if="!list.items.length" class="shopping-list__empty tiny">This list has no items yet. Add a product above or create a list from a shopping plan.</div>
      <section v-for="group in list.summary.groups" :key="group.key" class="shopping-list__group">
        <div class="row-between" style="margin: 2px 2px 6px; gap: 8px">
          <p class="strong" style="font-size: 0.78rem"><StoreIcon :size="13" /> {{ group.label }}</p>
          <span class="tiny">{{ money(group.subtotalMinor) }}<template v-if="group.missingCount"> · {{ group.missingCount }} unpriced</template></span>
        </div>
        <div class="stack-sm">
          <ShoppingListItem
            v-for="item in group.items"
            :key="item.id"
            :item="item"
            :currency="list.currency"
            @update-quantity="changeQuantity"
            @toggle-purchased="togglePurchased"
            @remove="removeItem"
            @history="$emit('history', $event)"
          />
        </div>
      </section>

      <div v-if="list.items.length" class="shopping-list__confirm">
        <button type="button" class="btn btn-primary btn-block" :disabled="confirming || list.status === 'completed'" @click="openConfirm">
          <ShoppingBag :size="16" /> {{ list.status === 'completed' ? 'Purchase already confirmed' : 'Confirm & record expense' }}
        </button>
        <p class="tiny" style="margin-top: 6px; line-height: 1.45; text-align: center">
          Confirmation records one Finance expense. Enter actual prices for unpriced items first.
        </p>
      </div>
    </template>

    <ClaySheet v-model="confirmOpen" title="Confirm purchase" subtitle="This records one actual expense in Finance.">
      <div class="stack-sm">
        <p class="tiny" style="line-height: 1.5">
          Review the total and enter any missing actual prices. Nothing is recorded yet.
        </p>
        <div class="field-row shopping-field-row">
          <label class="field">
            <span class="field-label">Purchase date</span>
            <input v-model="confirmForm.purchaseDate" class="field-input" type="date" />
          </label>
          <label class="field">
            <span class="field-label">Pay from account (optional)</span>
            <select v-model="confirmForm.accountId" class="field-select">
              <option value="">No account</option>
              <option v-for="account in accounts" :key="account.id" :value="String(account.id)">{{ account.name }}</option>
            </select>
          </label>
        </div>
        <div v-if="missingItems.length" class="stack-sm">
          <p class="strong" style="font-size: 0.8rem">Actual prices for unpriced items</p>
          <label v-for="item in missingItems" :key="item.id" class="field" style="margin: 0">
            <span class="field-label">{{ item.product_name }} ({{ item.quantity }} {{ item.unit }}) — total paid ({{ list?.currency || 'PHP' }})</span>
            <input v-model.trim="confirmForm.actualPrices[item.id]" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="Required" />
          </label>
        </div>
        <label class="field" style="margin: 0">
          <span class="field-label">Notes (optional)</span>
          <input v-model.trim="confirmForm.notes" class="field-input" type="text" maxlength="160" placeholder="e.g. weekly grocery run" />
        </label>
        <p v-if="confirmError" class="form-error" role="alert" style="margin: 0">
          <CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" />
          <span>{{ confirmError }}</span>
        </p>
      </div>
      <template #footer>
        <button type="button" class="btn btn-ghost" :disabled="confirming" @click="confirmOpen = false">Cancel</button>
        <button type="button" class="btn btn-primary" :disabled="confirming" @click="confirmPurchase">
          <LoaderCircle v-if="confirming" :size="16" class="spin" />
          <Check v-else :size="16" />
          {{ confirming ? 'Recording…' : 'Confirm expense' }}
        </button>
      </template>
    </ClaySheet>
  </div>
</template>

<script setup>
import { ref, reactive, computed, watch, onMounted } from 'vue'
import {
  CircleAlert, Copy, Trash2, Check, Plus, ShoppingBag, LoaderCircle, Store as StoreIcon
} from 'lucide-vue-next'
import ClayCard from 'src/components/ClayCard.vue'
import ClaySheet from 'src/components/ClaySheet.vue'
import ShoppingListItem from './ShoppingListItem.vue'
import { formatMoney, parseMoney } from 'src/utils/money'
import {
  addListItem, confirmListPurchase, deleteList, duplicateList, getList, removeListItem,
  setListItemPurchased, updateList, updateListItem
} from 'src/services/shopping/shoppingListService'
import { getSelectedBranches, listCachedStores } from 'src/services/shopping/groceryStoreService'
import { searchCatalog } from 'src/services/shopping/productService'
import { listAccounts } from 'src/services/AccountService'
import { todayISO } from 'src/utils/dates'

const props = defineProps({
  listId: { type: [Number, String], required: true }
})
const emit = defineEmits(['confirmed', 'changed', 'duplicated', 'deleted', 'history'])

const UNITS = [
  { value: 'pc', label: 'pc / pieces' }, { value: 'kg', label: 'kg' }, { value: 'g', label: 'g' },
  { value: 'l', label: 'L' }, { value: 'ml', label: 'mL' }, { value: 'pack', label: 'pack' },
  { value: 'can', label: 'can' }, { value: 'bottle', label: 'bottle' }, { value: 'sachet', label: 'sachet' }
]

const list = ref(null)
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const showAdd = ref(false)
const budgetDraft = ref('')
const branches = ref([])
const accounts = ref([])
const confirmOpen = ref(false)
const confirming = ref(false)
const confirmError = ref('')
const confirmForm = reactive({ purchaseDate: todayISO(), accountId: '', notes: '', actualPrices: {} })
const addForm = reactive({ product_name: '', quantity: '1', unit: 'pc', preferred_branch_id: '' })

const missingItems = computed(() => (list.value?.items || []).filter(item => !item.is_purchased && (item.line_total_minor === null || item.line_total_minor === undefined)))

function money(value) {
  return formatMoney(Number(value) || 0, list.value?.currency || 'PHP')
}
function branchLabel(branch) {
  return `${branch.name}${branch.branch_name ? ` · ${branch.branch_name}` : ''}`
}

async function loadBranches() {
  try {
    if (list.value?.session_id) {
      const selected = await getSelectedBranches(list.value.session_id)
      if (selected?.length) {
        branches.value = selected
        return
      }
    }
  } catch {
    // fall through to cached stores
  }
  try { branches.value = await listCachedStores() } catch { branches.value = [] }
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    list.value = await getList(props.listId)
    if (list.value) budgetDraft.value = list.value.budget_minor !== null && list.value.budget_minor !== undefined ? String(list.value.budget_minor / 100) : ''
    await loadBranches()
  } catch (err) {
    error.value = String(err?.message || 'Could not load the shopping list.')
    list.value = null
  } finally {
    loading.value = false
  }
}

function notifyChanged() {
  emit('changed', list.value)
}

async function saveBudget() {
  saving.value = true
  error.value = ''
  try {
    let minor = null
    if (String(budgetDraft.value).trim()) {
      const parsed = parseMoney(String(budgetDraft.value), list.value?.currency || 'PHP')
      if (!Number.isFinite(parsed) || parsed < 0) throw new Error('Enter a valid budget.')
      minor = parsed
    }
    list.value = await updateList(list.value.id, { budgetMinor: minor })
    notifyChanged()
  } catch (err) {
    error.value = String(err?.message || 'Could not save the budget.')
  } finally {
    saving.value = false
  }
}

async function addItem() {
  if (!addForm.product_name.trim() || saving.value) return
  saving.value = true
  error.value = ''
  try {
    const quantity = Number(addForm.quantity)
    if (!Number.isFinite(quantity) || quantity <= 0) throw new Error('Enter a quantity greater than zero.')
    let variantId = null
    try {
      const matches = await searchCatalog({ query: addForm.product_name, limit: 1 })
      if (matches[0] && matches[0]._match?.match !== false) variantId = matches[0].id
    } catch {
      variantId = null
    }
    list.value = await addListItem(list.value.id, {
      product_name: addForm.product_name,
      variant_id: variantId,
      quantity,
      unit: addForm.unit,
      preferred_branch_id: addForm.preferred_branch_id ? Number(addForm.preferred_branch_id) : null
    })
    addForm.product_name = ''
    addForm.quantity = '1'
    notifyChanged()
  } catch (err) {
    error.value = String(err?.message || 'Could not add the item.')
  } finally {
    saving.value = false
  }
}

async function changeQuantity(itemId, quantity) {
  saving.value = true
  error.value = ''
  try {
    list.value = await updateListItem(list.value.id, itemId, { quantity })
    notifyChanged()
  } catch (err) {
    error.value = String(err?.message || 'Could not update quantity.')
  } finally {
    saving.value = false
  }
}

async function togglePurchased(item) {
  saving.value = true
  error.value = ''
  try {
    list.value = await setListItemPurchased(list.value.id, item.id, !item.is_purchased)
    notifyChanged()
  } catch (err) {
    error.value = String(err?.message || 'Could not update the item.')
  } finally {
    saving.value = false
  }
}

async function removeItem(item) {
  saving.value = true
  error.value = ''
  try {
    list.value = await removeListItem(list.value.id, item.id)
    notifyChanged()
  } catch (err) {
    error.value = String(err?.message || 'Could not remove the item.')
  } finally {
    saving.value = false
  }
}

async function duplicate() {
  try {
    const created = await duplicateList(list.value.id)
    emit('duplicated', created)
  } catch (err) {
    error.value = String(err?.message || 'Could not duplicate the list.')
  }
}

async function removeList() {
  try {
    await deleteList(list.value.id)
    emit('deleted', list.value.id)
  } catch (err) {
    error.value = String(err?.message || 'Could not delete the list.')
  }
}

function openConfirm() {
  confirmError.value = ''
  confirmForm.purchaseDate = todayISO()
  confirmForm.accountId = ''
  confirmForm.notes = ''
  confirmForm.actualPrices = {}
  confirmOpen.value = true
}

async function confirmPurchase() {
  if (confirming.value) return
  confirming.value = true
  confirmError.value = ''
  try {
    const result = await confirmListPurchase(list.value.id, {
      purchaseDate: confirmForm.purchaseDate,
      category: 'Shopping',
      accountId: confirmForm.accountId ? Number(confirmForm.accountId) : null,
      notes: confirmForm.notes,
      actualPrices: confirmForm.actualPrices
    })
    confirmOpen.value = false
    await load()
    notifyChanged()
    emit('confirmed', result)
  } catch (err) {
    confirmError.value = String(err?.message || 'Could not confirm the purchase.')
  } finally {
    confirming.value = false
  }
}

watch(() => props.listId, () => load())

onMounted(async () => {
  load()
  try { accounts.value = await listAccounts() } catch { accounts.value = [] }
})
</script>

<style scoped>
.shopping-list__loading {
  display: grid;
  justify-items: center;
  gap: 8px;
  padding: 20px 0;
}
.shopping-list__head {
  display: flex;
  gap: 8px;
  align-items: flex-start;
  flex-wrap: wrap;
}
.shopping-list__title {
  font-size: 1rem;
  font-weight: 800;
  line-height: 1.3;
  overflow-wrap: anywhere;
}
.shopping-list__budget {
  display: flex;
  gap: 8px;
  align-items: flex-end;
  flex-wrap: wrap;
}
.shopping-list__totals {
  display: flex;
  gap: 14px;
  flex-wrap: wrap;
  justify-content: space-between;
}
.shopping-list__total {
  font-size: 1.04rem;
  font-weight: 800;
  line-height: 1.25;
  margin-top: 2px;
}
.shopping-list__total.is-over {
  color: var(--clay-strong, #8f614e);
}
.shopping-list__add {
  margin-top: 8px;
}
.shopping-list__empty {
  padding: 16px 8px;
  text-align: center;
  border-radius: 16px;
  background: var(--surface-muted);
}
.shopping-list__group {
  margin-top: 2px;
}
.shopping-list__group .strong svg {
  vertical-align: -2px;
}
.shopping-list__confirm {
  margin-top: 8px;
}
@media (max-width: 560px) {
  .shopping-field-row {
    grid-template-columns: 1fr;
    gap: 9px;
  }
}
</style>
