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

export function webBiometricLabel(userAgent = '') {
  if (/iPhone|iPad|iPod/i.test(String(userAgent))) return 'Face ID / Touch ID'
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
