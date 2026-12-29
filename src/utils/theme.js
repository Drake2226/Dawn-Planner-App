// Shared theme helpers used by the pre-paint script, the settings store and
// the manifests. Kept free of DOM imports so they can be unit tested in Node.

export const THEME_MODES = ['system', 'light', 'dark']

export const THEME_COLORS = {
  light: '#FFF8EF',
  dark: '#2A2830'
}

export const LIGHT_MANIFEST_FILE = 'site.webmanifest'
export const DARK_MANIFEST_FILE = 'site-dark.webmanifest'

export function normalizeThemeMode(value) {
  return value === 'light' || value === 'dark' ? value : 'system'
}

export function resolveTheme(mode, prefersDark = false) {
  if (mode === 'light') return 'light'
  if (mode === 'dark') return 'dark'
  return prefersDark ? 'dark' : 'light'
}

export function themeColor(resolved) {
  return resolved === 'dark' ? THEME_COLORS.dark : THEME_COLORS.light
}

// Keeps the directory/query of the current manifest link and only swaps the
// manifest filename, so it works at the site root and under a Pages subpath.
export function themedManifestHref(currentHref, resolved) {
  const target = resolved === 'dark' ? DARK_MANIFEST_FILE : LIGHT_MANIFEST_FILE
  const href = typeof currentHref === 'string' ? currentHref : ''
  if (/site(?:-dark)?\.webmanifest(?:\?.*)?$/.test(href)) {
    return href.replace(/site(?:-dark)?\.webmanifest/, target)
  }
  return `assets/${target}`
}
