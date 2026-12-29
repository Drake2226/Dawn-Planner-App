// Pure helpers for biometric unlock labels and error classification.
// Kept free of platform imports so they can be unit tested in Node.

const NATIVE_KINDS = {
  1: 'touchId',
  2: 'faceId',
  3: 'fingerprint',
  4: 'face',
  5: 'iris'
}

export function normalizeBiometricKind(value) {
  return ['faceId', 'touchId', 'fingerprint', 'face', 'iris', 'biometric'].includes(value)
    ? value
    : 'biometric'
}

export function nativeBiometricKind(biometryType, biometryTypes = []) {
  const list = Array.isArray(biometryTypes) && biometryTypes.length ? biometryTypes : [biometryType]
  const kinds = []
  for (const type of list) {
    const kind = NATIVE_KINDS[Number(type)]
    if (kind && !kinds.includes(kind)) kinds.push(kind)
  }
  if (kinds.length === 1) return kinds[0]
  return 'biometric'
}

export function biometricLabel(kind, platform = '') {
  switch (normalizeBiometricKind(kind)) {
    case 'faceId':
      return 'Face ID'
    case 'touchId':
      return 'Touch ID'
    case 'fingerprint':
      return 'Fingerprint'
    case 'face':
      return 'Face unlock'
    case 'iris':
      return 'Iris unlock'
    default:
      return platform === 'ios' ? 'Face ID' : 'Biometrics'
  }
}

export function isAppleTouchDevice(userAgent = '') {
  return /iPhone|iPad|iPod/i.test(String(userAgent))
}

export function webBiometricLabel(userAgent = '') {
  if (isAppleTouchDevice(userAgent)) return 'Face ID / Touch ID'
  return 'Biometrics'
}

export function isBiometricCancel(code) {
  return [
    'userCancel',
    'appCancel',
    'systemCancel',
    'userFallback',
    'NotAllowedError',
    'AbortError'
  ].includes(code)
}

const NATIVE_UNAVAILABLE = [
  'biometryNotEnrolled',
  'biometryNotAvailable',
  'noDeviceCredential',
  'passcodeNotSet'
]

export function isMissingFaceIdUsage(reason) {
  return /NSFaceIDUsageDescription/i.test(String(reason || ''))
}

// Explains why native biometrics cannot be used right now, using the code and
// reason returned by checkBiometry() or thrown by the plugin.
export function nativeBiometricUnavailableError(code, { platform = '', label = 'Biometrics', reason = '' } = {}) {
  const value = String(code || '')
  const name = label || 'Biometrics'
  if (isMissingFaceIdUsage(reason)) {
    return {
      reason: 'missingUsageDescription',
      message: 'This iOS build is missing the Face ID usage description. Add NSFaceIDUsageDescription to Info.plist and rebuild the app.'
    }
  }
  if (value === 'biometryNotEnrolled') {
    return {
      reason: 'notEnrolled',
      message: platform === 'ios'
        ? `${name} is not set up on this device. Turn it on in Settings → Face ID & Passcode.`
        : 'No fingerprint or face is set up on this device. Add one in device settings.'
    }
  }
  if (value === 'passcodeNotSet' || value === 'noDeviceCredential') {
    return {
      reason: 'noPasscode',
      message: platform === 'ios'
        ? 'No device passcode is set. Set one in Settings → Face ID & Passcode.'
        : 'No device screen lock is set. Set a PIN, pattern or password first.'
    }
  }
  if (value === 'biometryLockout') {
    return {
      reason: 'lockedOut',
      message: `${name} is temporarily locked. Unlock your device with its passcode, then try again.`
    }
  }
  if (value === 'biometryNotAvailable') {
    return {
      reason: 'notAvailable',
      message: `${name} is not available on this device.`
    }
  }
  return {
    reason: 'unavailable',
    message: 'Biometric unlock is not available on this device.'
  }
}

export function nativeBiometricEnrollError(code) {
  const value = String(code || '')
  if (isBiometricCancel(value)) return 'Biometric setup was cancelled.'
  if (value === 'biometryLockout') {
    return 'Biometrics are temporarily locked. Unlock your device, then try again.'
  }
  if (NATIVE_UNAVAILABLE.includes(value)) {
    return 'Set up a screen lock and biometrics on this device first, then try again.'
  }
  if (value === 'authenticationFailed') {
    return 'Biometric check did not recognize you. Try again.'
  }
  return 'Could not verify your biometrics on this device.'
}

export function nativeBiometricVerifyError(code) {
  const value = String(code || '')
  if (isBiometricCancel(value)) {
    return { reason: 'cancelled', message: 'Biometric unlock was cancelled. Use your PIN or try again.' }
  }
  if (value === 'biometryLockout') {
    return { reason: 'failed', message: 'Biometrics are locked. Use your PIN for now.' }
  }
  if (NATIVE_UNAVAILABLE.includes(value)) {
    return { reason: 'unavailable', message: 'Biometrics are not available right now. Use your PIN.' }
  }
  if (value === 'authenticationFailed') {
    return { reason: 'failed', message: 'Biometric check did not recognize you. Try again or use your PIN.' }
  }
  return { reason: 'failed', message: 'Biometric unlock did not work. Use your PIN.' }
}

export function webBiometricEnrollError(name) {
  switch (String(name || '')) {
    case 'AbortError':
    case 'NotAllowedError':
      return 'Biometric setup was cancelled or unavailable. Make sure a screen lock is set up, then try again.'
    case 'InvalidStateError':
      return 'A biometric credential for Dawn Planner already exists on this device. Turn the setting off and on again, then retry.'
    case 'NotSupportedError':
      return 'This device or browser does not support biometric unlock. Your PIN still works.'
    case 'SecurityError':
      return "Biometric unlock requires the app's secure HTTPS address. Open Dawn Planner from its usual link and try again."
    case 'ConstraintError':
      return 'No screen lock or biometrics are set up on this device yet. Add one in phone settings and try again.'
    default:
      return 'Could not set up biometric unlock. Make sure a screen lock is set up on this device, then try again.'
  }
}

export function webBiometricVerifyError(name) {
  const value = String(name || '')
  if (isBiometricCancel(value)) {
    return {
      reason: 'cancelled',
      message: 'Biometric check was cancelled or timed out. Try again or use your PIN.'
    }
  }
  switch (value) {
    case 'InvalidStateError':
      return {
        reason: 'unavailable',
        message: 'Biometric unlock needs to be set up again in Settings. Use your PIN.'
      }
    case 'NotSupportedError':
      return {
        reason: 'unavailable',
        message: 'This device cannot use biometric unlock right now. Use your PIN.'
      }
    case 'SecurityError':
      return {
        reason: 'unavailable',
        message: "Biometric unlock needs the app's secure HTTPS address. Use your PIN."
      }
    default:
      return {
        reason: 'failed',
        message: 'Biometric unlock did not work. Try again or use your PIN.'
      }
  }
}
