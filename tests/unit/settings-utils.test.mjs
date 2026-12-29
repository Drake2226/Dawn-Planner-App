import test from 'node:test'
import assert from 'node:assert/strict'
import { TEXT_SIZE_OPTIONS, TEXT_SIZE_VALUES, normalizeTextSize } from '../../src/utils/constants.js'
import {
  biometricLabel,
  isBiometricCancel,
  nativeBiometricKind,
  normalizeBiometricKind,
  webBiometricLabel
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

test('isBiometricCancel classifies user cancellations', () => {
  for (const code of ['userCancel', 'appCancel', 'systemCancel', 'userFallback', 'NotAllowedError', 'AbortError']) {
    assert.equal(isBiometricCancel(code), true, code)
  }
  for (const code of ['authenticationFailed', 'biometryLockout', 'biometryNotAvailable', 'TypeError', '']) {
    assert.equal(isBiometricCancel(code), false, code)
  }
})
