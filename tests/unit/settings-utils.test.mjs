import test from 'node:test'
import assert from 'node:assert/strict'
import { TEXT_SIZE_OPTIONS, TEXT_SIZE_VALUES, normalizeTextSize } from '../../src/utils/constants.js'
import {
  biometricLabel,
  isAppleTouchDevice,
  isBiometricCancel,
  nativeBiometricEnrollError,
  nativeBiometricKind,
  nativeBiometricUnavailableError,
  nativeBiometricVerifyError,
  normalizeBiometricKind,
  webBiometricEnrollError,
  webBiometricLabel,
  webBiometricVerifyError
} from '../../src/utils/biometric.js'

test('normalizeTextSize keeps known sizes and falls back to default', () => {
  assert.deepEqual(TEXT_SIZE_VALUES, ['small', 'default', 'large', 'xlarge'])
  assert.deepEqual(TEXT_SIZE_OPTIONS.map(option => option.value), TEXT_SIZE_VALUES)
  for (const size of TEXT_SIZE_VALUES) {
    assert.equal(normalizeTextSize(size), size)
  }
  assert.equal(normalizeTextSize('giant'), 'default')
  assert.equal(normalizeTextSize(''), 'default')
  assert.equal(normalizeTextSize(null), 'default')
  assert.equal(normalizeTextSize(20), 'default')
})

test('nativeBiometricKind maps plugin biometry types', () => {
  assert.equal(nativeBiometricKind(2), 'faceId')
  assert.equal(nativeBiometricKind(1), 'touchId')
  assert.equal(nativeBiometricKind(3), 'fingerprint')
  assert.equal(nativeBiometricKind(4), 'face')
  assert.equal(nativeBiometricKind(5), 'iris')
  assert.equal(nativeBiometricKind(3, [3, 4]), 'biometric')
  assert.equal(nativeBiometricKind(0, []), 'biometric')
  assert.equal(nativeBiometricKind(99), 'biometric')
})

test('biometricLabel uses platform-friendly names', () => {
  assert.equal(biometricLabel('faceId', 'ios'), 'Face ID')
  assert.equal(biometricLabel('touchId', 'ios'), 'Touch ID')
  assert.equal(biometricLabel('fingerprint', 'android'), 'Fingerprint')
  assert.equal(biometricLabel('face', 'android'), 'Face unlock')
  assert.equal(biometricLabel('iris', 'android'), 'Iris unlock')
  assert.equal(biometricLabel('biometric', 'android'), 'Biometrics')
  assert.equal(biometricLabel('biometric', 'ios'), 'Face ID')
  assert.equal(biometricLabel('unknown', 'web'), 'Biometrics')
  assert.equal(normalizeBiometricKind('faceId'), 'faceId')
  assert.equal(normalizeBiometricKind('nonsense'), 'biometric')
})

test('webBiometricLabel recognises iPhone and iPad', () => {
  assert.equal(webBiometricLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'), 'Face ID / Touch ID')
  assert.equal(webBiometricLabel('Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)'), 'Face ID / Touch ID')
  assert.equal(webBiometricLabel('Mozilla/5.0 (Linux; Android 15; Pixel 9)'), 'Biometrics')
  assert.equal(webBiometricLabel(''), 'Biometrics')
})

test('isAppleTouchDevice detects iPhone, iPad and iPod user agents', () => {
  assert.equal(isAppleTouchDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'), true)
  assert.equal(isAppleTouchDevice('Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)'), true)
  assert.equal(isAppleTouchDevice('Mozilla/5.0 (iPod touch; CPU iPhone OS 15_0 like Mac OS X)'), true)
  assert.equal(isAppleTouchDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'), false)
  assert.equal(isAppleTouchDevice('Mozilla/5.0 (Linux; Android 15; Pixel 9)'), false)
  assert.equal(isAppleTouchDevice(''), false)
})

test('isBiometricCancel classifies user cancellations', () => {
  for (const code of ['userCancel', 'appCancel', 'systemCancel', 'userFallback', 'NotAllowedError', 'AbortError']) {
    assert.equal(isBiometricCancel(code), true, code)
  }
  for (const code of ['authenticationFailed', 'biometryLockout', 'biometryNotAvailable', 'TypeError', '']) {
    assert.equal(isBiometricCancel(code), false, code)
  }
})

test('nativeBiometricVerifyError maps plugin error codes', () => {
  assert.deepEqual(nativeBiometricVerifyError('userCancel'), {
    reason: 'cancelled',
    message: 'Biometric unlock was cancelled. Use your PIN or try again.'
  })
  assert.deepEqual(nativeBiometricVerifyError('biometryLockout'), {
    reason: 'failed',
    message: 'Biometrics are locked. Use your PIN for now.'
  })
  for (const code of ['biometryNotEnrolled', 'biometryNotAvailable', 'noDeviceCredential', 'passcodeNotSet']) {
    assert.equal(nativeBiometricVerifyError(code).reason, 'unavailable', code)
  }
  assert.match(nativeBiometricVerifyError('authenticationFailed').message, /recognize/i)
  assert.equal(nativeBiometricVerifyError('somethingElse').reason, 'failed')
})

test('nativeBiometricEnrollError maps plugin error codes', () => {
  assert.match(nativeBiometricEnrollError('userCancel'), /cancelled/i)
  assert.match(nativeBiometricEnrollError('biometryLockout'), /locked/i)
  for (const code of ['biometryNotEnrolled', 'biometryNotAvailable', 'noDeviceCredential', 'passcodeNotSet']) {
    assert.match(nativeBiometricEnrollError(code), /screen lock/i, code)
  }
  assert.match(nativeBiometricEnrollError('authenticationFailed'), /recognize/i)
  assert.match(nativeBiometricEnrollError(''), /Could not verify/i)
})

test('nativeBiometricUnavailableError explains unavailable biometry', () => {
  const missing = nativeBiometricUnavailableError('biometryNotAvailable', {
    platform: 'ios',
    label: 'Face ID',
    reason: 'The device supports Face ID, but NSFaceIDUsageDescription is not in Info.plist.'
  })
  assert.equal(missing.reason, 'missingUsageDescription')
  assert.match(missing.message, /NSFaceIDUsageDescription/)
  assert.match(missing.message, /Info\.plist/)

  const notEnrolled = nativeBiometricUnavailableError('biometryNotEnrolled', { platform: 'ios', label: 'Face ID' })
  assert.equal(notEnrolled.reason, 'notEnrolled')
  assert.match(notEnrolled.message, /Face ID & Passcode/i)

  const noPasscode = nativeBiometricUnavailableError('passcodeNotSet', { platform: 'ios', label: 'Face ID' })
  assert.equal(noPasscode.reason, 'noPasscode')
  assert.match(noPasscode.message, /device passcode/i)
  assert.equal(nativeBiometricUnavailableError('noDeviceCredential').reason, 'noPasscode')

  const locked = nativeBiometricUnavailableError('biometryLockout', { label: 'Face ID' })
  assert.equal(locked.reason, 'lockedOut')
  assert.match(locked.message, /temporarily locked/i)

  const notAvailable = nativeBiometricUnavailableError('biometryNotAvailable', { platform: 'ios', label: 'Face ID' })
  assert.equal(notAvailable.reason, 'notAvailable')
  assert.match(notAvailable.message, /not available/i)

  assert.equal(nativeBiometricUnavailableError('').reason, 'unavailable')
})

test('webBiometricEnrollError gives actionable messages', () => {
  assert.match(webBiometricEnrollError('NotAllowedError'), /cancelled|unavailable/i)
  assert.match(webBiometricEnrollError('AbortError'), /cancelled|unavailable/i)
  assert.match(webBiometricEnrollError('InvalidStateError'), /already exists/i)
  assert.match(webBiometricEnrollError('NotSupportedError'), /not support/i)
  assert.match(webBiometricEnrollError('SecurityError'), /HTTPS/i)
  assert.match(webBiometricEnrollError('ConstraintError'), /screen lock/i)
  assert.match(webBiometricEnrollError('OtherError'), /Could not set up/i)
})

test('webBiometricVerifyError classifies cancellation and other failures', () => {
  for (const name of ['NotAllowedError', 'AbortError']) {
    const result = webBiometricVerifyError(name)
    assert.equal(result.reason, 'cancelled', name)
    assert.match(result.message, /cancelled|timed out/i)
    assert.match(result.message, /PIN/)
  }
  for (const name of ['InvalidStateError', 'NotSupportedError', 'SecurityError']) {
    const result = webBiometricVerifyError(name)
    assert.equal(result.reason, 'unavailable', name)
    assert.match(result.message, /PIN/)
  }
  assert.equal(webBiometricVerifyError('InvalidStateError').message, 'Biometric unlock needs to be set up again in Settings. Use your PIN.')
  assert.equal(webBiometricVerifyError('UnknownError').reason, 'failed')
  assert.match(webBiometricVerifyError('UnknownError').message, /did not work/i)
})
