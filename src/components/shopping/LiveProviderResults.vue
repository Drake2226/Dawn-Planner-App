<template>
  <div v-if="loading || result" class="live-results">
    <div v-if="loading" class="live-results__loading">
      <div class="boot-spinner"></div>
      <p class="tiny">Checking live provider prices…</p>
    </div>

    <ClayCard v-else-if="!result.ok" padding="sm" class="live-results__error">
      <p class="form-error" role="alert" style="margin: 0">
        <CircleAlert :size="15" style="flex-shrink: 0; margin-top: 1px" />
        <span>{{ result.message || 'Live prices are unavailable right now.' }}</span>
      </p>
      <p v-if="result.quota" class="tiny" style="margin-top: 7px">
        Daily remaining: {{ result.quota.daily_remaining ?? '—' }} · Monthly remaining: {{ result.quota.monthly_remaining ?? '—' }}
      </p>
    </ClayCard>

    <ClayCard v-else padding="md" class="live-results__card">
      <div class="row-between" style="gap: 8px; flex-wrap: wrap; align-items: flex-start">
        <div>
          <p class="eyebrow">Live provider comparison</p>
          <h3 class="section-title" style="margin-top: 2px">{{ result.matches.length }} matched product{{ result.matches.length === 1 ? '' : 's' }}</h3>
          <p class="tiny" style="margin-top: 3px">
            AZ Labs · {{ result.meta?.cached ? 'short-lived cache' : 'fetched live' }}
            <template v-if="result.meta?.fetchedAt"> · {{ formatWhen(result.meta.fetchedAt) }}</template>
          </p>
        </div>
        <div class="row-center" style="gap: 6px; flex-wrap: wrap">
          <PriceSourceBadge source-key="azlabs" state="verified_retailer_listing" />
          <span v-if="result.cheapest" class="badge badge--mint">Lowest {{ money(result.cheapest.price_minor) }} · {{ result.cheapest.retailer_label }}</span>
        </div>
      </div>

      <p class="tiny live-results__note">
        Short-lived shopper-session result. Not written into local price history. Prices, stock, and pack sizes come from the provider; missing prices remain unavailable.
      </p>

      <p v-if="!result.matches.length" class="tiny" style="margin-top: 10px">No live prices found for “{{ query }}”. Missing prices stay unavailable.</p>
      <div v-else class="stack-sm" style="margin-top: 9px">
        <div v-for="(match, matchIndex) in result.matches" :key="`${match.name}-${matchIndex}`" class="live-match">
          <div class="row-between" style="gap: 8px; flex-wrap: wrap">
            <div>
              <p class="strong" style="font-size: 0.86rem">{{ match.name }}</p>
              <p class="tiny">{{ match.size || 'Pack size not stated' }}<template v-if="match.matched_by"> · matched by {{ match.matched_by }}</template></p>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" @click="$emit('report', match)">
              <Camera :size="13" /> Report a price
            </button>
          </div>
          <div class="live-offers">
            <div v-for="offer in match.offers" :key="`${offer.source_record_id}-${offer.retailer_slug}`" class="live-offer">
              <div class="row-between" style="gap: 8px; align-items: flex-start">
                <div class="grow" style="min-width: 0">
                  <p class="strong" style="font-size: 0.82rem">{{ offer.retailer_label }}<template v-if="offer.provider_store_name && offer.provider_store_name !== offer.retailer_label"> · {{ offer.provider_store_name }}</template></p>
                  <p class="tiny" style="overflow-wrap: anywhere">{{ offer.product_name }}</p>
                  <p class="tiny">{{ offer.package_quantity }} {{ offer.unit }}<template v-if="offer.unit_price_minor !== null"> · {{ money(offer.unit_price_minor) }}/{{ offer.normalized_unit }}</template></p>
                </div>
                <div class="live-offer__price">
                  <p class="strong" style="font-size: 0.9rem">{{ money(offer.price_minor) }}</p>
                  <p v-if="offer.regular_price_minor !== null && offer.regular_price_minor > offer.price_minor" class="tiny">Regular {{ money(offer.regular_price_minor) }}</p>
                  <p v-if="offer.promotional_price_minor !== null" class="tiny">Promo {{ money(offer.promotional_price_minor) }}</p>
                  <p v-if="offer.member_price_minor !== null" class="tiny">Member {{ money(offer.member_price_minor) }}</p>
                </div>
              </div>
              <div class="row-center live-offer__meta" style="gap: 5px; flex-wrap: wrap">
                <PriceSourceBadge source-key="azlabs" :state="offer.verification_state" />
                <span class="badge badge--pastel">{{ offer.pricing_scope || 'national' }}</span>
                <span class="badge badge--pastel">{{ stockLabel(offer.availability_status) }}</span>
                <span v-if="offer.price_channel" class="badge badge--pastel">{{ String(offer.price_channel).replace(/_/g, ' ') }}</span>
              </div>
              <p class="tiny" style="margin-top: 4px; line-height: 1.4">
                <template v-if="offer.observed_at">Observed {{ formatWhen(offer.observed_at) }} · </template>
                Fetched {{ formatWhen(offer.fetched_at) }}
                <template v-if="offer.source_attribution"> · {{ offer.source_attribution }}</template>
              </p>
              <a v-if="offer.retailer_url" :href="offer.retailer_url" target="_blank" rel="noopener noreferrer" class="text-link" style="margin-top: 4px; padding-left: 0">
                Open retailer listing
              </a>
            </div>
          </div>
        </div>
      </div>

      <p v-if="result.meta?.quota" class="tiny" style="margin-top: 9px">
        AZ Labs quota remaining — today {{ result.meta.quota.daily_remaining }}/{{ result.meta.quota.daily_limit }}, this month {{ result.meta.quota.monthly_remaining }}/{{ result.meta.quota.monthly_limit }}.
      </p>
    </ClayCard>
  </div>
</template>

<script setup>
import ClayCard from 'src/components/ClayCard.vue'
import PriceSourceBadge from './PriceSourceBadge.vue'
import { CircleAlert, Camera } from 'lucide-vue-next'
import { formatMoney } from 'src/utils/money'

const props = defineProps({
  result: { type: Object, default: null },
  loading: { type: Boolean, default: false },
  query: { type: String, default: '' }
})
defineEmits(['report'])

function money(value) {
  return formatMoney(Number(value) || 0, 'PHP')
}
function stockLabel(value) {
  return { in_stock: 'In stock', out_of_stock: 'Out of stock', unknown: 'Stock unknown' }[value] || 'Stock unknown'
}
function formatWhen(value) {
  if (!value) return ''
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return String(value).slice(0, 16)
  return date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}
</script>

<style scoped>
.live-results__loading {
  display: grid;
  justify-items: center;
  gap: 8px;
  padding: 20px 0;
}
.live-results__note {
  margin-top: 7px;
  line-height: 1.45;
}
.live-match {
  padding: 10px;
  border-radius: 18px;
  background: var(--surface-muted);
}
.live-offers {
  display: grid;
  gap: 7px;
  margin-top: 7px;
}
.live-offer {
  padding: 9px 10px;
  border-radius: 14px;
  background: var(--surface);
  border: 1px solid var(--border-soft);
}
.live-offer__price {
  flex-shrink: 0;
  text-align: right;
}
.live-offer__meta {
  justify-content: flex-start;
  margin-top: 5px;
}
</style>
