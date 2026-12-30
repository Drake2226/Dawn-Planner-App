<template>
  <ClaySheet
    :model-value="modelValue"
    title="Look up a product"
    subtitle="Open Food Facts product info only — no prices or spending are imported."
    @update:model-value="onVisible"
  >
    <form id="product-lookup-form" class="stack-sm" novalidate @submit.prevent="lookup()">
      <p v-if="error" class="form-error" role="alert">
        <CircleAlert :size="16" style="flex-shrink: 0; margin-top: 1px" />
        <span>{{ error }}</span>
      </p>

      <label class="field">
        <span class="field-label">Barcode</span>
        <input
          v-model.trim="barcode"
          class="field-input"
          type="text"
          inputmode="numeric"
          autocomplete="off"
          maxlength="20"
          placeholder="e.g. 3017620422003"
          :disabled="busy !== ''"
        />
        <span class="field-hint">8 to 14 digits. Spaces and dashes are ignored.</span>
      </label>

      <div class="row wrap" style="gap: 4px 8px; align-items: center">
        <button type="button" class="text-link inline-link" :disabled="busy !== ''" @click="runTest">
          <LoaderCircle v-if="busy === 'test'" :size="14" class="spin" />
          <Link2 v-else :size="14" />
          {{ busy === 'test' ? 'Testing…' : 'Test connection' }}
        </button>
        <span class="tiny">Runs a lookup with barcode {{ TEST_BARCODE }}.</span>
      </div>

      <div v-if="product" class="product-card">
        <div class="row-start" style="gap: 10px; align-items: flex-start">
          <img
            v-if="product.imageUrl && !imageBroken"
            :src="product.imageUrl"
            :alt="`Product image for ${product.name}`"
            class="product-image"
            loading="lazy"
            referrerpolicy="no-referrer"
            @error="imageBroken = true"
          />
          <div class="grow">
            <p class="product-name">{{ product.name }}</p>
            <p class="tiny">
              <template v-if="product.brand">{{ product.brand }} · </template>Barcode {{ product.code }}<template v-if="product.quantity"> · {{ product.quantity }}</template>
            </p>
            <div class="row wrap" style="gap: 6px; margin-top: 6px">
              <span v-if="product.nutritionGrade" class="badge badge--butter">Nutri-Score {{ product.nutritionGrade }}</span>
              <span v-for="category in product.categories" :key="category" class="badge">{{ category }}</span>
            </div>
          </div>
        </div>
        <a
          v-if="product.productUrl"
          class="text-link inline-link"
          :href="product.productUrl"
          target="_blank"
          rel="noopener noreferrer"
        >
          <ExternalLink :size="14" /> View on Open Food Facts
        </a>
        <p class="tiny">Product information is shown for reference only. No prices, budgets or spending were changed.</p>
      </div>

      <p class="form-note">
        <Info :size="16" style="flex-shrink: 0; margin-top: 1px" />
        <span>
          A successful lookup verifies the Open Food Facts connector and marks it connected. Product lookups never add
          benchmark rows or transactions.
        </span>
      </p>
    </form>

    <template #footer>
      <button type="button" class="btn btn-ghost" :disabled="busy !== ''" @click="close">Close</button>
      <button type="submit" form="product-lookup-form" class="btn btn-primary" :disabled="busy !== '' || !barcode">
        <LoaderCircle v-if="busy === 'lookup'" :size="17" class="spin" />
        <Search v-else :size="17" />
        {{ busy === 'lookup' ? 'Looking up…' : 'Look up product' }}
      </button>
    </template>
  </ClaySheet>
</template>

<script setup>
import { ref, watch } from 'vue'
import { CircleAlert, ExternalLink, Info, Link2, LoaderCircle, Search } from 'lucide-vue-next'
import ClaySheet from 'src/components/ClaySheet.vue'
import { OPEN_FOOD_FACTS_TEST_BARCODE, isValidBarcode, normalizeBarcode } from 'src/utils/connectors'
import { lookupOpenFoodFactsProduct, testOpenFoodFactsConnection } from 'src/services/IntegrationService'

const props = defineProps({
  modelValue: { type: Boolean, default: false }
})
const emit = defineEmits(['update:modelValue', 'updated'])

const TEST_BARCODE = OPEN_FOOD_FACTS_TEST_BARCODE

const barcode = ref('')
const busy = ref('')
const error = ref('')
const product = ref(null)
const imageBroken = ref(false)

function onVisible(value) {
  emit('update:modelValue', value)
}

function close() {
  emit('update:modelValue', false)
}

async function lookup() {
  if (busy.value) return
  error.value = ''
  const code = normalizeBarcode(barcode.value)
  if (!isValidBarcode(code)) {
    error.value = 'Enter a valid barcode with 8 to 14 digits.'
    return
  }
  busy.value = 'lookup'
  product.value = null
  imageBroken.value = false
  try {
    const result = await lookupOpenFoodFactsProduct(code)
    product.value = result
    emit('updated')
  } catch (err) {
    error.value = err?.message || 'Could not look up that barcode.'
  } finally {
    busy.value = ''
  }
}

async function runTest() {
  if (busy.value) return
  error.value = ''
  barcode.value = TEST_BARCODE
  busy.value = 'test'
  product.value = null
  imageBroken.value = false
  try {
    const result = await testOpenFoodFactsConnection()
    product.value = result
    emit('updated')
  } catch (err) {
    error.value = err?.message || 'Could not verify the Open Food Facts connection.'
  } finally {
    busy.value = ''
  }
}

watch(() => props.modelValue, open => {
  if (!open) return
  barcode.value = ''
  busy.value = ''
  error.value = ''
  product.value = null
  imageBroken.value = false
})
</script>

<style scoped>
.product-card {
  background: var(--surface-muted);
  border-radius: 16px;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.product-image {
  width: 76px;
  height: 76px;
  border-radius: 14px;
  object-fit: cover;
  background: var(--surface);
  flex-shrink: 0;
}

.product-name {
  font-size: 1rem;
  font-weight: 800;
  line-height: 1.3;
}

.inline-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.spin {
  animation: spin 0.8s linear infinite;
}
</style>
