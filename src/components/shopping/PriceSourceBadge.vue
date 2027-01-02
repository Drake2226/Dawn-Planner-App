<template>
  <span class="badge price-source-badge" :class="badgeClass">{{ text }}</span>
</template>

<script setup>
import { computed } from 'vue'

const props = defineProps({
  sourceKey: { type: String, default: '' },
  label: { type: String, default: '' },
  state: { type: String, default: '' },
  status: { type: String, default: '' }
})

const SOURCE_LABELS = {
  azlabs: 'AZ Labs live',
  apihubph: 'API Hub PH',
  open_prices: 'Open Prices',
  community: 'Community',
  manual: 'Manual entry',
  government_reference: 'Government reference'
}
const STATE_LABELS = {
  verified_retailer_listing: 'Verified retailer listing',
  recently_checked: 'Recently checked',
  admin_verified: 'Admin verified',
  user_reported: 'User reported',
  government_reference: 'Government reference',
  stale: 'Stale',
  unavailable: 'Unavailable'
}

const text = computed(() => props.label || STATE_LABELS[props.state] || SOURCE_LABELS[props.sourceKey] || 'Price source')
const badgeClass = computed(() => {
  if (props.state === 'verified_retailer_listing') return 'badge--mint'
  if (props.state === 'recently_checked' || props.state === 'admin_verified') return 'badge--sky'
  if (props.state === 'government_reference') return 'badge--lavender'
  if (props.state === 'user_reported') return 'badge--butter'
  if (props.state === 'stale' || props.state === 'unavailable') return 'badge--pastel'
  if (props.sourceKey === 'azlabs' || props.sourceKey === 'apihubph') return 'badge--mint'
  if (props.sourceKey === 'community' || props.sourceKey === 'manual') return 'badge--sky'
  return 'badge--butter'
})
</script>
