<template>
  <div class="lock-screen" :class="{ 'lock-screen--passcode': step === 'passcode' }">
    <span class="lock-blob lock-blob--one"></span>
    <span class="lock-blob lock-blob--two"></span>

    <button
      v-if="step === 'passcode'"
      type="button"
      class="lock-back"
      :disabled="checking"
      @click="backToMethods"
    >
      <ArrowLeft :size="16" />
      Back
    </button>

    <div class="lock-content" :class="{ shake: step === 'passcode' && shake, 'lock-content--method': step === 'method' }">
      <BrandMark :size="128" />

      <template v-if="step === 'method'">
        <p class="eyebrow" style="margin-top: 18px">Dawn Planner is locked</p>
        <h1 class="boot-title" style="margin-top: 4px">Welcome back{{ settings.name ? `, ${settings.name}` : '' }}</h1>
        <p class="tiny" style="margin-top: 6px">
          {{ methodNote }}
        </p>

        <div class="lock-methods" role="group" aria-label="Unlock method">
          <button
            type="button"
            class="lock-method-option"
            :disabled="biometricDisabled"
            :aria-busy="biometricBusy || biometricChecking"
            :aria-label="biometricLoginLabel"
            @click="unlockWithBiometric"
          >
            <span class="lock-method-option__icon" aria-hidden="true">
              <component :is="biometricIcon" :size="38" :stroke-width="1.8" />
            </span>
            <span class="lock-method-option__label">{{ biometricLoginLabel }}</span>
            <span class="lock-method-option__note">{{ biometricNote }}</span>
          </button>

          <button
            v-if="hasPin"
            type="button"
            class="lock-method-option"
            :disabled="biometricBusy"
            aria-label="Passcode login"
            @click="openPasscode"
          >
            <span class="lock-method-option__icon" aria-hidden="true">
              <Grid3x3 :size="38" :stroke-width="1.8" />
            </span>
            <span class="lock-method-option__label">Passcode Login</span>
            <span class="lock-method-option__note" aria-hidden="true"></span>
          </button>
        </div>

        <p class="lock-error" role="alert">{{ error }}</p>
      </template>

      <template v-else-if="step === 'passcode'">
        <p class="eyebrow">Passcode required</p>
        <h1 class="boot-title" style="margin-top: 4px">Enter your passcode</h1>
        <p class="tiny" style="margin-top: 6px">Use the app passcode you set in Settings.</p>

        <div class="lock-dots" aria-label="Passcode entry" role="status">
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
      </template>
    </div>

    <q-dialog
      :model-value="step === 'success'"
      persistent
      transition-show="scale"
      transition-hide="scale"
    >
      <div class="lock-success-card" role="dialog" aria-modal="true" aria-labelledby="lock-success-title">
        <div class="lock-success-icon" aria-hidden="true">
          <Check :size="34" :stroke-width="3" />
        </div>
        <p class="eyebrow">Unlocked</p>
        <h2 id="lock-success-title" class="lock-success-title">
          Welcome back{{ settings.name ? `, ${settings.name}` : '' }}
        </h2>
        <p class="lock-success-text">{{ successMessage }}</p>
        <button type="button" class="btn btn-primary lock-success-btn" autofocus @click="finishUnlock">
          <Check :size="19" :stroke-width="2.8" />
          Continue
        </button>
      </div>
    </q-dialog>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { Delete, Check, ScanFace, FingerprintPattern, Grid3x3, ArrowLeft } from 'lucide-vue-next'
import BrandMark from 'src/components/BrandMark.vue'
import { useSettingsStore } from 'src/stores/settings'
import { useUiStore } from 'src/stores/ui'
import { getBiometricAvailability, verifyBiometric } from 'src/services/BiometricService'

const settings = useSettingsStore()
const ui = useUiStore()

const step = ref('method')
const unlockedWith = ref('')
const pin = ref('')
const error = ref('')
const shake = ref(false)
const checking = ref(false)
const biometricAvailable = ref(false)
const biometricChecking = ref(Boolean(settings.lock.biometric))
const biometricLabel = ref('Biometrics')
const biometricKind = ref('biometric')
const biometricBusy = ref(false)
let disposed = false

const hasPin = computed(() => Boolean(settings.lock.pinHash))
const pinLength = computed(() => Math.max(4, Number(settings.lock.pinLength) || 6))
const biometricLoginLabel = computed(() => `${biometricLabel.value} Login`)
const biometricIcon = computed(() => (
  ['faceId', 'face'].includes(biometricKind.value) ? ScanFace : FingerprintPattern
))
const biometricDisabled = computed(() => (
  !settings.lock.biometric || biometricBusy.value || biometricChecking.value || !biometricAvailable.value
))
const methodNote = computed(() => {
  if (!settings.lock.biometric) return 'Use your app passcode to open your private planner.'
  if (!hasPin.value) return `Use ${biometricLabel.value} to open your private planner.`
  return 'Choose how to open your private planner.'
})
const biometricNote = computed(() => {
  if (!settings.lock.biometric) return 'Not set up'
  if (biometricChecking.value) return 'Checking…'
  if (biometricBusy.value) return 'Waiting…'
  if (!biometricAvailable.value) return 'Unavailable'
  return ''
})
const successMessage = computed(() => (
  unlockedWith.value === 'biometric'
    ? `${biometricLabel.value} confirmed. Your planner is ready.`
    : 'Passcode accepted. Your planner is ready.'
))

function showSuccess(method) {
  unlockedWith.value = method
  pin.value = ''
  error.value = ''
  step.value = 'success'
}

function finishUnlock() {
  step.value = 'method'
  ui.unlock()
}

function openPasscode() {
  if (biometricBusy.value || !hasPin.value) return
  error.value = ''
  pin.value = ''
  step.value = 'passcode'
}

function backToMethods() {
  if (checking.value) return
  pin.value = ''
  error.value = ''
  step.value = 'method'
}

async function unlockWithBiometric() {
  if (!settings.lock.biometric || biometricBusy.value || checking.value || !biometricAvailable.value) return
  biometricBusy.value = true
  error.value = ''
  try {
    const result = await verifyBiometric({ credentialId: settings.lock.biometricId })
    if (result.ok) {
      biometricBusy.value = false
      showSuccess('biometric')
      return
    }
    error.value = result.reason === 'cancelled'
      ? `${biometricLabel.value} was cancelled. Try again or use your passcode.`
      : result.message || `${biometricLabel.value} did not work. Use your passcode.`
  } catch {
    error.value = `${biometricLabel.value} did not work. Use your passcode.`
  } finally {
    biometricBusy.value = false
  }
}

function press(digit) {
  if (step.value !== 'passcode' || checking.value || pin.value.length >= pinLength.value) return
  error.value = ''
  pin.value += String(digit)
  if (pin.value.length === pinLength.value) {
    setTimeout(() => verify(), 120)
  }
}

function backspace() {
  if (step.value !== 'passcode' || checking.value) return
  pin.value = pin.value.slice(0, -1)
  error.value = ''
}

async function verify() {
  if (step.value !== 'passcode' || checking.value || pin.value.length < 4) return
  checking.value = true
  try {
    const ok = await settings.verifyLockPin(pin.value)
    if (step.value !== 'passcode') return
    if (ok) {
      showSuccess('passcode')
    } else {
      error.value = 'Incorrect passcode. Try again.'
      pin.value = ''
      shake.value = false
      await nextTick()
      shake.value = true
      setTimeout(() => { shake.value = false }, 420)
    }
  } catch {
    error.value = 'Could not check the passcode. Try again.'
  } finally {
    checking.value = false
  }
}

function onKeydown(event) {
  if (step.value !== 'passcode') return
  if (/^\d$/.test(event.key)) {
    event.preventDefault()
    press(event.key)
  } else if (event.key === 'Backspace') {
    event.preventDefault()
    backspace()
  } else if (event.key === 'Enter') {
    event.preventDefault()
    verify()
  } else if (event.key === 'Escape') {
    event.preventDefault()
    backToMethods()
  }
}

onMounted(async () => {
  // Physical keyboards are handy on desktop and Chromebooks.
  window.addEventListener('keydown', onKeydown)
  if (!settings.lock.biometric) return
  try {
    const info = await getBiometricAvailability()
    if (disposed) return
    biometricAvailable.value = Boolean(info?.available)
    biometricLabel.value = info?.label || 'Biometrics'
    biometricKind.value = info?.kind || 'biometric'
    if (!biometricAvailable.value && !settings.lock.pinHash) {
      error.value = info?.message || `${biometricLabel.value} is not available now.`
    }
  } catch {
    biometricAvailable.value = false
    if (!settings.lock.pinHash) error.value = 'Biometric unlock is not available now.'
  } finally {
    biometricChecking.value = false
  }
})

onBeforeUnmount(() => {
  disposed = true
  window.removeEventListener('keydown', onKeydown)
})
</script>
