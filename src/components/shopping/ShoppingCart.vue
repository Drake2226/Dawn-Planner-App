<template>
  <div class="shopping-cart stack-sm">
    <div v-if="loading" class="shopping-cart__loading">
      <div class="boot-spinner"></div>
      <p class="tiny">Loading cart…</p>
    </div>
    <p v-if="error" class="form-error" role="alert" style="margin: 0">
      <CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" />
      <span>{{ error }}</span>
    </p>

    <template v-if="cart">
      <div v-if="!cart.items.length" class="shopping-cart__empty">
        <p class="strong" style="font-size: 0.86rem">Your shopping cart is empty</p>
        <p class="tiny" style="margin-top: 4px; line-height: 1.5">Optimize a plan and choose “Use plan in cart”, or add products from Price Comparison. Cart items are not expenses until confirmed.</p>
      </div>

      <template v-else>
        <ClayCard padding="sm">
          <div class="shopping-cart__totals">
            <div>
              <p class="eyebrow">Cart subtotal</p>
              <p class="shopping-cart__total">{{ money(cart.summary.subtotalMinor) }}</p>
            </div>
            <div>
              <p class="eyebrow">Items</p>
              <p class="shopping-cart__total">{{ cart.summary.itemCount }}</p>
            </div>
            <div>
              <p class="eyebrow">Pricing</p>
              <p class="tiny" style="margin-top: 3px">
                {{ cart.summary.fullyPriced ? 'All items priced' : `${cart.summary.missingCount} item(s) without price` }}
                <template v-if="cart.summary.estimatedCount"> · {{ cart.summary.estimatedCount }} unverified/estimated</template>
              </p>
            </div>
          </div>
          <p class="tiny" style="margin-top: 8px; line-height: 1.45">
            Totals recalculate from selected store observations. Verify unverified prices before purchase.
          </p>
        </ClayCard>

        <section v-for="group in cart.summary.groups" :key="group.key">
          <div class="row-between" style="margin: 2px 2px 6px; gap: 8px">
            <p class="strong" style="font-size: 0.78rem">{{ group.label }}</p>
            <span class="tiny">{{ money(group.subtotalMinor) }}<template v-if="group.missingCount"> · {{ group.missingCount }} unpriced</template></span>
          </div>
          <div class="stack-sm">
            <div v-for="item in group.items" :key="item.id" class="cart-item">
              <div class="cart-item__main">
                <div class="grow" style="min-width: 0">
                  <p class="cart-item__name">{{ item.product_name }}</p>
                  <p class="tiny">{{ [item.brand, sourceLabel(item.source_key)].filter(Boolean).join(' · ') || 'Price source not recorded' }}</p>
                  <div class="cart-item__price-row">
                    <span v-if="item.line_total_minor !== null" class="cart-item__price">{{ money(item.line_total_minor) }}</span>
                    <span v-else class="cart-item__missing">Price unavailable</span>
                    <span v-if="item.packages" class="tiny">· {{ item.packages }} package(s)</span>
                  </div>
                  <div class="row-center" style="gap: 5px; flex-wrap: wrap; margin-top: 4px">
                    <StorePriceStatus :status="item.price_status || 'unavailable'" />
                    <span v-if="item.unit_price_minor !== null && item.unit_price_minor !== undefined" class="tiny">{{ money(item.unit_price_minor) }}/{{ item.normalized_unit || 'unit' }}</span>
                  </div>
                </div>
                <div class="cart-item__qty">
                  <label class="field" style="margin: 0">
                    <span class="sr-only">Quantity for {{ item.product_name }}</span>
                    <input
                      v-model="quantities[item.id]"
                      class="field-input cart-item__qty-input"
                      type="number"
                      inputmode="decimal"
                      min="0.01"
                      step="any"
                      @change="changeQuantity(item)"
                    />
                  </label>
                  <span class="tiny">{{ item.unit }}</span>
                </div>
              </div>
              <div class="cart-item__actions">
                <button type="button" class="btn btn-ghost btn-sm" :disabled="!item.variant_id" @click="$emit('history', { variantId: item.variant_id, branchId: item.preferred_branch_id })">
                  <History :size="13" /> Price history
                </button>
                <button type="button" class="icon-btn icon-btn--sm" :aria-label="`Remove ${item.product_name}`" @click="removeItem(item)">
                  <Trash2 :size="15" />
                </button>
              </div>
            </div>
          </div>
        </section>

        <div class="row-center" style="gap: 7px; flex-wrap: wrap">
          <button type="button" class="btn btn-soft btn-sm" :disabled="saving" @click="saveAsList">
            <ListPlus :size="14" /> Save cart as shopping list
          </button>
          <button type="button" class="btn btn-ghost btn-sm" :disabled="saving" @click="clearAll">Clear cart</button>
        </div>
        <button type="button" class="btn btn-primary btn-block" :disabled="confirming || !cart.items.length" @click="openConfirm">
          <ShoppingBag :size="16" /> Confirm &amp; record expense
        </button>
        <p class="tiny" style="line-height: 1.45; text-align: center">
          Confirmation records one Finance expense and saves history. Carts never create expenses automatically.
        </p>
      </template>
    </template>

    <ClaySheet v-model="confirmOpen" title="Confirm cart purchase" subtitle="Records one actual expense in Finance.">
      <div class="stack-sm">
        <p class="tiny" style="line-height: 1.5">Review the total and enter actual prices for unpriced items. Nothing is recorded until you confirm.</p>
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
            <span class="field-label">{{ item.product_name }} ({{ item.quantity }} {{ item.unit }}) — total paid ({{ currency }})</span>
            <input v-model.trim="confirmForm.actualPrices[item.id]" class="field-input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="Required" />
          </label>
        </div>
        <label class="field" style="margin: 0">
          <span class="field-label">Notes (optional)</span>
          <input v-model.trim="confirmForm.notes" class="field-input" type="text" maxlength="160" placeholder="e.g. market run" />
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
          {{ confirming ? 'Recording…' : 'Confirm & record expense' }}
        </button>
      </template>
    </ClaySheet>
  </div>
</template>

<script setup>
import { ref, reactive, computed, watch, onMounted } from 'vue'
import { CircleAlert, History, Trash2, ListPlus, ShoppingBag, LoaderCircle, Check } from 'lucide-vue-next'
import ClayCard from 'src/components/ClayCard.vue'
import ClaySheet from 'src/components/ClaySheet.vue'
import StorePriceStatus from './StorePriceStatus.vue'
import { formatMoney } from 'src/utils/money'
import {
  clearCart, confirmCartPurchase, getCart, removeCartItem, updateCartItemQuantity
} from 'src/services/shopping/shoppingListService'
import { createList } from 'src/services/shopping/shoppingListService'
import { listAccounts } from 'src/services/AccountService'
import { todayISO } from 'src/utils/dates'
import { PRICE_SOURCE_INFO } from 'src/utils/shopping/constants'

const props = defineProps({
  sessionId: { type: [Number, String], required: true },
  currency: { type: String, default: 'PHP' },
  categorySlug: { type: String, default: 'food_groceries' }
})
const emit = defineEmits(['confirmed', 'changed', 'saved-list', 'history'])

const cart = ref(null)
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const confirming = ref(false)
const confirmOpen = ref(false)
const confirmError = ref('')
const accounts = ref([])
const quantities = reactive({})
const confirmForm = reactive({ purchaseDate: todayISO(), accountId: '', notes: '', actualPrices: {} })

const missingItems = computed(() => (cart.value?.items || []).filter(item => item.line_total_minor === null || item.line_total_minor === undefined))

function money(value) {
  return formatMoney(Number(value) || 0, props.currency || 'PHP')
}

function sourceLabel(key) {
  return PRICE_SOURCE_INFO[key]?.label || key || ''
}

async function load() {
  if (!props.sessionId) return
  loading.value = true
  error.value = ''
  try {
    cart.value = await getCart(props.sessionId)
    for (const item of cart.value.items) quantities[item.id] = item.quantity
  } catch (err) {
    error.value = String(err?.message || 'Could not load the cart.')
    cart.value = null
  } finally {
    loading.value = false
  }
}

async function changeQuantity(item) {
  const qty = Number(quantities[item.id])
  if (!Number.isFinite(qty) || qty <= 0) {
    quantities[item.id] = item.quantity
    return
  }
  saving.value = true
  error.value = ''
  try {
    await updateCartItemQuantity(item.id, qty)
    await load()
    emit('changed', cart.value)
  } catch (err) {
    error.value = String(err?.message || 'Could not update cart quantity.')
  } finally {
    saving.value = false
  }
}

async function removeItem(item) {
  saving.value = true
  try {
    await removeCartItem(item.id)
    await load()
    emit('changed', cart.value)
  } catch (err) {
    error.value = String(err?.message || 'Could not remove cart item.')
  } finally {
    saving.value = false
  }
}

async function clearAll() {
  saving.value = true
  try {
    await clearCart(props.sessionId)
    await load()
    emit('changed', cart.value)
  } catch (err) {
    error.value = String(err?.message || 'Could not clear cart.')
  } finally {
    saving.value = false
  }
}

async function saveAsList() {
  if (!cart.value?.items.length) return
  saving.value = true
  error.value = ''
  try {
    const list = await createList({
      name: `Cart · ${new Date().toLocaleDateString()}`,
      categorySlug: props.categorySlug || 'food_groceries',
      sessionId: Number(props.sessionId),
      budgetMinor: null,
      currency: props.currency || 'PHP',
      items: cart.value.items.map(item => ({
        variant_id: item.variant_id,
        product_name: item.product_name,
        brand: item.brand,
        quantity: item.quantity,
        unit: item.unit,
        preferred_store_id: item.preferred_store_id,
        preferred_branch_id: item.preferred_branch_id,
        notes: item.notes || ''
      }))
    })
    emit('saved-list', list)
  } catch (err) {
    error.value = String(err?.message || 'Could not save cart as a list.')
  } finally {
    saving.value = false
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
    const result = await confirmCartPurchase(props.sessionId, {
      purchaseDate: confirmForm.purchaseDate,
      category: 'Shopping',
      accountId: confirmForm.accountId ? Number(confirmForm.accountId) : null,
      notes: confirmForm.notes,
      actualPrices: confirmForm.actualPrices
    })
    confirmOpen.value = false
    await load()
    emit('changed', cart.value)
    emit('confirmed', result)
  } catch (err) {
    confirmError.value = String(err?.message || 'Could not confirm the purchase.')
  } finally {
    confirming.value = false
  }
}

watch(() => props.sessionId, () => load())

onMounted(async () => {
  load()
  try { accounts.value = await listAccounts() } catch { accounts.value = [] }
})
</script>

<style scoped>
.shopping-cart__loading {
  display: grid;
  justify-items: center;
  gap: 8px;
  padding: 20px 0;
}
.shopping-cart__empty {
  padding: 20px 12px;
  border-radius: 16px;
  background: var(--surface-muted);
  text-align: center;
}
.shopping-cart__totals {
  display: flex;
  gap: 14px;
  flex-wrap: wrap;
  justify-content: space-between;
}
.shopping-cart__total {
  font-size: 1.02rem;
  font-weight: 800;
  line-height: 1.25;
  margin-top: 2px;
}
.cart-item {
  padding: 10px;
  border-radius: 16px;
  background: var(--surface);
  box-shadow: var(--clay-shadow-sm);
}
.cart-item__main {
  display: flex;
  gap: 9px;
  align-items: flex-start;
}
.cart-item__name {
  font-size: 0.82rem;
  font-weight: 800;
  line-height: 1.3;
  overflow-wrap: anywhere;
}
.cart-item__price-row {
  margin-top: 4px;
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px;
}
.cart-item__price {
  font-size: 0.86rem;
  font-weight: 900;
}
.cart-item__missing {
  font-size: 0.76rem;
  font-weight: 800;
  color: var(--clay-strong, #8f614e);
}
.cart-item__qty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
  width: 70px;
}
.cart-item__qty-input {
  text-align: center;
  padding: 6px 5px;
  min-height: 34px;
  font-size: 0.78rem;
  font-weight: 800;
}
.cart-item__actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  margin-top: 7px;
}
@media (max-width: 560px) {
  .shopping-field-row {
    grid-template-columns: 1fr;
    gap: 9px;
  }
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
