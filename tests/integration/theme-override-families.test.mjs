import test from 'node:test'
import assert from 'node:assert/strict'

import { BACKGROUND_TONE_IDS, LIGHT_BACKGROUND_TONE_IDS } from '../../src/common/ui/background-tone-settings.mjs'
import { contrastRatio, hexToOklch } from '../../src/common/ui/color-math.mjs'
import { buildThemeCssVariables } from '../../src/common/ui/theme-color-contract.mjs'
import { resolveAppThemePalette } from '../../src/common/ui/theme-resolver.mjs'

const SURFACE_FAMILY = ['surfaceRaised', 'surfacePanelAlt', 'surfacePanel', 'surfacePanelHover',
  'surfacePanelStrong', 'surfaceBorder', 'borderStrong', 'borderHover']
const TEXT = ['textPrimary', 'textSecondary', 'textMuted', 'textSubtle']
const MODES = [
  ['dark', BACKGROUND_TONE_IDS, 'tone', '#20304a'],
  ['light', LIGHT_BACKGROUND_TONE_IDS, 'lightTone', '#f3ece4'],
]

function resolve(appearance, toneKey, toneId, overrides = {}, extra = {}) {
  return resolveAppThemePalette({
    appearance,
    backgroundTone: { [toneKey]: toneId },
    appearanceSettings: { ...extra, overrides: { [appearance]: { [toneId]: overrides } } },
  })
}

const lightness = (hex) => hexToOklch(hex).l
const step = (colors, key, root) => lightness(colors[key]) - lightness(colors[root])
const weakest = (text, colors) => Math.min(...['surface', 'surfaceRaised', 'surfacePanel'].map((key) => contrastRatio(text, colors[key])))

test('a background override re-derives every surface and border, keeping the tone steps', () => {
  for (const [appearance, toneIds, toneKey, seed] of MODES) {
    for (const toneId of toneIds) {
      for (const contrast of ['soft', 'standard', 'high']) {
        const base = resolve(appearance, toneKey, toneId, {}, { contrast }).colors
        const custom = resolve(appearance, toneKey, toneId, { surface: seed }, { contrast }).colors
        const label = `${appearance}/${toneId}/${contrast}`
        assert.equal(custom.surface, seed, label)
        for (const key of SURFACE_FAMILY) {
          assert.notEqual(custom[key], base[key], `${label}: ${key} follows the background`)
          assert.ok(Math.abs(step(custom, key, 'surface') - step(base, key, 'surface')) < 0.012, `${label}: ${key} keeps its step`)
        }
      }
    }
  }
})

test('derived surfaces reach the CSS variables, channels and editor background', () => {
  const palette = resolve('dark', 'tone', 'graphite', { surface: '#20304a' })
  const cssVars = buildThemeCssVariables('dark', palette)
  assert.equal(cssVars['--color-surface-panel'], palette.colors.surfacePanel)
  assert.equal(cssVars['--color-chat-surface'], palette.colors.surfacePanelAlt)
  assert.equal(cssVars['--color-border-strong'], palette.colors.borderStrong)
  const [r, g, b] = palette.channels.surfacePanel.split(' ').map(Number)
  assert.equal(`#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`, palette.colors.surfacePanel)
  assert.notEqual(palette.channels.surfaceReference, resolve('dark', 'tone', 'graphite').channels.surfaceReference)
})

test('text the user did not set keeps its legibility on the new surfaces', () => {
  for (const [appearance, toneIds, toneKey, seed] of MODES) {
    for (const toneId of toneIds) {
      const base = resolve(appearance, toneKey, toneId).colors
      const custom = resolve(appearance, toneKey, toneId, { surface: seed }).colors
      for (const key of TEXT) {
        const target = Math.min(4.5, weakest(base[key], base))
        assert.ok(weakest(custom[key], custom) >= target - 0.02, `${appearance}/${toneId}: ${key}`)
      }
    }
  }
})

test('primary text and accent carry to their dependent shades', () => {
  const base = resolve('dark', 'tone', 'graphite').colors
  const text = resolve('dark', 'tone', 'graphite', { textPrimary: '#e8f0ff' }).colors
  for (const key of ['textSecondary', 'textMuted', 'textSubtle']) {
    assert.notEqual(text[key], base[key], key)
    assert.ok(hexToOklch(text[key]).h > 200 && hexToOklch(text[key]).h < 300, `${key} takes the seed hue`)
  }
  const accent = resolve('dark', 'tone', 'graphite', { accent: '#5aa0e6' }).colors
  for (const key of ['accentStrong', 'accentMuted']) {
    assert.notEqual(accent[key], base[key], key)
    assert.ok(Math.abs(step(accent, key, 'accent') - step(base, key, 'accent')) < 0.012, `${key} keeps its step`)
  }
})

test('an explicit dependent override wins over the derived value', () => {
  const custom = resolve('dark', 'tone', 'graphite', { surface: '#20304a', surfacePanel: '#402020' }).colors
  assert.equal(custom.surfacePanel, '#402020')
  // Panel shades follow the explicit panel, not the background.
  assert.ok(hexToOklch(custom.surfacePanelStrong).h < 60 || hexToOklch(custom.surfacePanelStrong).h > 330)
  const pinned = resolve('dark', 'tone', 'graphite', { textPrimary: '#ffffff', textMuted: '#808080' }).colors
  assert.equal(pinned.textMuted, '#808080')
})

test('region backgrounds are set on their own, keep their mode and readable text', () => {
  const css = (overrides, tone = 'smoke') => buildThemeCssVariables('dark', resolveAppThemePalette({
    appearance: 'dark',
    backgroundTone: { tone },
    appearanceSettings: { overrides: { dark: { [tone]: overrides } } },
  }))
  const regions = ['--color-surface-top-bar', '--color-surface-header', '--color-surface-sidebar', '--color-surface-side-panel']
  // Smoke gives the top bar, headers and project list their own colors; the side
  // panel stays on the Background. A custom Background moves none of them.
  const smoke = css({})
  assert.equal(smoke['--color-surface'], '#171615')
  assert.equal(smoke['--color-surface-top-bar'], '#292826')
  assert.equal(smoke['--color-surface-header'], '#1d1c1b')
  assert.equal(smoke['--color-surface-sidebar'], '#1d1c1b')
  assert.equal(smoke['--color-surface-side-panel'], '#171615')
  const smokeCustom = css({ surface: '#1a2233' })
  assert.notEqual(smokeCustom['--color-surface'], smoke['--color-surface'])
  for (const name of regions) assert.equal(smokeCustom[name], smoke[name], name)
  // Every dark tone layers its regions the same way, and a custom Background moves none of them.
  const graphite = css({}, 'graphite')
  assert.equal(graphite['--color-surface'], '#121212')
  assert.equal(graphite['--color-surface-top-bar'], '#232323')
  assert.equal(graphite['--color-surface-header'], '#171717')
  assert.equal(graphite['--color-surface-sidebar'], '#171717')
  const graphiteCustom = css({ surface: '#1a2233' }, 'graphite')
  for (const name of regions) assert.equal(graphiteCustom[name], graphite[name], name)
  // Set, a region takes its own color and the rest keep theirs.
  const sidebar = css({ surfaceSidebar: '#14301c' })
  assert.equal(sidebar['--color-surface-sidebar'], '#14301c')
  assert.equal(sidebar['--color-surface-header'], smoke['--color-surface-header'])
  // A light pick in dark mode is darkened like the Background, and text stays readable on it.
  const palette = resolveAppThemePalette({ appearance: 'dark', backgroundTone: { tone: 'smoke' }, appearanceSettings: { overrides: { dark: { smoke: { surfaceTopBar: '#f0f0f0' } } } } })
  assert.notEqual(palette.colors.surfaceTopBar, '#f0f0f0')
  assert.ok(contrastRatio(palette.colors.textPrimary, palette.colors.surfaceTopBar) >= 4.5)
})

test('default text and status colours reach 4.5:1 on every region in every tone and contrast level', () => {
  const REGIONS = ['surfaceTopBar', 'surfaceHeader', 'surfaceSidebar', 'surfaceSidePanel']
  const failures = []
  for (const [appearance, tones, toneKey] of MODES) {
    for (const toneId of tones) {
      for (const contrast of ['soft', 'standard', 'high']) {
        const { colors } = resolve(appearance, toneKey, toneId, {}, { contrast })
        for (const key of [...TEXT, 'accent', 'success', 'warning', 'danger']) {
          for (const region of REGIONS) {
            const ratio = contrastRatio(colors[key], colors[region] || colors.surface)
            if (ratio < 4.5) failures.push(`${appearance} ${toneId} ${contrast}: ${key} on ${region} ${ratio.toFixed(2)}`)
          }
        }
      }
    }
  }
  assert.deepEqual(failures, [])
})
