import test from 'node:test'
import assert from 'node:assert/strict'

import {
  ACCENT_IDS,
  ACCENT_PRESET_HUES,
  applyAccentToPalette,
  normalizeAccentHue,
  resolveAccentKeyColors,
  resolveAccentSwatchColor,
  resolveAccentHue,
} from '../../src/common/ui/accent-settings.mjs'
import {
  normalizeAppearanceSettings,
  sanitizeAppearancePatch,
} from '../../src/common/ui/appearance-settings.mjs'
import {
  BACKGROUND_TONE_IDS,
  LIGHT_BACKGROUND_TONE_IDS,
} from '../../src/common/ui/background-tone-settings.mjs'
import { contrastRatio } from '../../src/common/ui/color-math.mjs'
import { buildThemeCssVariables, resolveThemePalette } from '../../src/common/ui/theme-color-contract.mjs'
import { resolveAppThemePalette } from '../../src/common/ui/theme-resolver.mjs'
import { applyNativeAppearanceSettings, getNativeThemePalette } from '../../src/main/native-appearance.mjs'

const MODES = [
  ['dark', BACKGROUND_TONE_IDS, 'tone'],
  ['light', LIGHT_BACKGROUND_TONE_IDS, 'lightTone'],
]

test('neutral accent keeps the canonical palette', () => {
  const dark = resolveThemePalette('dark')
  assert.equal(applyAccentToPalette(dark, { accent: 'neutral' }), dark)
  assert.equal(resolveAccentHue({ accent: 'neutral' }), null)
  assert.equal(resolveAccentHue({ accent: 'teal' }), ACCENT_PRESET_HUES.teal)
  assert.equal(resolveAccentHue({ accent: 'custom', accentHue: 400 }), 40)
  assert.equal(normalizeAccentHue(-30), 330)
  assert.equal(normalizeAccentHue('nope'), 220)
})

test('every accent, including any custom hue, stays legible on every tone', () => {
  const accents = [
    ...ACCENT_IDS.filter((id) => id !== 'custom').map((accent) => ({ accent })),
    ...Array.from({ length: 24 }, (_, index) => ({ accent: 'custom', accentHue: index * 15 })),
  ]
  for (const [appearance, toneIds, toneKey] of MODES) {
    for (const toneId of toneIds) {
      for (const accent of accents) {
        const { colors } = resolveAppThemePalette({ appearance, backgroundTone: { [toneKey]: toneId }, appearanceSettings: accent })
        const label = `${appearance}/${toneId}/${accent.accent}${accent.accentHue ?? ''}`
        // Primary buttons render text-surface on bg-accent.
        assert.ok(contrastRatio(colors.surface, colors.accent) >= 4.5, `${label}: surface on accent`)
        // Accent text and icons sit on surfaces and panels.
        assert.ok(contrastRatio(colors.accent, colors.surface) >= 4.5, `${label}: accent on surface`)
        assert.ok(contrastRatio(colors.accent, colors.surfacePanel) >= 4.2, `${label}: accent on panel`)
      }
    }
  }
})

test('accent recolors the accent trio and its channel variables only', () => {
  const palette = resolveAppThemePalette({ appearance: 'dark', appearanceSettings: { accent: 'iris' } })
  const base = resolveAppThemePalette({ appearance: 'dark' })
  assert.notEqual(palette.colors.accent, base.colors.accent)
  assert.equal(palette.colors.surface, base.colors.surface)
  assert.equal(palette.colors.success, base.colors.success)
  const cssVars = buildThemeCssVariables('dark', palette)
  assert.equal(cssVars['--color-accent'], palette.colors.accent)
  assert.equal(cssVars['--theme-accent-rgb'], palette.channels.accent)
})

test('appearance patches keep only the fields they carry', () => {
  assert.deepEqual(sanitizeAppearancePatch({ mode: 'light' }), { mode: 'light' })
  assert.deepEqual(sanitizeAppearancePatch({ accent: 'teal' }), { accent: 'teal' })
  assert.deepEqual(sanitizeAppearancePatch({ accentHue: 361 }), { accentHue: 1 })
  // Changing the mode keeps the saved accent.
  const current = { mode: 'dark', accent: 'amber', accentHue: 220 }
  assert.equal(normalizeAppearanceSettings({ mode: 'light' }, current).accent, 'amber')
})

test('native windows resolve the accent with the tone', () => {
  const nativeThemeApi = { themeSource: 'dark', shouldUseDarkColors: true }
  applyNativeAppearanceSettings({ mode: 'dark', accent: 'clay' }, { nativeThemeApi, windows: [] })
  assert.equal(
    getNativeThemePalette().colors.accent,
    resolveAppThemePalette({ appearance: 'dark', appearanceSettings: { accent: 'clay' } }).colors.accent,
  )
  applyNativeAppearanceSettings({ mode: 'dark' }, { nativeThemeApi, windows: [], backgroundTone: { tone: 'graphite', lightTone: 'paper' } })
})

const EVERY_ACCENT = [{ accent: 'neutral' }, ...Object.keys(ACCENT_PRESET_HUES).map((accent) => ({ accent })),
  ...[0, 60, 120, 180, 240, 300].map((accentHue) => ({ accent: 'custom', accentHue }))]
const accentColors = (appearance, setting) => applyAccentToPalette(resolveThemePalette(appearance), setting).colors

test('the Send button follows the accent, with an icon that stands out in both modes', () => {
  for (const setting of EVERY_ACCENT) {
    const dark = resolveAccentKeyColors(accentColors('dark', setting), 'dark')
    for (const fill of [dark.accentKey, dark.accentKeyHover]) assert.ok(contrastRatio(dark.onAccent, fill) >= 7, JSON.stringify(setting))
    const light = resolveAccentKeyColors(accentColors('light', setting), 'light')
    for (const fill of [light.accentKey, light.accentKeyHover]) assert.ok(contrastRatio(light.onAccent, fill) >= 4.5, JSON.stringify(setting))
  }
  const key = (accent) => resolveAccentKeyColors(accentColors('dark', { accent }), 'dark').accentKey
  assert.notEqual(key('clay'), key('neutral'))
})

test('main buttons are the same grey for every accent', () => {
  for (const appearance of ['light', 'dark']) {
    const fills = EVERY_ACCENT.map((setting) => {
      const variables = buildThemeCssVariables(appearance, applyAccentToPalette(resolveThemePalette(appearance), setting))
      return ['--color-primary-fill', '--color-primary-fill-hover', '--color-on-primary'].map((name) => variables[name]).join()
    })
    assert.equal(new Set(fills).size, 1, appearance)
  }
})

test('picker swatches show one tone per accent in both modes', () => {
  for (const accent of Object.keys(ACCENT_PRESET_HUES)) {
    const swatch = (appearance) => resolveAccentSwatchColor(applyAccentToPalette(resolveThemePalette(appearance), { accent }).colors)
    assert.ok(contrastRatio(swatch('light'), swatch('dark')) < 1.02, accent)
  }
})
