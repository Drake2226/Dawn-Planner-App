<template>
  <div class="price-compare stack-sm">
    <div class="price-compare__toolbar">
      <label class="field" style="margin: 0">
        <span class="field-label">Sort</span>
        <select v-model="sortBy" class="field-select" aria-label="Sort comparison">
          <option value="lowest">Lowest price first</option>
          <option value="highest">Highest price first</option>
          <option value="name">Product name</option>
        </select>
      </label>
      <label class="field" style="margin: 0">
        <span class="field-label">Store filter</span>
        <select v-model="branchFilter" class="field-select" aria-label="Filter by store branch">
          <option value="all">All selected stores ({{ branches.length }})</option>
          <option v-for="branch in branches" :key="branch.id" :value="String(branch.id)">{{ branchLabel(branch) }}</option>
        </select>
      </label>
      <label class="field" style="margin: 0">
        <span class="field-label">Brand</span>
        <select v-model="brandFilter" class="field-select" aria-label="Filter by brand">
          <option value="all">All brands</option>
          <option v-for="brand in brandOptions" :key="brand" :value="brand">{{ brand }}</option>
        </select>
      </label>
      <label class="field" style="margin: 0">
        <span class="field-label">Category</span>
        <select v-model="categoryFilter" class="field-select" aria-label="Filter by category">
          <option value="all">All categories</option>
          <option v-for="cat in categoryOptions" :key="cat" :value="cat">{{ categoryLabel(cat) }}</option>
        </select>
      </label>
    </div>

    <div v-if="!branches.length" class="price-compare__notice">
      <Info :size="15" />
      <span>No branches selected. Pick branches in Nearby Stores for branch prices; community prices show separately.</span>
    </div>

    <div v-if="!sortedRows.length" class="price-compare__empty">
      <p class="strong" style="font-size: 0.86rem">No matching priced products</p>
      <p class="tiny" style="margin-top: 4px; line-height: 1.5">Search, refresh sources, or add a manual/community price. Missing prices are never invented.</p>
    </div>

    <div v-else class="price-compare__table-wrap">
      <table class="price-compare__table">
        <thead>
          <tr>
            <th class="price-compare__product-col">Product</th>
            <th v-for="branch in visibleBranches" :key="branch.id" class="price-compare__store-col">
              <span class="price-compare__cat-dot" :style="{ background: branchColor(branch) }"></span>
              <span>{{ branchLabel(branch) }}</span>
              <span class="price-compare__store-cat">{{ branchRetailerLabel(branch) }}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in sortedRows" :key="row.variant.id">
            <td class="price-compare__product-cell">
              <div class="price-compare__product-head">
                <img v-if="row.variant.product_image_url || row.variant.image_url" :src="row.variant.product_image_url || row.variant.image_url" :alt="row.variant.product_name" class="price-compare__thumb" loading="lazy" />
                <div class="grow" style="min-width: 0">
                  <p class="price-compare__name">{{ row.variant.product_name || row.variant.name }}</p>
                  <p class="tiny">{{ [row.variant.brand, row.variant.variant_label].filter(Boolean).join(' · ') || 'Brand / variant not specified' }}</p>
                  <p class="tiny">{{ formatQuantity(row.variant.package_quantity, row.variant.unit) }} package</p>
                </div>
              </div>
              <div v-if="primaryUnbranched(row)" class="price-compare__unbranched">
                <span class="badge badge--pastel">{{ primaryUnbranched(row).source_label || 'Crowdsourced' }}</span>
                <span class="tiny">
                  {{ money(primaryUnbranched(row).price_minor) }} · {{ primaryUnbranched(row).effective_status_label }} · {{ String(primaryUnbranched(row).observation_timestamp || '').slice(0, 10) }} · not branch-specific
                </span>
                <span v-if="unbranchedMore(row) > 0" class="tiny">+{{ unbranchedMore(row) }} more</span>
              </div>
              <div class="price-compare__product-actions">
                <button type="button" class="price-compare__link" @click="$emit('history', { variant: row.variant, branchId: null })">
                  <History :size="12" /> Price history
                </button>
                <button type="button" class="price-compare__link" @click="$emit('add-list', row.variant)">
                  <Plus :size="12" /> Add to list
                </button>
                <button type="button" class="price-compare__link" @click="$emit('track', row.variant)">
                  <BellPlus :size="12" /> Track price
                </button>
                <button type="button" class="price-compare__link" @click="$emit('manual-price', row.variant)">
                  <Pencil :size="12" /> Add store price
                </button>
              </div>
            </td>
            <td
              v-for="branch in visibleBranches"
              :key="branch.id"
              class="price-compare__price-cell"
              :class="{
                'price-compare__price-cell--cheapest': isCheapest(row, branch) && branchFilter === 'all',
                'price-compare__price-cell--missing': !row.branch_prices[String(branch.id)]
              }"
              @click="row.branch_prices[String(branch.id)] && $emit('history', { variant: row.variant, branchId: branch.id })"
            >
              <template v-if="row.branch_prices[String(branch.id)]">
                <p class="price-compare__price">{{ money(row.branch_prices[String(branch.id)].price_minor) }}</p>
                <p v-if="row.branch_prices[String(branch.id)].unit_price_minor !== null" class="tiny">
                  {{ money(row.branch_prices[String(branch.id)].unit_price_minor) }}/{{ row.branch_prices[String(branch.id)].normalized_unit }}
                </p>
                <p v-if="row.branch_prices[String(branch.id)].availability_status === 'out_of_stock'" class="tiny price-compare__warn">Out of stock (as observed)</p>
                <p class="tiny price-compare__source">{{ row.branch_prices[String(branch.id)].source_label }}</p>
                <p class="tiny">{{ String(row.branch_prices[String(branch.id)].observation_timestamp || '').slice(0, 10) }}</p>
                <StorePriceStatus :status="row.branch_prices[String(branch.id)].effective_status" />
                <p v-if="isCheapest(row, branch)" class="price-compare__best"><CheckCircle :size="12" /> {{ cheapestLabel(row, branch) }}</p>
              </template>
              <template v-else>
                <p class="tiny price-compare__missing-text">Price unavailable</p>
                <button type="button" class="price-compare__link" @click.stop="$emit('manual-price', row.variant)">
                  Add observation
                </button>
              </template>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <p v-if="sortedRows.length" class="tiny" style="line-height: 1.45">
      Unit prices normalize per kg, L or piece. Highlighted cells show the cheapest verified option when available; otherwise the lowest available price.
    </p>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue'
import { Info, History, Plus, BellPlus, Pencil, CheckCircle } from 'lucide-vue-next'
import StorePriceStatus from './StorePriceStatus.vue'
import { formatMoney } from 'src/utils/money'
import { formatQuantity } from 'src/utils/shopping/units'
import { ESTABLISHMENT_META } from 'src/utils/shopping/constants'
import { GROCERY_RETAILERS, classifyRetailerSlug, retailerLabel } from 'src/utils/shopping/retailers'

const props = defineProps({
  rows: { type: Array, default: () => [] },
  branches: { type: Array, default: () => [] },
  currency: { type: String, default: 'PHP' }
})
defineEmits(['history', 'add-list', 'manual-price', 'track'])

const sortBy = ref('lowest')
const branchFilter = ref('all')
const brandFilter = ref('all')
const categoryFilter = ref('all')

function money(value) {
  return formatMoney(Number(value) || 0, props.currency || 'PHP')
}

function categoryLabel(key) {
  if (ESTABLISHMENT_META[key]) return ESTABLISHMENT_META[key].label
  const map = {
    food_groceries: 'Food & Groceries', rice_grains: 'Rice and grains', meat_poultry: 'Meat and poultry', seafood: 'Seafood',
    fruits: 'Fruits', vegetables: 'Vegetables', dairy: 'Dairy', eggs: 'Eggs', cooking_oil: 'Cooking oil',
    canned_goods: 'Canned goods', beverages: 'Beverages', snacks: 'Snacks', condiments: 'Condiments',
    frozen: 'Frozen', bakery: 'Bakery', grocery_essentials: 'Grocery essentials',
    clothing_fashion: 'Clothing & Fashion', electronics_gadgets: 'Electronics & Gadgets', household_home: 'Household & Home',
    personal_care: 'Personal Care', school_office: 'School & Office', health_wellness: 'Health & Wellness', other: 'Other'
  }
  return map[key] || String(key || 'Other').replace(/_/g, ' ')
}
function branchRetailerSlug(branch) {
  return branch?.retailer_slug || classifyRetailerSlug([branch?.name, branch?.store_name].filter(Boolean).join(' '), branch?.category_key)
}
function branchRetailerLabel(branch) {
  return branch?.retailer_name || retailerLabel(branchRetailerSlug(branch))
}
function branchColor(branch) {
  const slug = branchRetailerSlug(branch)
  return GROCERY_RETAILERS.find(item => item.slug === slug)?.color || ESTABLISHMENT_META[branch?.category_key]?.color || '#E3DEE2'
}
function branchLabel(branch) {
  return branch ? `${branch.name}${branch.branch_name ? ` · ${branch.branch_name}` : ''}` : 'Store'
}

const brandOptions = computed(() => [...new Set(props.rows.map(row => String(row.variant.brand || '').trim()).filter(Boolean))].sort())
const categoryOptions = computed(() => [...new Set(props.rows.map(row => row.variant.category_slug).filter(Boolean))].sort())
const visibleBranches = computed(() => branchFilter.value === 'all' ? props.branches : props.branches.filter(branch => String(branch.id) === String(branchFilter.value)))

function primaryUnbranched(row) {
  return (row.unbranched_observations || [])[0] || null
}

function unbranchedMore(row) {
  return Math.max(0, (row.unbranched_observations || []).length - 1)
}

function isCheapest(row, branch) {
  return row.cheapest_branch_id !== null && row.cheapest_branch_id !== undefined && String(row.cheapest_branch_id) === String(branch.id)
}

function cheapestLabel(row, branch) {
  const observation = row.branch_prices[String(branch.id)]
  return observation?.is_verified ? 'Cheapest verified option' : 'Lowest available price'
}

function sortPrice(row) {
  if (branchFilter.value !== 'all') {
    const obs = row.branch_prices[String(branchFilter.value)]
    return obs && obs.is_selectable ? Number(obs.price_minor) : null
  }
  return row.cheapest_price_minor ?? null
}

const sortedRows = computed(() => {
  let rows = props.rows.filter(row => {
    const brand = String(row.variant.brand || '').trim()
    if (brandFilter.value !== 'all' && brand !== brandFilter.value) return false
    if (categoryFilter.value !== 'all' && row.variant.category_slug !== categoryFilter.value) return false
    return true
  })
  rows = rows.slice().sort((a, b) => {
    if (sortBy.value === 'name') return String(a.variant.product_name || a.variant.name).localeCompare(String(b.variant.product_name || b.variant.name))
    const left = sortPrice(a)
    const right = sortPrice(b)
    if (left === null && right === null) return 0
    if (left === null) return 1
    if (right === null) return -1
    return sortBy.value === 'highest' ? right - left : left - right
  })
  return rows
})
</script>

<style scoped>
.price-compare__toolbar {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(138px, 1fr));
  gap: 8px;
}
.price-compare__notice {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  padding: 9px 11px;
  border-radius: 13px;
  background: var(--surface-muted);
  font-size: 0.72rem;
  line-height: 1.45;
  color: var(--text-soft);
}
.price-compare__empty {
  padding: 20px 12px;
  border-radius: 16px;
  background: var(--surface-muted);
  text-align: center;
}
.price-compare__table-wrap {
  overflow-x: auto;
  border-radius: 16px;
  box-shadow: var(--clay-inset);
  background: var(--surface);
}
.price-compare__table {
  width: 100%;
  min-width: 560px;
  border-collapse: collapse;
  font-size: 0.76rem;
}
.price-compare__table th,
.price-compare__table td {
  text-align: left;
  vertical-align: top;
  padding: 9px;
  border-bottom: 1px solid var(--surface-muted);
}
.price-compare__table th {
  background: var(--surface-muted);
  font-size: 0.68rem;
  font-weight: 800;
  line-height: 1.35;
}
.price-compare__product-col {
  min-width: 190px;
  width: 34%;
  position: sticky;
  left: 0;
  z-index: 2;
  background: var(--surface-muted);
  box-shadow: 2px 0 0 var(--surface-muted);
}
.price-compare__product-cell {
  position: sticky;
  left: 0;
  z-index: 1;
  background: var(--surface);
  box-shadow: 2px 0 0 var(--surface-muted);
}
.price-compare__store-col {
  min-width: 132px;
}
.price-compare__store-cat {
  display: block;
  font-weight: 600;
  color: var(--text-soft);
  font-size: 0.61rem;
  margin-top: 1px;
}
.price-compare__cat-dot {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  margin-right: 4px;
}
.price-compare__product-head {
  display: flex;
  gap: 7px;
  align-items: flex-start;
}
.price-compare__thumb {
  width: 40px;
  height: 40px;
  border-radius: 10px;
  object-fit: cover;
  background: var(--surface-muted);
  flex-shrink: 0;
}
.price-compare__name {
  font-size: 0.8rem;
  font-weight: 800;
  line-height: 1.3;
  overflow-wrap: anywhere;
}
.price-compare__unbranched {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  margin-top: 6px;
  line-height: 1.35;
}
.price-compare__product-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 8px;
  margin-top: 7px;
}
.price-compare__link {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  border: 0;
  background: transparent;
  padding: 2px 0;
  font: inherit;
  font-size: 0.66rem;
  font-weight: 700;
  color: var(--clay-strong, #8f614e);
  cursor: pointer;
}
.price-compare__price-cell {
  cursor: pointer;
  background: var(--surface);
}
.price-compare__price-cell--cheapest {
  background: color-mix(in srgb, var(--mint) 45%, var(--surface));
  box-shadow: inset 3px 0 0 var(--mint-strong, #2f7a59);
}
.price-compare__price-cell--missing {
  cursor: default;
  background: var(--surface-muted);
}
.price-compare__price {
  font-size: 0.9rem;
  font-weight: 900;
  line-height: 1.25;
  margin-bottom: 1px;
}
.price-compare__source {
  margin-top: 3px;
  line-height: 1.35;
  overflow-wrap: anywhere;
}
.price-compare__best {
  display: flex;
  align-items: center;
  gap: 3px;
  margin-top: 5px;
  font-size: 0.63rem;
  font-weight: 800;
  color: var(--mint-strong, #2f7a59);
  line-height: 1.3;
}
.price-compare__missing-text {
  font-weight: 700;
  color: var(--text-soft);
  margin-bottom: 4px;
}
.price-compare__warn {
  color: var(--clay-strong, #8f614e);
  font-weight: 700;
  margin-top: 2px;
}
</style>
