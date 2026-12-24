import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { extname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  DEFAULT_THEME_COLORS,
  DEFAULT_THEME_CSS_CHANNEL_VARIABLES,
  DEFAULT_THEME_CSS_VARIABLES,
  DEFAULT_SPECIALIZED_THEME_CSS_VARIABLES,
} from '../../src/common/ui/theme-color-contract.mjs'
import {
  buildMonacoDiffThemeData,
  buildMonacoThemeData,
  buildTerminalTheme,
} from '../../src/renderer/theme/specialized-theme-adapters.mjs'
import { resolveAppThemePalette } from '../../src/common/ui/theme-resolver.mjs'

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url))
const SOURCE_ROOTS = ['src/common', 'src/main', 'src/renderer']
const SOURCE_EXTENSIONS = new Set(['.js', '.jsx', '.mjs', '.css'])
const CORE_HEX_VALUES = new Set(Object.values(DEFAULT_THEME_COLORS).filter((value) => /^#[0-9a-f]{6}$/i.test(value)))
const PALETTE_OWNER_PATHS = new Set([
  'src/common/ui/theme-color-contract.mjs',
  'src/common/ui/background-tone-settings.mjs',
  'src/renderer/styles/chart-palette.css',
  'src/renderer/styles/file-type-icons.css',
  'src/renderer/styles/globals-foundation.css',
  'src/renderer/theme/specialized-theme-adapters.mjs',
])

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function listSourceFiles(relativeRoot) {
  const absoluteRoot = join(REPO_ROOT, relativeRoot)
  return readdirSync(absoluteRoot, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && SOURCE_EXTENSIONS.has(extname(entry.name)))
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((file) => !file.includes(`${join('src', 'renderer', 'node_modules')}\\`))
}

test('default theme contract preserves the approved graphite palette', () => {
  assert.deepEqual(DEFAULT_THEME_COLORS, {
    surface: '#0d0c0b',
    surfaceRaised: '#121110',
    surfacePanelAlt: '#181615',
    surfacePanel: '#1d1b1a',
    surfacePanelHover: '#232120',
    surfacePanelStrong: '#2b2827',
    surfaceBorder: '#312f2e',
    borderStrong: '#484544',
    borderHover: '#625f5e',
    accent: '#b7b2b0',
    accentStrong: '#d5cfcd',
    accentMuted: '#63605f',
    textPrimary: '#f4eeec',
    textSecondary: '#aca7a5',
    textMuted: '#787574',
    textSubtle: '#938e8c',
    success: '#a5c9a3',
    successBackground: '#162717',
    successBackgroundHover: '#1c321d',
    successSoft: '#c7dfc3',
    warning: '#d6b56d',
    warningBackground: '#302714',
    warningBackgroundHover: '#3a3018',
    warningSoft: '#ead29a',
    danger: '#f28082',
    dangerBackground: '#341816',
    dangerBackgroundHover: '#431e1b',
    dangerStrong: '#6f2a24',
    dangerStrongHover: '#813129',
    dangerSoft: '#f49191',
    dangerSofter: '#f7c6c5',
  })
})

test('CSS theme defaults stay in lockstep with the semantic palette contract', () => {
  const css = readFileSync(join(REPO_ROOT, 'src/renderer/styles/globals-foundation.css'), 'utf8')
  for (const [variable, value] of Object.entries(DEFAULT_THEME_CSS_VARIABLES)) {
    assert.match(css, new RegExp(`${escapeRegExp(variable)}\\s*:\\s*${escapeRegExp(value)}`, 'i'))
  }
  for (const [variable, value] of Object.entries(DEFAULT_THEME_CSS_CHANNEL_VARIABLES)) {
    assert.match(css, new RegExp(`${escapeRegExp(variable)}\\s*:\\s*${escapeRegExp(value)}`, 'i'))
  }
  for (const [variable, value] of Object.entries(DEFAULT_SPECIALIZED_THEME_CSS_VARIABLES)) {
    assert.match(css, new RegExp(`${escapeRegExp(variable)}\\s*:\\s*${escapeRegExp(value)}`, 'i'))
  }
})

test('specialized renderer adapters follow the tone editor and terminal colors', () => {
  const graphite = resolveAppThemePalette({
    appearance: 'dark',
    backgroundTone: { tone: 'graphite' },
    appearanceSettings: { accent: 'neutral' },
  })
  const editor = buildMonacoThemeData('dark', graphite)
  const diff = buildMonacoDiffThemeData('dark', graphite)

  assert.equal(editor.colors['editor.background'], '#121212')
  assert.equal(editor.colors['editor.selectionBackground'], '#63605f88')
  assert.equal(diff.colors['diffEditor.insertedLineBackground'], '#a5c9a322')
  assert.equal(diff.colors['diffEditor.removedLineBackground'], '#f2808224')
  assert.deepEqual(buildTerminalTheme('dark', graphite), {
    background: '#121212',
    foreground: '#efefef',
    cursor: '#d5cfcd',
    cursorAccent: '#121212',
    selectionBackground: 'rgba(187, 182, 175, 0.28)',
    selectionInactiveBackground: 'rgba(99, 96, 95, 0.22)',
    // The editor's scrollbar colors on xterm's own scrollbar; the ruler border matches the background.
    scrollbarSliderBackground: '#40403f88',
    scrollbarSliderHoverBackground: '#63605faa',
    scrollbarSliderActiveBackground: '#63605faa',
    overviewRulerBorder: '#121212',
    black: '#121212',
    red: '#f28082',
    green: '#a5c9a3',
    yellow: '#d6b56d',
    blue: '#bbb6af',
    magenta: '#b8a98d',
    cyan: '#a8a8a8',
    white: '#efefef',
    brightBlack: '#63605f',
    brightRed: '#f49191',
    brightGreen: '#c7dfc3',
    brightYellow: '#ead29a',
    brightBlue: '#d5cfcd',
    brightMagenta: '#d8c7aa',
    brightCyan: '#d5cfcd',
    brightWhite: '#efefef',
  })
})


test('approved palette values are owned by theme contracts rather than scattered components', () => {
  const violations = []
  for (const root of SOURCE_ROOTS) {
    for (const file of listSourceFiles(root)) {
      const relativePath = relative(REPO_ROOT, file).replaceAll('\\', '/')
      if (PALETTE_OWNER_PATHS.has(relativePath)) continue
      const lines = readFileSync(file, 'utf8').split(/\r?\n/)
      for (let index = 0; index < lines.length; index += 1) {
        const line = lines[index].toLowerCase()
        for (const value of CORE_HEX_VALUES) {
          if (line.includes(value)) violations.push(`${relativePath}:${index + 1} ${value}`)
        }
      }
    }
  }
  assert.deepEqual(violations, [])
})

test('component shadows use semantic theme channels instead of literal colors', () => {
  const violations = []
  for (const file of listSourceFiles('src/renderer/components')) {
    const relativePath = relative(REPO_ROOT, file).replaceAll('\\', '/')
    const lines = readFileSync(file, 'utf8').split(/\r?\n/)
    for (let index = 0; index < lines.length; index += 1) {
      if (/shadow-\[[^\]]*(?:rgba?\(\s*\d|#[0-9a-f])/i.test(lines[index])) {
        violations.push(`${relativePath}:${index + 1}`)
      }
    }
  }
  assert.deepEqual(violations, [])
})

test('runtime styles consume semantic color variables instead of literal colors', () => {
  const violations = []
  for (const file of listSourceFiles('src/renderer/styles')) {
    const relativePath = relative(REPO_ROOT, file).replaceAll('\\', '/')
    if (PALETTE_OWNER_PATHS.has(relativePath)) continue
    const lines = readFileSync(file, 'utf8').split(/\r?\n/)
    for (let index = 0; index < lines.length; index += 1) {
      if (/#[0-9a-f]{3,8}\b|rgba?\(\s*\d/i.test(lines[index])) {
        violations.push(`${relativePath}:${index + 1}`)
      }
    }
  }
  assert.deepEqual(violations, [])
})

test('diff line tints keep every syntax colour readable on every tone; changed words get a border colour, not a second tint', async () => {
  const { contrastRatio } = await import('../../src/common/ui/color-math.mjs')
  const { BACKGROUND_TONE_IDS, LIGHT_BACKGROUND_TONE_IDS } = await import('../../src/common/ui/background-tone-settings.mjs')
  const blend = (tinted, background) => {
    const channel = (hex, at) => parseInt(hex.slice(at, at + 2), 16)
    const alpha = channel(tinted, 7) / 255
    return '#' + [1, 3, 5].map((at) => Math.round(channel(tinted, at) * alpha + channel(background, at) * (1 - alpha)).toString(16).padStart(2, '0')).join('')
  }
  const failures = []
  for (const [appearance, tones, key] of [['dark', BACKGROUND_TONE_IDS, 'tone'], ['light', LIGHT_BACKGROUND_TONE_IDS, 'lightTone']]) {
    for (const tone of tones) {
      const palette = resolveAppThemePalette({ appearance, backgroundTone: { [key]: tone } })
      const diff = buildMonacoDiffThemeData(appearance, palette)
      const inks = Object.entries(palette.specialized).filter(([name, value]) => name.startsWith('syntax') && !/Background|Addition|Deletion/.test(name) && /^#[0-9a-f]{6}$/i.test(value))
      for (const side of ['inserted', 'removed']) {
        assert.match(diff.colors[`diffEditor.${side}TextBackground`], /00$/)
        assert.match(diff.colors[`diffEditor.${side}TextBorder`], /^#[0-9a-f]{6}b3$/i)
        const line = blend(diff.colors[`diffEditor.${side}LineBackground`], palette.colors.surface)
        for (const [name, ink] of inks) {
          const floor = Math.min(4.5, contrastRatio(ink, palette.colors.surface)) - 0.01
          if (contrastRatio(ink, line) < floor) failures.push(`${appearance} ${tone} ${side} ${name}`)
        }
      }
    }
  }
  assert.deepEqual(failures, [])
})

test('Markdown does not box curly quotes; code still marks look-alike characters', async () => {
  const { monacoUnicodeHighlight } = await import('../../src/renderer/components/editor/editor-monaco-helpers.mjs')
  assert.deepEqual(monacoUnicodeHighlight('markdown'), { ambiguousCharacters: false })
  assert.deepEqual(monacoUnicodeHighlight('javascript'), { ambiguousCharacters: true })
})

// Editor code sits on the app surface; added and removed text also sits on its own diff tint.
test('every syntax scheme reads at 4.5:1 on the editor surface and on its diff tints, in every tone', async () => {
  const { contrastRatio } = await import('../../src/common/ui/color-math.mjs')
  const { BACKGROUND_TONE_IDS, LIGHT_BACKGROUND_TONE_IDS } = await import('../../src/common/ui/background-tone-settings.mjs')
  const { SYNTAX_SCHEME_IDS } = await import('../../src/common/ui/syntax-schemes.mjs')
  const failures = []
  for (const [appearance, tones, key] of [['dark', BACKGROUND_TONE_IDS, 'tone'], ['light', LIGHT_BACKGROUND_TONE_IDS, 'lightTone']]) {
    for (const tone of tones) {
      for (const syntax of SYNTAX_SCHEME_IDS) {
        const { colors, specialized } = resolveAppThemePalette({ appearance, backgroundTone: { [key]: tone }, appearanceSettings: { syntax } })
        const pairs = [
          ['syntaxKeyword', colors.surface], ['syntaxComment', colors.surface], ['syntaxString', colors.surface],
          ['syntaxAddition', colors.surface], ['syntaxAddition', specialized.syntaxAdditionBackground],
          ['syntaxDeletion', colors.surface], ['syntaxDeletion', specialized.syntaxDeletionBackground],
        ]
        for (const [token, background] of pairs) {
          const ratio = contrastRatio(specialized[token], background)
          if (ratio < 4.49) failures.push(`${appearance} ${tone} ${syntax} ${token} on ${background}: ${ratio.toFixed(2)}`)
        }
      }
    }
  }
  assert.deepEqual(failures, [])
})

test('the chosen row of the editor\'s popups is readable in both themes', async () => {
  const { contrastRatio } = await import('../../src/common/ui/color-math.mjs')
  for (const appearance of ['dark', 'light']) {
    for (const { colors } of [buildMonacoThemeData(appearance), buildMonacoDiffThemeData(appearance)]) {
      assert.ok(contrastRatio(colors['quickInputList.focusForeground'], colors['quickInputList.focusBackground']) >= 4.5)
      assert.ok(contrastRatio(colors['editorSuggestWidget.selectedForeground'], colors['quickInputList.focusBackground']) >= 4.5)
    }
  }
})
