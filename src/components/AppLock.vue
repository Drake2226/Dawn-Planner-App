<template>
  <div class="lock-screen">
    <span class="lock-blob lock-blob--one"></span>
    <span class="lock-blob lock-blob--two"></span>

    <div class="lock-content" :class="{ shake }">
      <BrandMark :size="128" />
      <p class="eyebrow" style="margin-top: 18px">Dawn Planner is locked</p>
      <h1 class="boot-title" style="margin-top: 4px">Welcome back{{ settings.name ? `, ${settings.name}` : '' }}</h1>
      <p class="tiny" style="margin-top: 6px">Enter your PIN to open your private planner.</p>

      <div class="lock-dots" aria-label="PIN entry" role="status">
        <span
          v-for="index in pinLength"
          :key="index"
          class="lock-dot"
          :class="{ filled: pin.length >= index }"
        ></span>
      </div>
      <p class="lock-error" role="alert">{{ error }}</p>

      <div class="keypad" @keydown="onKeydown">
        <button
          v-for="digit in ['1', '2', '3', '4', '5', '6', '7', '8', '9']"
          :key="digit"
          type="button"
          :aria-label="`Digit ${digit}`"
          @click="press(digit)"
        >
          {{ digit }}
        </button>
        <button type="button" aria-label="Delete last digit" @click="backspace">
          <Delete :size="24" />
        </button>
        <button type="button" aria-label="Digit 0" @click="press('0')">0</button>
        <button
          type="button"
          class="keypad--primary"
          aria-label="Unlock"
          :disabled="pin.length < pinLength || checking"
          @click="verify"
        >
          <Check :size="26" :stroke-width="2.8" />
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { Delete, Check } from 'lucide-vue-next'
import BrandMark from 'src/components/BrandMark.vue'
import { useSettingsStore } from 'src/stores/settings'
import { useUiStore } from 'src/stores/ui'

const settings = useSettingsStore()
const ui = useUiStore()

const pin = ref('')
const error = ref('')
const shake = ref(false)
const checking = ref(false)

const pinLength = computed(() => Math.max(4, Number(settings.lock.pinLength) || 6))

function press(digit) {
  if (checking.value || pin.value.length >= pinLength.value) return
  error.value = ''
  pin.value += String(digit)
  if (pin.value.length === pinLength.value) {
    setTimeout(() => verify(), 120)
  }
}

function backspace() {
  if (checking.value) return
  pin.value = pin.value.slice(0, -1)
  error.value = ''
}

async function verify() {
  if (checking.value || pin.value.length < 4) return
  checking.value = true
  try {
    const ok = await settings.verifyLockPin(pin.value)
    if (ok) {
      pin.value = ''
      error.value = ''
      ui.unlock()
    } else {
      error.value = 'Incorrect PIN. Try again.'
      pin.value = ''
      shake.value = false
      await nextTick()
      shake.value = true
      setTimeout(() => { shake.value = false }, 420)
    }
  } catch {
    error.value = 'Could not check the PIN. Try again.'
  } finally {
    checking.value = false
  }
}

function onKeydown(event) {
  if (/^\d$/.test(event.key)) {
    event.preventDefault()
    press(event.key)
  } else if (event.key === 'Backspace') {
    event.preventDefault()
    backspace()
  } else if (event.key === 'Enter') {
    event.preventDefault()
    verify()
  }
}

onMounted(() => {
  // Physical keyboards are handy on desktop and Chromebooks.
  window.addEventListener('keydown', onKeydown)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
})
</script>
