import test from 'node:test'
import assert from 'node:assert/strict'

import { BACKGROUND_TONE_IDS, LIGHT_BACKGROUND_TONE_IDS } from '../../src/common/ui/background-tone-settings.mjs'
import { contrastRatio } from '../../src/common/ui/color-math.mjs'
import {
  CONTRAST_IDS,
  applyContrastToPalette,
  normalizeContrastLevel,
  weakestTextContrast,
} from '../../src/common/ui/contrast-settings.mjs'
import { normalizeAppearanceSettings, sanitizeAppearancePatch } from '../../src/common/ui/appearance-settings.mjs'
import { resolveThemePalette } from '../../src/common/ui/theme-color-contract.mjs'
import { resolveAppThemePalette } from '../../src/common/ui/theme-resolver.mjs'

const MODES = [
  ['dark', BACKGROUND_TONE_IDS, 'tone'],
  ['light', LIGHT_BACKGROUND_TONE_IDS, 'lightTone'],
]

function paletteFor(appearance, toneKey, toneId, contrast) {
  return resolveAppThemePalette({
    appearance,
    backgroundTone: { [toneKey]: toneId },
    appearanceSettings: { contrast },
  }).colors
}

test('standard contrast is the canonical palette and unknown levels fall back to it', () => {
  const dark = resolveThemePalette('dark')
  assert.equal(applyContrastToPalette(dark, 'standard'), dark)
  assert.equal(normalizeContrastLevel('extreme'), 'standard')
  assert.equal(normalizeAppearanceSettings(null).contrast, 'standard')
  assert.deepEqual(sanitizeAppearancePatch({ contrast: 'HIGH' }), { contrast: 'high' })
})

test('contrast levels keep the base surface and order panel separation', () => {
  for (const [appearance, toneIds, toneKey] of MODES) {
    for (const toneId of toneIds) {
      const soft = paletteFor(appearance, toneKey, toneId, 'soft')
      const standard = paletteFor(appearance, toneKey, toneId, 'standard')
      const high = paletteFor(appearance, toneKey, toneId, 'high')
      assert.equal(soft.surface, standard.surface)
      assert.equal(high.surface, standard.surface)
      const gap = (colors) => contrastRatio(colors.surfaceBorder, colors.surface)
      assert.ok(gap(soft) < gap(standard), `${appearance}/${toneId}: soft borders are quieter`)
      assert.ok(gap(high) > gap(standard), `${appearance}/${toneId}: high borders are stronger`)
    }
  }
})

test('soft never reduces text legibility and high meets WCAG AA for muted text', () => {
  for (const [appearance, toneIds, toneKey] of MODES) {
    for (const toneId of toneIds) {
      const standard = paletteFor(appearance, toneKey, toneId, 'standard')
      const soft = paletteFor(appearance, toneKey, toneId, 'soft')
      const high = paletteFor(appearance, toneKey, toneId, 'high')
      const label = `${appearance}/${toneId}`
      assert.ok(
        contrastRatio(soft.textMuted, soft.surfacePanel)
          >= Math.min(4.5, contrastRatio(standard.textMuted, standard.surfacePanel)) - 0.01,
        `${label}: soft muted on panel`,
      )
      for (const surface of ['surface', 'surfaceRaised', 'surfacePanel', 'surfacePanelStrong']) {
        for (const text of ['textSecondary', 'textMuted', 'textSubtle']) {
          assert.ok(contrastRatio(high[text], high[surface]) >= 4.5, `${label}: high ${text} on ${surface}`)
        }
      }
    }
  }
})

test('default text passes its own badge on every surface it sits on', () => {
  for (const [appearance, toneIds, toneKey] of MODES) {
    for (const toneId of toneIds) {
      for (const contrast of CONTRAST_IDS) {
        const colors = paletteFor(appearance, toneKey, toneId, contrast)
        for (const key of ['textPrimary', 'textSecondary', 'textMuted', 'textSubtle']) {
          assert.ok(weakestTextContrast(colors[key], colors) >= 4.5, `${appearance}/${toneId}/${contrast}: ${key}`)
        }
      }
    }
  }
})
