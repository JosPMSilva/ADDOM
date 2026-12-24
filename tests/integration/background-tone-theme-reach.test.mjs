import test from 'node:test'
import assert from 'node:assert/strict'

import {
  BACKGROUND_TONE_PRESETS,
  LIGHT_BACKGROUND_TONE_IDS,
  LIGHT_BACKGROUND_TONE_PRESETS,
  listBackgroundTonePresets,
  sanitizeBackgroundTonePatch,
} from '../../src/common/ui/background-tone-settings.mjs'
import { contrastRatio, hexToOklch, oklchToHex } from '../../src/common/ui/color-math.mjs'
import { deriveSurfaceLadder } from '../../src/common/ui/surface-ladder.mjs'
import {
  LIGHT_THEME_COLORS,
  buildPaletteChannels,
  buildThemeCssVariables,
  resolveThemePalette,
} from '../../src/common/ui/theme-color-contract.mjs'
import { resolveAppThemePalette } from '../../src/common/ui/theme-resolver.mjs'
import {
  buildMonacoDiffThemeData,
  buildMonacoThemeData,
  buildTerminalTheme,
} from '../../src/renderer/theme/specialized-theme-adapters.mjs'
import {
  applyNativeAppearanceSettings,
  buildNativeAppearanceArguments,
  getNativeThemePalette,
} from '../../src/main/native-appearance.mjs'
import { buildStartupSplashHtml } from '../../src/main/startup-splash-html.mjs'

const nativeThemeApi = { themeSource: 'dark', shouldUseDarkColors: true }

function resetNativeAppearance() {
  applyNativeAppearanceSettings({ mode: 'dark' }, {
    nativeThemeApi,
    windows: [],
    backgroundTone: { tone: 'graphite', lightTone: 'paper' },
  })
}

test('OKLCH conversion round-trips palette colors exactly', () => {
  for (const hex of Object.values(LIGHT_THEME_COLORS)) {
    assert.equal(oklchToHex(hexToOklch(hex)), hex)
  }
})

test('RGB channels are derived from the authored hex colors', () => {
  const { colors, channels } = resolveThemePalette('light')
  assert.equal(channels.surface, '247 246 242')
  assert.equal(channels.accent, '95 89 79')
  assert.deepEqual(buildPaletteChannels(colors, { shadow: '1 2 3' }).shadow, '1 2 3')
})

test('surface ladder derivation returns the reference unchanged by default', () => {
  const ladder = deriveSurfaceLadder(LIGHT_THEME_COLORS)
  assert.equal(ladder.surface, LIGHT_THEME_COLORS.surface)
  assert.equal(ladder.borderHover, LIGHT_THEME_COLORS.borderHover)
  const darker = deriveSurfaceLadder(LIGHT_THEME_COLORS, { lightnessShift: -0.05 })
  assert.ok(hexToOklch(darker.surface).l < hexToOklch(LIGHT_THEME_COLORS.surface).l)
})

test('dark tones replace surface colors and their RGB channels together', () => {
  const { tokens, colors } = BACKGROUND_TONE_PRESETS.obsidian
  const palette = resolveAppThemePalette({
    appearance: 'dark',
    backgroundTone: { tone: 'obsidian' },
    appearanceSettings: { accent: 'neutral' },
  })
  assert.equal(palette.colors.surface, tokens.surface)
  assert.equal(palette.colors.surfaceRaised, tokens.raised)
  assert.equal(palette.colors.surfacePanelHover, tokens.infoBg)
  assert.equal(palette.channels.surface, '5 5 5')
  assert.equal(palette.channels.surfaceRaised, '9 9 9')
  // Each dark tone carries its own text and accent.
  assert.equal(palette.colors.accent, colors.accent)
  assert.equal(palette.colors.textPrimary, colors.textPrimary)

  const cssVars = buildThemeCssVariables('dark', palette)
  assert.equal(cssVars['--color-surface'], tokens.surface)
  assert.equal(cssVars['--color-terminal-background'], tokens.surface)
  assert.equal(cssVars['--theme-surface-rgb'], '5 5 5')
})

test('each mode uses its own tone and ignores the other one', () => {
  const settings = { tone: 'ash', lightTone: 'linen' }
  const light = resolveAppThemePalette({ appearance: 'light', backgroundTone: settings })
  const dark = resolveAppThemePalette({ appearance: 'dark', backgroundTone: settings })
  assert.equal(light.colors.surface, LIGHT_BACKGROUND_TONE_PRESETS.linen.ladder.surface)
  assert.equal(dark.colors.surface, BACKGROUND_TONE_PRESETS.ash.tokens.surface)
  assert.deepEqual(
    listBackgroundTonePresets('light').map((preset) => preset.id),
    [...LIGHT_BACKGROUND_TONE_IDS],
  )
})

test('every preset exposes a full surface ladder for picker previews', () => {
  for (const appearance of ['dark', 'light']) {
    for (const preset of listBackgroundTonePresets(appearance)) {
      for (const key of ['surface', 'surfacePanelAlt', 'surfacePanel', 'surfaceBorder']) {
        assert.match(preset.ladder[key], /^#[0-9a-f]{6}$/i, `${appearance}/${preset.id}.${key}`)
      }
      assert.equal(preset.swatch, preset.ladder.surface)
    }
  }
})

test('every generated light tone keeps text legible (WCAG AA)', () => {
  for (const id of LIGHT_BACKGROUND_TONE_IDS) {
    const { colors } = resolveAppThemePalette({ appearance: 'light', backgroundTone: { lightTone: id } })
    for (const text of [colors.textPrimary, colors.textSecondary, colors.textMuted]) {
      for (const surface of [colors.surface, colors.surfaceRaised]) {
        assert.ok(contrastRatio(text, surface) >= 4.5, `${id}: ${text} on ${surface}`)
      }
    }
    assert.ok(contrastRatio(colors.textPrimary, colors.surfacePanelStrong) >= 7, `${id}: primary on strong panel`)
  }
})

test('tone patches keep only the fields they carry', () => {
  assert.deepEqual(sanitizeBackgroundTonePatch({ lightTone: 'mist' }), { lightTone: 'mist' })
  assert.deepEqual(sanitizeBackgroundTonePatch({ tone: 'slate' }), { tone: 'slate' })
  assert.deepEqual(sanitizeBackgroundTonePatch({ tone: 'bogus' }), { tone: 'slate' })
})

test('terminal and Monaco themes follow the toned palette', () => {
  const { tokens } = BACKGROUND_TONE_PRESETS.ash
  const palette = resolveAppThemePalette({ appearance: 'dark', backgroundTone: { tone: 'ash' } })
  assert.equal(buildTerminalTheme('dark', palette).background, tokens.surface)
  assert.equal(buildTerminalTheme('dark', palette).black, tokens.surface)
  assert.equal(buildMonacoThemeData('dark', palette).colors['editor.background'], tokens.surface)
  assert.equal(buildMonacoDiffThemeData('dark', palette).colors['editorWidget.background'], tokens.panel)

  const stone = resolveAppThemePalette({ appearance: 'light', backgroundTone: { lightTone: 'stone' } })
  assert.equal(buildTerminalTheme('light', stone).background, LIGHT_BACKGROUND_TONE_PRESETS.stone.ladder.surface)
})

test('native windows and splash paint with the active tone', () => {
  const colors = []
  const windows = [{ isDestroyed: () => false, setBackgroundColor: (color) => colors.push(color) }]
  const slate = BACKGROUND_TONE_PRESETS.slate.tokens.surface
  const mist = LIGHT_BACKGROUND_TONE_PRESETS.mist.ladder.surface

  const toned = applyNativeAppearanceSettings({ mode: 'dark' }, {
    nativeThemeApi,
    windows,
    backgroundTone: { tone: 'slate', lightTone: 'mist' },
  })
  assert.equal(toned.backgroundColor, slate)

  // A later appearance-only update keeps the stored tones.
  applyNativeAppearanceSettings({ mode: 'dark' }, { nativeThemeApi, windows })
  assert.equal(getNativeThemePalette().colors.surface, slate)
  assert.match(
    buildStartupSplashHtml({ resolvedAppearance: 'dark', palette: getNativeThemePalette() }),
    new RegExp(`background: ${slate};`),
  )

  const light = applyNativeAppearanceSettings({ mode: 'light' }, { nativeThemeApi, windows })
  assert.equal(light.backgroundColor, mist)
  assert.deepEqual(colors, [slate, slate, mist])
  resetNativeAppearance()
})

test('preload launch arguments carry the resolved appearance and its tone', () => {
  applyNativeAppearanceSettings({ mode: 'dark' }, {
    nativeThemeApi,
    windows: [],
    backgroundTone: { tone: 'charcoal', lightTone: 'stone' },
  })
  assert.deepEqual(buildNativeAppearanceArguments(), [
    '--addom-initial-appearance=dark',
    '--addom-initial-background-tone=charcoal',
  ])
  applyNativeAppearanceSettings({ mode: 'light' }, { nativeThemeApi, windows: [] })
  assert.deepEqual(buildNativeAppearanceArguments(), [
    '--addom-initial-appearance=light',
    '--addom-initial-background-tone=stone',
  ])
  resetNativeAppearance()
})

test('status backgrounds keep their lightness step from the background on every tone', () => {
  const step = (colors, key) => hexToOklch(colors[key]).l - hexToOklch(colors.surface).l
  for (const [appearance, toneKey, ids] of [['dark', 'tone', Object.keys(BACKGROUND_TONE_PRESETS)], ['light', 'lightTone', LIGHT_BACKGROUND_TONE_IDS]]) {
    const base = resolveAppThemePalette({ appearance, backgroundTone: { [toneKey]: appearance === 'dark' ? 'graphite' : 'paper' } })
    for (const id of ids) {
      const toned = resolveAppThemePalette({ appearance, backgroundTone: { [toneKey]: id } })
      for (const key of ['successBackground', 'warningBackground', 'dangerBackground']) {
        // Within rounding to 8-bit hex, a diff line stays as visible as on the base tone.
        assert.ok(Math.abs(step(toned.colors, key) - step(base.colors, key)) < 0.01, `${appearance} ${id}: ${key}`)
        assert.ok(Math.abs(hexToOklch(toned.colors[key]).h - hexToOklch(base.colors[key]).h) < 5, `${id}: ${key} keeps its hue`)
      }
    }
  }
})
