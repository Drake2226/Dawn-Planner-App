import { Capacitor } from '@capacitor/core'
import { base64ToBytes, bytesToBase64 } from 'src/utils/security'
import {
  biometricLabel,
  isAppleTouchDevice,
  isBiometricCancel,
  nativeBiometricEnrollError,
  nativeBiometricKind,
  nativeBiometricUnavailableError,
  nativeBiometricVerifyError,
  webBiometricEnrollError,
  webBiometricLabel,
  webBiometricVerifyError
} from 'src/utils/biometric'

// Biometric unlock has two backends:
//  - Native Android/iOS builds: @aparajita/capacitor-biometric-auth, loaded
//    lazily so web bundles never touch the native plugin.
//  - Web / installed PWA: WebAuthn platform authenticator (Face ID, Touch ID,
//    Android fingerprint or device screen lock) with the credential id stored
//    locally.
// Neither backend replaces the PIN: it always stays available as a fallback.

const RP_NAME = 'Dawn Planner'
const USER_NAME = 'dawn-planner-local'
const USER_DISPLAY_NAME = 'Dawn Planner'

let nativeModulePromise = null

function isNative() {
  return Capacitor.isNativePlatform()
}

async function nativeBiometric() {
  if (!nativeModulePromise) {
    nativeModulePromise = import('@aparajita/capacitor-biometric-auth').catch(error => {
      nativeModulePromise = null
      throw error
    })
  }
  return nativeModulePromise
}

function randomBytes(length) {
  const bytes = new Uint8Array(length)
  crypto.getRandomValues(bytes)
  return bytes
}

function toBase64Url(bytes) {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(value) {
  const base = String(value || '').replace(/-/g, '+').replace(/_/g, '/')
  const padded = base + '='.repeat((4 - (base.length % 4)) % 4)
  return base64ToBytes(padded)
}

function webAvailable() {
  return Boolean(
    typeof window !== 'undefined' &&
    window.isSecureContext &&
    typeof window.PublicKeyCredential === 'function' &&
    navigator.credentials &&
    typeof navigator.credentials.get === 'function' &&
    typeof navigator.credentials.create === 'function'
  )
}

function webUserAgent() {
  return typeof navigator !== 'undefined' ? navigator.userAgent || '' : ''
}

function webLabel() {
  return webBiometricLabel(webUserAgent())
}

// On iPhone and iPad, check that the device platform authenticator is usable
// (Face ID / Touch ID with a passcode) before offering Face ID lock. Other
// platforms keep the plain WebAuthn check, which works better on Android.
async function applePlatformAuthenticatorReady() {
  if (!isAppleTouchDevice(webUserAgent())) return true
  const check = typeof window !== 'undefined' && window.PublicKeyCredential
    ? window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable
    : null
  if (typeof check !== 'function') return true
  try {
    return Boolean(await check.call(window.PublicKeyCredential))
  } catch {
    return true
  }
}

export async function getBiometricAvailability() {
  if (typeof window === 'undefined') {
    return {
      available: false,
      supported: false,
      label: 'Biometrics',
      kind: 'biometric',
      reason: 'unavailable',
      message: 'Biometric unlock is not available here.'
    }
  }
  if (isNative()) {
    const platform = Capacitor.getPlatform()
    try {
      const { BiometricAuth } = await nativeBiometric()
      const result = await BiometricAuth.checkBiometry()
      const kind = nativeBiometricKind(result?.biometryType, result?.biometryTypes)
      const label = biometricLabel(kind, platform)
      if (result?.isAvailable) {
        return { available: true, supported: true, kind, label, reason: '', message: '' }
      }
      // The plugin puts the failure code (and on iOS the Face ID usage
      // description hint) in the result instead of throwing.
      const code = result?.code || (result?.deviceIsSecure === false ? 'passcodeNotSet' : '')
      const mapped = nativeBiometricUnavailableError(code, {
        platform,
        label,
        reason: result?.reason
      })
      return { available: false, supported: false, kind, label, ...mapped }
    } catch (error) {
      const code = error?.code || error?.name || ''
      const label = biometricLabel('biometric', platform)
      const mapped = nativeBiometricUnavailableError(code, {
        platform,
        label,
        reason: error?.message
      })
      return { available: false, supported: false, kind: 'biometric', label, ...mapped }
    }
  }
  const label = webLabel()
  // Expose the setting whenever WebAuthn exists instead of hiding it behind
  // isUserVerifyingPlatformAuthenticatorAvailable(). That check returns false
  // on some Android devices and installed PWAs even though the OS prompt works.
  const supported = webAvailable()
  if (!supported) {
    return {
      available: false,
      supported: false,
      label,
      kind: 'web',
      reason: 'unavailable',
      message: 'Biometric unlock needs a secure HTTPS connection and a browser with WebAuthn support.'
    }
  }
  if (!(await applePlatformAuthenticatorReady())) {
    return {
      available: false,
      supported: true,
      label,
      kind: 'web',
      reason: 'notEnrolled',
      message: 'Set up Face ID and a passcode on this iPhone, then try again.'
    }
  }
  return { available: true, supported: true, label, kind: 'web', reason: '', message: '' }
}

// Confirms the user's identity and returns the credential id to store for web
// verification (empty string on native, which uses the OS prompt directly).
async function runEnrollBiometric() {
  if (isNative()) {
    try {
      const { BiometricAuth, AndroidBiometryStrength } = await nativeBiometric()
      await BiometricAuth.authenticate({
        reason: 'Confirm your identity to turn on biometric unlock',
        cancelTitle: 'Cancel',
        androidTitle: 'Turn on biometric unlock',
        androidSubtitle: 'Confirm your fingerprint or face',
        allowDeviceCredential: false,
        androidConfirmationRequired: false,
        // Weak biometry lets Android face unlock work on phones that only
        // provide a convenience-class face sensor.
        androidBiometryStrength: AndroidBiometryStrength?.weak ?? 0
      })
      return ''
    } catch (error) {
      const code = error?.code || error?.name
      if (!isBiometricCancel(code)) console.warn('Native biometric setup failed:', error)
      throw new Error(nativeBiometricEnrollError(code))
    }
  }
  if (!webAvailable()) {
    throw new Error('Biometric unlock needs a secure HTTPS connection and a browser with WebAuthn support.')
  }
  let credential = null
  try {
    credential = await navigator.credentials.create({
      publicKey: {
        challenge: randomBytes(32),
        rp: { name: RP_NAME },
        user: {
          id: randomBytes(16),
          name: USER_NAME,
          displayName: USER_DISPLAY_NAME
        },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 }
        ],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          // Keep the credential as a local platform credential instead of a
          // discoverable passkey, which can be routed to a password manager.
          residentKey: 'discouraged',
          requireResidentKey: false,
          userVerification: 'required'
        },
        timeout: 60000,
        attestation: 'none'
      }
    })
  } catch (error) {
    if (!isBiometricCancel(error?.name)) console.warn('Web biometric setup failed:', error)
    throw new Error(webBiometricEnrollError(error?.name))
  }
  if (!credential || !credential.rawId) {
    throw new Error('No biometric credential was created.')
  }
  return toBase64Url(new Uint8Array(credential.rawId))
}

// Resolves to { ok: true } or { ok: false, reason, message }. Cancellations are
// reported as reason 'cancelled' so the lock screen can keep auto-prompts quiet
// while still explaining a manual cancellation.
async function runVerifyBiometric({ credentialId = '' } = {}) {
  if (isNative()) {
    try {
      const { BiometricAuth, AndroidBiometryStrength } = await nativeBiometric()
      await BiometricAuth.authenticate({
        reason: 'Unlock Dawn Planner',
        cancelTitle: 'Use PIN',
        androidTitle: 'Unlock Dawn Planner',
        androidSubtitle: 'Confirm your fingerprint or face',
        allowDeviceCredential: false,
        androidConfirmationRequired: false,
        androidBiometryStrength: AndroidBiometryStrength?.weak ?? 0
      })
      return { ok: true }
    } catch (error) {
      const code = error?.code || error?.name
      const mapped = nativeBiometricVerifyError(code)
      if (mapped.reason !== 'cancelled') console.warn('Native biometric unlock failed:', error)
      return { ok: false, ...mapped }
    }
  }
  if (!credentialId) {
    return {
      ok: false,
      reason: 'unavailable',
      message: 'Biometric unlock needs to be set up again in Settings. Use your PIN.'
    }
  }
  if (!webAvailable()) {
    return { ok: false, reason: 'unavailable', message: 'Biometric unlock is not supported here. Use your PIN.' }
  }
  try {
    const id = fromBase64Url(credentialId)
    if (!id.length) throw new Error('Invalid credential id')
    const assertion = await navigator.credentials.get({
      publicKey: {
        challenge: randomBytes(32),
        allowCredentials: [{ type: 'public-key', id, transports: ['internal'] }],
        userVerification: 'required',
        timeout: 60000
      }
    })
    if (!assertion) {
      return { ok: false, reason: 'failed', message: 'Biometric unlock did not work. Try again or use your PIN.' }
    }
    return { ok: true }
  } catch (error) {
    if (error?.message === 'Invalid credential id') {
      return {
        ok: false,
        reason: 'unavailable',
        message: 'Biometric unlock needs to be set up again in Settings. Use your PIN.'
      }
    }
    const mapped = webBiometricVerifyError(error?.name)
    if (mapped.reason !== 'cancelled') console.warn('Web biometric unlock failed:', error)
    return { ok: false, ...mapped }
  }
}

// Only one system prompt can be owned by the app at a time. Deduplicating here
// (rather than only inside AppLock) prevents a remounted lock screen from
// launching a second Face ID / biometric prompt while the first is still open.
let pendingVerify = null
let pendingEnroll = null

export function enrollBiometric() {
  if (!pendingEnroll) {
    pendingEnroll = runEnrollBiometric().finally(() => {
      pendingEnroll = null
    })
  }
  return pendingEnroll
}

export function verifyBiometric(options = {}) {
  if (!pendingVerify) {
    pendingVerify = runVerifyBiometric(options).finally(() => {
      pendingVerify = null
    })
  }
  return pendingVerify
}
