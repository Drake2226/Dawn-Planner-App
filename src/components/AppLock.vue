<template>
  <div class="lock-screen">
    <span class="lock-blob lock-blob--one"></span>
    <span class="lock-blob lock-blob--two"></span>

    <div class="lock-content" :class="{ shake }">
      <BrandMark :size="128" />
      <p class="eyebrow" style="margin-top: 18px">Dawn Planner is locked</p>
      <h1 class="boot-title" style="margin-top: 4px">Welcome back{{ settings.name ? `, ${settings.name}` : '' }}</h1>
      <p class="tiny" style="margin-top: 6px">
        {{ biometricAvailable ? `Enter your PIN or use ${biometricLabel} to open your private planner.` : 'Enter your PIN to open your private planner.' }}
      </p>

      <button
        v-if="biometricAvailable"
        type="button"
        class="btn btn-soft lock-biometric-btn"
        :disabled="biometricBusy || checking"
        @click="unlockWithBiometric()"
      >
        <ScanFace :size="19" />
        {{ biometricBusy ? `Waiting for ${biometricLabel}…` : `Unlock with ${biometricLabel}` }}
      </button>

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
import { Delete, Check, ScanFace } from 'lucide-vue-next'
import BrandMark from 'src/components/BrandMark.vue'
import { useSettingsStore } from 'src/stores/settings'
import { useUiStore } from 'src/stores/ui'
import { getBiometricAvailability, verifyBiometric } from 'src/services/BiometricService'

const settings = useSettingsStore()
const ui = useUiStore()

const pin = ref('')
const error = ref('')
const shake = ref(false)
const checking = ref(false)
const biometricAvailable = ref(false)
const biometricLabel = ref('Biometrics')
const biometricBusy = ref(false)
let autoPrompted = false

const pinLength = computed(() => Math.max(4, Number(settings.lock.pinLength) || 6))

async function unlockWithBiometric({ auto = false } = {}) {
  if (biometricBusy.value || checking.value) return
  biometricBusy.value = true
  try {
    const result = await verifyBiometric({ credentialId: settings.lock.biometricId })
    if (result.ok) {
      pin.value = ''
      error.value = ''
      ui.unlock()
      return
    }
    if (result.reason === 'cancelled') {
      error.value = auto
        ? ''
        : result.message || `${biometricLabel.value} was cancelled. Try again or use your PIN.`
    } else {
      error.value = result.message || `${biometricLabel.value} did not work. Use your PIN.`
    }
  } catch {
    error.value = `${biometricLabel.value} did not work. Use your PIN.`
  } finally {
    biometricBusy.value = false
  }
}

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

onMounted(async () => {
  // Physical keyboards are handy on desktop and Chromebooks.
  window.addEventListener('keydown', onKeydown)
  if (!settings.lock.biometric) return
  try {
    const info = await getBiometricAvailability()
    if (!info.available) return
    biometricAvailable.value = true
    biometricLabel.value = info.label || 'Biometrics'
    if (!autoPrompted) {
      autoPrompted = true
      // Ask once on open; cancelling quietly leaves the PIN keypad ready.
      await unlockWithBiometric({ auto: true })
    }
  } catch {
    // PIN entry always stays available.
  }
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
})
</script>
