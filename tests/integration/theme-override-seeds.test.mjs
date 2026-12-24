import test from 'node:test'
import assert from 'node:assert/strict'

import { contrastRatio, hexToOklch, relativeLuminance } from '../../src/common/ui/color-math.mjs'
import { SYNTAX_SCHEME_IDS } from '../../src/common/ui/syntax-schemes.mjs'
import { findUnreadableText } from '../../src/common/ui/theme-overrides.mjs'
import { resolveAppThemePalette } from '../../src/common/ui/theme-resolver.mjs'

// Custom backgrounds a user may pick: dark, mid-grey and light seeds, in both modes.
const SEEDS = ['#20304a', '#3a2a4a', '#808080', '#b0b0b0', '#e8e8e8', '#ffffff', '#000000']
const MODES = ['dark', 'light']
const TEXT = ['textPrimary', 'textSecondary', 'textMuted', 'textSubtle']
const STATUS = ['accent', 'accentStrong', 'success', 'successSoft', 'warning', 'warningSoft', 'danger', 'dangerSoft', 'dangerSofter']
const TEXT_SURFACES = ['surface', 'surfaceRaised', 'surfacePanel']
const TOKENS = ['syntaxText', 'syntaxKeyword', 'syntaxEntity', 'syntaxConstant', 'syntaxString', 'syntaxVariable',
  'syntaxComment', 'syntaxTag', 'syntaxSection', 'syntaxBullet']

const resolve = (appearance, overrides = {}, extra = {}) => resolveAppThemePalette({
  appearance,
  // No tone given, so the defaults apply: Slate for dark, Paper for light.
  appearanceSettings: { ...extra, overrides: { [appearance]: { [appearance === 'light' ? 'paper' : 'slate']: overrides } } },
})
const weakest = (color, colors) => Math.min(...TEXT_SURFACES.map((key) => contrastRatio(color, colors[key])))
const lightness = (hex) => hexToOklch(hex).l

test('a custom background keeps the mode: dark stays dark, light stays light', () => {
  for (const seed of SEEDS) {
    const dark = resolve('dark', { surface: seed, surfacePanel: seed }).colors
    assert.ok(relativeLuminance(dark.surface) <= 0.045 + 1e-3, `dark ${seed}: ${dark.surface}`)
    assert.ok(relativeLuminance(dark.surfacePanel) <= 0.045 + 1e-3, `dark panel ${seed}: ${dark.surfacePanel}`)
    const light = resolve('light', { surface: seed, surfacePanel: seed }).colors
    assert.ok(relativeLuminance(light.surface) >= 0.4 - 1e-3, `light ${seed}: ${light.surface}`)
    assert.ok(relativeLuminance(light.surfacePanel) >= 0.4 - 1e-3, `light panel ${seed}: ${light.surfacePanel}`)
  }
  // Seeds already on the right side are kept exactly.
  assert.equal(resolve('dark', { surface: '#20304a' }).colors.surface, '#20304a')
  assert.equal(resolve('light', { surface: '#e8e8e8' }).colors.surface, '#e8e8e8')
})

test('text keeps its hierarchy on custom backgrounds', () => {
  for (const appearance of MODES) {
    for (const contrast of ['soft', 'standard', 'high']) {
      const base = resolve(appearance, {}, { contrast }).colors
      for (const seed of SEEDS) {
        const colors = resolve(appearance, { surface: seed }, { contrast }).colors
        const label = `${appearance}/${contrast}/${seed}`
        const ratios = TEXT.map((key) => weakest(colors[key], colors))
        assert.ok(ratios[0] >= Math.min(7, weakest(base.textPrimary, base)) - 0.05, `${label}: primary ${ratios[0]}`)
        for (const ratio of ratios) assert.ok(ratio >= 4.45, `${label}: ${ratios}`)
        // Primary leads secondary, which leads muted, when the default palette has that order.
        if (weakest(base.textSecondary, base) > weakest(base.textMuted, base) + 1) {
          assert.ok(ratios[0] > ratios[1] + 0.3, `${label}: primary over secondary ${ratios}`)
          assert.ok(ratios[1] > ratios[2] + 0.3, `${label}: secondary over muted ${ratios}`)
        }
      }
    }
  }
})

test('accent and status colors stay readable on custom backgrounds', () => {
  for (const appearance of MODES) {
    const base = resolve(appearance).colors
    for (const seed of SEEDS) {
      const colors = resolve(appearance, { surface: seed }).colors
      for (const key of STATUS) {
        const target = Math.min(4.5, weakest(base[key], base))
        assert.ok(weakest(colors[key], colors) >= target - 0.05, `${appearance}/${seed}: ${key} ${weakest(colors[key], colors)}`)
      }
    }
  }
})

test('code tokens stay readable on every code background with custom backgrounds', () => {
  for (const appearance of MODES) {
    for (const syntax of SYNTAX_SCHEME_IDS) {
      for (const seed of SEEDS) {
        const { colors, specialized } = resolve(appearance, { surface: seed }, { syntax })
        for (const background of [specialized.syntaxBackground, colors.surfaceRaised, colors.surfacePanelAlt]) {
          for (const token of TOKENS) {
            const ratio = contrastRatio(specialized[token], background)
            assert.ok(ratio >= 4.45, `${appearance}/${syntax}/${seed}: ${token} on ${background} ${ratio}`)
          }
        }
      }
    }
  }
})

test('the surface ladder does not flatten at the ends of the lightness range', () => {
  for (const appearance of MODES) {
    for (const seed of ['#ffffff', '#000000', '#e8e8e8', '#050505']) {
      const colors = resolve(appearance, { surface: seed }).colors
      const keys = ['surface', 'surfaceRaised', 'surfacePanel', 'surfaceBorder', 'borderStrong']
      const ls = keys.map((key) => lightness(colors[key]))
      assert.ok(Math.abs(ls[3] - ls[0]) > 0.04, `${appearance}/${seed}: border vs background ${ls}`)
      assert.ok(Math.abs(ls[4] - ls[0]) > 0.06, `${appearance}/${seed}: strong border vs background ${ls}`)
      assert.ok(new Set(keys.map((key) => colors[key])).size === keys.length, `${appearance}/${seed}: distinct ${keys.map((k) => colors[k])}`)
    }
  }
})

// Two seeds of one family.
for (const [seed, value, dependents] of [
  ['surfacePanel', '#402020', ['surfacePanelHover', 'surfacePanelStrong']],
  ['surfaceBorder', '#58606d', ['borderStrong', 'borderHover']],
]) {
  test(`a background plus a ${seed} override keeps the ${seed} steps`, () => {
    const base = resolve('dark').colors
    const colors = resolve('dark', { surface: '#20304a', [seed]: value }).colors
    for (const key of dependents) {
      const expected = lightness(base[key]) - lightness(base[seed])
      const actual = lightness(colors[key]) - lightness(colors[seed])
      assert.ok(Math.abs(expected - actual) < 0.012, `${key}: expected ${expected}, got ${actual}`)
    }
  })
}

test('unreadable text sets are reported', () => {
  assert.deepEqual(findUnreadableText(resolve('dark').colors), [])
  assert.deepEqual(findUnreadableText(resolve('light').colors), [])
  assert.deepEqual(findUnreadableText(resolve('dark', { textPrimary: '#2a2a2a' }).colors), ['textPrimary'])
  assert.deepEqual(
    findUnreadableText(resolve('dark', { textPrimary: '#202020', textSecondary: '#252525' }).colors),
    ['textPrimary', 'textSecondary'],
  )
  // The grey + purple conflict from the round-2 review is no longer unreadable.
  assert.deepEqual(findUnreadableText(resolve('dark', { surface: '#808080', surfacePanel: '#3a2a4a' }).colors), [])
})
