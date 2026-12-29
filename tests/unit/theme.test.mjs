import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DARK_MANIFEST_FILE,
  LIGHT_MANIFEST_FILE,
  THEME_COLORS,
  THEME_MODES,
  normalizeThemeMode,
  resolveTheme,
  themeColor,
  themedManifestHref
} from '../../src/utils/theme.js'

test('normalizeThemeMode keeps known modes and falls back to system', () => {
  assert.deepEqual(THEME_MODES, ['system', 'light', 'dark'])
  for (const mode of THEME_MODES) {
    assert.equal(normalizeThemeMode(mode), mode)
  }
  assert.equal(normalizeThemeMode('melatonin'), 'system')
  assert.equal(normalizeThemeMode(''), 'system')
  assert.equal(normalizeThemeMode(null), 'system')
  assert.equal(normalizeThemeMode(true), 'system')
})

test('resolveTheme follows the explicit mode and system preference', () => {
  assert.equal(resolveTheme('light', true), 'light')
  assert.equal(resolveTheme('dark', false), 'dark')
  assert.equal(resolveTheme('system', true), 'dark')
  assert.equal(resolveTheme('system', false), 'light')
  assert.equal(resolveTheme('unknown', true), 'dark')
})

test('themeColor matches the root canvas colors', () => {
  assert.equal(THEME_COLORS.light, '#FFF8EF')
  assert.equal(THEME_COLORS.dark, '#2A2830')
  assert.equal(themeColor('light'), '#FFF8EF')
  assert.equal(themeColor('dark'), '#2A2830')
  assert.equal(themeColor('anything'), '#FFF8EF')
})

test('themedManifestHref swaps only the manifest filename', () => {
  assert.equal(LIGHT_MANIFEST_FILE, 'site.webmanifest')
  assert.equal(DARK_MANIFEST_FILE, 'site-dark.webmanifest')
  assert.equal(themedManifestHref('assets/site.webmanifest', 'dark'), 'assets/site-dark.webmanifest')
  assert.equal(themedManifestHref('assets/site-dark.webmanifest', 'light'), 'assets/site.webmanifest')
  assert.equal(themedManifestHref('/Dawn-Planner-App/assets/site.webmanifest', 'dark'), '/Dawn-Planner-App/assets/site-dark.webmanifest')
  assert.equal(themedManifestHref('/Dawn-Planner-App/assets/site-dark.webmanifest?v=2', 'light'), '/Dawn-Planner-App/assets/site.webmanifest?v=2')
  assert.equal(themedManifestHref('assets/site.webmanifest', 'light'), 'assets/site.webmanifest')
  assert.equal(themedManifestHref('', 'dark'), 'assets/site-dark.webmanifest')
  assert.equal(themedManifestHref(null, 'light'), 'assets/site.webmanifest')
})
