<template>
  <span class="brand-mark" :style="markStyle" aria-hidden="true">
    <img
      class="brand-mark__img"
      :src="logoUrl"
      alt=""
      width="1299"
      height="1211"
      decoding="async"
      draggable="false"
    />
  </span>
</template>

<script setup>
import { computed } from 'vue'

const props = defineProps({
  size: { type: Number, default: 64 }
})

const logoUrl = `${import.meta.env.BASE_URL}assets/Dawn_Planner_logo_no_background.png`

const markStyle = computed(() => ({
  width: `${props.size}px`,
  height: `${props.size}px`
}))
</script>

<style scoped>
.brand-mark {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.brand-mark__img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
  user-select: none;
  filter: drop-shadow(3px 4px 4px rgba(124, 90, 61, 0.25));
}

:global(body.body--dark .brand-mark__img) {
  filter: drop-shadow(3px 4px 5px rgba(0, 0, 0, 0.45));
}
</style>
