<template>
  <header class="page-header">
    <div class="page-header-left">
      <div class="grow">
        <p v-if="eyebrow" class="eyebrow">{{ eyebrow }}</p>
        <h1 class="page-title">{{ title }}</h1>
        <p class="page-subtitle">{{ subtitle }}</p>
      </div>
    </div>
    <div v-if="$slots.actions || showBack" class="page-header-actions">
      <slot name="actions" />
      <button
        v-if="showBack"
        type="button"
        class="icon-btn page-header__back"
        :aria-label="backAriaLabel"
        :title="backAriaLabel"
        @click="handleBack"
      >
        <ArrowLeft :size="19" />
      </button>
    </div>
  </header>
</template>

<script setup>
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowLeft } from 'lucide-vue-next'

const props = defineProps({
  title: { type: String, required: true },
  subtitle: { type: String, default: '' },
  eyebrow: { type: String, default: '' },
  back: { type: Boolean, default: false },
  backTo: { type: String, default: '' },
  backLabel: { type: String, default: '' }
})
const emit = defineEmits(['back'])

const route = useRoute()
const router = useRouter()

const explicitBack = computed(() => Boolean(props.back || props.backTo || route.meta?.backTo))
const showBack = computed(() => explicitBack.value || (route.meta?.nav === 'more' && route.path !== '/more'))

const backAriaLabel = computed(() => {
  const label = props.backLabel || route.meta?.backLabel
  if (label) return `Back to ${label}`
  const target = props.backTo || route.meta?.backTo
  if (target === '/more') return 'Back to More'
  if (target === '/journal') return 'Back to Journal'
  if (target === '/finance') return 'Back to Finance'
  if (props.back) return 'Go back'
  return 'Back to More'
})

function handleBack() {
  const target = props.backTo || route.meta?.backTo
  if (target) {
    router.push(target)
    return
  }
  if (props.back) {
    emit('back')
    return
  }
  router.push('/more')
}
</script>

<style scoped>
.page-header-actions {
  flex-wrap: wrap;
  justify-content: flex-end;
}
.page-header__back {
  flex-shrink: 0;
}
</style>
