import test from 'node:test'
import assert from 'node:assert/strict'

import { THEME_FILE_MAX_BYTES, buildThemeFile, parseThemeFile } from '../../src/common/ui/theme-file.mjs'
import { applyThemeOverridesToPalette, normalizeThemeOverrides } from '../../src/common/ui/theme-overrides.mjs'
import { normalizeAppearanceSettings } from '../../src/common/ui/appearance-settings.mjs'
import { resolveThemePalette } from '../../src/common/ui/theme-color-contract.mjs'
import { resolveAppThemePalette } from '../../src/common/ui/theme-resolver.mjs'

test('overrides keep only known keys and valid colors, per mode and tone', () => {
  assert.deepEqual(normalizeThemeOverrides({
    dark: { ash: { surface: '#ABCDEF', bogus: '#ffffff', accent: 'red' }, 'Not a tone': { surface: '#111111' } },
    light: { paper: { textPrimary: '#000' } },
  }), { dark: { ash: { surface: '#abcdef' } }, light: {} })
  assert.deepEqual(normalizeThemeOverrides(null), { dark: {}, light: {} })
})

test('overrides win over tone and accent and keep channels in sync', () => {
  const palette = resolveAppThemePalette({
    appearance: 'dark',
    backgroundTone: { tone: 'ash' },
    appearanceSettings: { accent: 'teal', overrides: { dark: { ash: { surface: '#102030', accent: '#336699' } } } },
  })
  assert.equal(palette.colors.surface, '#102030')
  assert.equal(palette.channels.surface, '16 32 48')
  assert.equal(palette.colors.accent, '#336699')
  // An empty set leaves the palette untouched.
  const base = resolveThemePalette('light')
  assert.equal(applyThemeOverridesToPalette(base, {}, 'light'), base)
})

test('custom colors apply only to the tone they were made on', () => {
  const resolve = (appearance, backgroundTone, overrides) => resolveAppThemePalette({
    appearance, backgroundTone, appearanceSettings: { overrides },
  }).colors
  const dark = { dark: { smoke: { surface: '#102030' } } }
  assert.equal(resolve('dark', { tone: 'smoke' }, dark).surface, '#102030')
  assert.deepEqual(resolve('dark', { tone: 'ash' }, dark), resolve('dark', { tone: 'ash' }, {}))
  // A dark set never reaches the light theme.
  assert.deepEqual(resolve('light', { lightTone: 'paper' }, dark), resolve('light', { lightTone: 'paper' }, {}))
  const light = { light: { paper: { surface: '#f0e8e0' } } }
  assert.equal(resolve('light', { lightTone: 'paper' }, light).surface, '#f0e8e0')
  assert.deepEqual(resolve('light', { lightTone: 'mist' }, light), resolve('light', { lightTone: 'mist' }, {}))
})

test('a mode-only patch keeps custom colors; an overrides patch replaces them whole', () => {
  const current = normalizeAppearanceSettings({ overrides: { dark: { smoke: { surface: '#111111', accent: '#222222' } } } })
  assert.equal(normalizeAppearanceSettings({ mode: 'light' }, current).overrides.dark.smoke.surface, '#111111')
  assert.deepEqual(
    normalizeAppearanceSettings({ overrides: { dark: { smoke: { accent: '#333333' } } } }, current).overrides,
    { dark: { smoke: { accent: '#333333' } }, light: {} },
  )
})

test('theme files round-trip the look but never the light/dark mode', () => {
  const file = buildThemeFile({
    appearance: { mode: 'light', accent: 'iris', contrast: 'high', syntax: 'one', overrides: { light: { mist: { surface: '#fafafa' } } } },
    backgroundTone: { tone: 'slate', lightTone: 'mist' },
    name: 'Studio',
  })
  assert.equal(file.format, 'addom-theme')
  assert.equal('mode' in file.theme, false)
  const parsed = parseThemeFile(JSON.stringify(file))
  assert.equal(parsed.ok, true)
  assert.equal(parsed.name, 'Studio')
  assert.equal(parsed.appearance.mode, undefined)
  assert.equal(parsed.appearance.accent, 'iris')
  assert.equal(parsed.appearance.syntax, 'one')
  assert.deepEqual(parsed.appearance.overrides, { dark: {}, light: { mist: { surface: '#fafafa' } } })
  assert.deepEqual(parsed.backgroundTone, { tone: 'slate', lightTone: 'mist' })
})

test('theme files are validated before anything is applied', () => {
  assert.deepEqual(parseThemeFile('not json'), { ok: false, error: 'invalid_json' })
  assert.deepEqual(parseThemeFile('{"format":"other"}'), { ok: false, error: 'not_a_theme' })
  assert.deepEqual(parseThemeFile('{"format":"addom-theme","version":9,"theme":{}}'), { ok: false, error: 'unsupported_version' })
  assert.deepEqual(parseThemeFile('x'.repeat(THEME_FILE_MAX_BYTES + 1)), { ok: false, error: 'too_large' })
  // A mode smuggled into the theme is ignored; unknown values fall back safely.
  const parsed = parseThemeFile(JSON.stringify({ format: 'addom-theme', version: 2, theme: { mode: 'light', accent: 'neon', __proto__: { x: 1 } } }))
  assert.equal(parsed.ok, true)
  assert.equal(parsed.appearance.mode, undefined)
  assert.equal(parsed.appearance.accent, 'clay')
})

test('a minimal theme file resets every omitted theme field to its default', () => {
  const parsed = parseThemeFile(JSON.stringify({ format: 'addom-theme', version: 2, theme: { accent: 'teal' } }))
  assert.equal(parsed.ok, true)
  assert.deepEqual(parsed.appearance, {
    accent: 'teal',
    accentHue: 220,
    contrast: 'standard',
    syntax: 'matched',
    overrides: { dark: {}, light: {} },
  })
  assert.deepEqual(parsed.backgroundTone, { tone: 'slate', lightTone: 'paper' })
  // Applied over a customized user, the old look does not survive the import.
  const current = normalizeAppearanceSettings({
    mode: 'light',
    contrast: 'high',
    syntax: 'one',
    overrides: { dark: { smoke: { surface: '#111111' } }, light: { paper: { accent: '#222222' } } },
    schedule: { lightAt: '06:00', darkAt: '21:00' },
  })
  const next = normalizeAppearanceSettings(parsed.appearance, current)
  assert.equal(next.mode, 'light')
  assert.deepEqual(next.schedule, { lightAt: '06:00', darkAt: '21:00' })
  assert.equal(next.contrast, 'standard')
  assert.equal(next.syntax, 'matched')
  assert.deepEqual(next.overrides, { dark: {}, light: {} })
})

test('a theme whose custom colors leave text unreadable is refused', () => {
  const unreadable = buildThemeFile({ appearance: { overrides: { light: { paper: { textPrimary: '#f4f4f4' } } } } })
  assert.deepEqual(parseThemeFile(JSON.stringify(unreadable)), { ok: false, error: 'unreadable' })
  // Every tone that carries custom colors is checked, not only the selected one.
  const otherTone = buildThemeFile({
    appearance: { overrides: { light: { mist: { textPrimary: '#f4f4f4' } } } },
    backgroundTone: { lightTone: 'paper' },
  })
  assert.deepEqual(parseThemeFile(JSON.stringify(otherTone)), { ok: false, error: 'unreadable' })
  const readable = buildThemeFile({ appearance: { overrides: { dark: { smoke: { surface: '#808080', surfacePanel: '#3a2a4a' } } } } })
  assert.equal(parseThemeFile(JSON.stringify(readable)).ok, true)
  // Custom colors for a tone ADDOM does not have are dropped on import.
  const unknown = buildThemeFile({ appearance: { overrides: { dark: { dusk: { surface: '#171615' } } } } })
  assert.deepEqual(parseThemeFile(JSON.stringify(unknown)).appearance.overrides, { dark: {}, light: {} })
})
