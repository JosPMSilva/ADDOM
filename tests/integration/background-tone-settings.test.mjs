import test from 'node:test'
import assert from 'node:assert/strict'

import {
  BACKGROUND_TONE_IDS,
  BACKGROUND_TONE_GRAPHITE,
  BACKGROUND_TONE_SLATE,
  DEFAULT_BACKGROUND_TONE_SETTINGS,
  buildBackgroundToneCssVars,
  listBackgroundTonePresets,
  normalizeBackgroundToneSettings,
  resolveBackgroundTonePreset,
} from '../../src/common/ui/background-tone-settings.mjs'
import { contrastRatio, relativeLuminance } from '../../src/common/ui/color-math.mjs'
import { resolveAppThemePalette } from '../../src/common/ui/theme-resolver.mjs'

test('normalizeBackgroundToneSettings defaults to slate and rejects unknown tones', () => {
  assert.deepEqual(
    normalizeBackgroundToneSettings(null),
    DEFAULT_BACKGROUND_TONE_SETTINGS,
  )
  assert.deepEqual(
    normalizeBackgroundToneSettings({ tone: 'neon' }),
    { tone: BACKGROUND_TONE_SLATE, lightTone: 'paper' },
  )
  // Dark ids are not valid light tones and vice versa.
  assert.deepEqual(
    normalizeBackgroundToneSettings({ tone: 'linen', lightTone: 'ash' }),
    { tone: BACKGROUND_TONE_SLATE, lightTone: 'paper' },
  )
})

test('the default Slate and Clay palette matches the workspace brand and preserves Smoke with Neutral', () => {
  const { colors, channels } = resolveAppThemePalette()
  assert.equal(colors.surface, '#17191b')
  assert.equal(colors.surfaceRaised, '#1e2023')
  assert.equal(colors.surfacePanelAlt, '#242629')
  assert.equal(colors.surfacePanel, '#2a2c2f')
  assert.equal(colors.surfaceBorder, '#484b4f')
  assert.equal(colors.surfaceSidebar, colors.surfaceRaised)
  assert.equal(colors.surfaceHeader, colors.surfaceRaised)
  assert.equal(colors.surfaceTopBar, colors.surfacePanel)
  assert.equal(colors.textPrimary, '#f3f1e9')
  assert.equal(colors.textSecondary, '#bdbebe')
  assert.equal(colors.accent, '#f0b2a1')
  assert.equal(channels.accent, '240 178 161')

  const smoke = resolveAppThemePalette({ backgroundTone: { tone: 'smoke' }, appearanceSettings: { accent: 'neutral' } })
  assert.equal(smoke.colors.surface, '#171615')
  assert.equal(smoke.colors.accent, '#bcb6af')
})

test('listBackgroundTonePresets runs the dark tones from darkest to lightest', () => {
  const presets = listBackgroundTonePresets()
  assert.deepEqual(presets.map((preset) => preset.id), [...BACKGROUND_TONE_IDS])
  assert.equal(BACKGROUND_TONE_IDS[2], BACKGROUND_TONE_GRAPHITE)
  assert.equal(presets[2].tokens.surface, '#121212')
  for (let index = 1; index < presets.length; index += 1) {
    assert.ok(
      relativeLuminance(presets[index].tokens.surface) > relativeLuminance(presets[index - 1].tokens.surface),
      `${presets[index].id} is lighter than ${presets[index - 1].id}`,
    )
  }
})

test('buildBackgroundToneCssVars shifts the shared surface stack for each tone', () => {
  const graphite = buildBackgroundToneCssVars({ tone: 'graphite' })
  const ash = buildBackgroundToneCssVars({ tone: 'ash' })
  const obsidian = buildBackgroundToneCssVars({ tone: 'obsidian' })

  assert.equal(graphite['--color-surface'], '#121212')
  assert.equal(graphite['--color-surface-panel'], '#232323')
  assert.equal(ash['--color-surface'], '#22211e')
  assert.equal(obsidian['--color-surface'], '#050505')
  assert.equal(ash['--color-chat-surface'], resolveBackgroundTonePreset({ tone: 'ash' }).tokens.panelAlt)
  assert.match(ash['--color-surface-panel-muted'], /^rgb\(/)
})

test('every tone keeps readable text on its surfaces and regions', () => {
  const light = listBackgroundTonePresets('light')
  for (let index = 1; index < light.length; index += 1) {
    assert.ok(relativeLuminance(light[index].swatch) < relativeLuminance(light[index - 1].swatch), `${light[index].id} is dimmer than ${light[index - 1].id}`)
  }
  assert.deepEqual(normalizeBackgroundToneSettings({ tone: 'smoke', lightTone: 'pebble' }), { tone: 'smoke', lightTone: 'pebble' })
  for (const appearance of ['dark', 'light']) {
    for (const preset of listBackgroundTonePresets(appearance)) {
      const key = appearance === 'light' ? 'lightTone' : 'tone'
      const { colors } = resolveAppThemePalette({ appearance, backgroundTone: { [key]: preset.id } })
      for (const text of ['textPrimary', 'textSecondary', 'textMuted', 'textSubtle']) {
        // A tone without region colors paints its regions with the background.
        for (const surface of ['surface', 'surfaceRaised', 'surfacePanel', 'surfaceTopBar', 'surfaceHeader', 'surfaceSidebar']) {
          assert.ok(contrastRatio(colors[text], colors[surface] ?? colors.surface) >= 4.5, `${appearance}/${preset.id}: ${text} on ${surface}`)
        }
      }
    }
  }
})

test('accent and status colors are readable on every tone', () => {
  for (const appearance of ['dark', 'light']) {
    for (const preset of listBackgroundTonePresets(appearance)) {
      const key = appearance === 'light' ? 'lightTone' : 'tone'
      const { colors } = resolveAppThemePalette({ appearance, backgroundTone: { [key]: preset.id } })
      for (const role of ['accent', 'accentStrong', 'success', 'successSoft', 'warning', 'warningSoft', 'danger', 'dangerSoft', 'dangerSofter']) {
        for (const surface of ['surface', 'surfaceRaised', 'surfacePanel']) {
          assert.ok(contrastRatio(colors[role], colors[surface]) >= 4.5, `${appearance}/${preset.id}: ${role} on ${surface}`)
        }
      }
    }
  }
})

test('selected rows stand out on every tone, further than a hover', async () => {
  const { resolveSelectedSurface } = await import('../../src/common/ui/theme-color-contract.mjs')
  const { hexToOklch } = await import('../../src/common/ui/color-math.mjs')
  const gap = (a, b) => Math.abs(hexToOklch(a).l - hexToOklch(b).l)
  for (const appearance of ['dark', 'light']) {
    for (const preset of listBackgroundTonePresets(appearance)) {
      const key = appearance === 'light' ? 'lightTone' : 'tone'
      const { colors } = resolveAppThemePalette({ appearance, backgroundTone: { [key]: preset.id } })
      const selected = resolveSelectedSurface(colors, appearance)
      const label = `${appearance}/${preset.id}`
      // On the page, the project list, the headers and inside a menu (which paints the panel).
      for (const background of ['surface', 'surfaceSidebar', 'surfaceHeader', 'surfacePanel']) {
        assert.ok(gap(selected, colors[background] ?? colors.surface) >= 0.04, `${label}: selected on ${background}`)
      }
      // A hover (the panel) never reads stronger than the selection.
      const list = colors.surfaceSidebar ?? colors.surface
      assert.ok(gap(selected, list) > gap(colors.surfacePanel, list), `${label}: selected beats hover`)
    }
  }
})
