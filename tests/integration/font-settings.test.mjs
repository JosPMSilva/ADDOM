import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import {
  normalizeAppearanceSettings,
  sanitizeAppearancePatch,
} from '../../src/common/ui/appearance-settings.mjs'
import {
  CODE_FONT_IDS,
  UI_FONT_IDS,
  buildFontCssVariables,
  fontDisplayName,
} from '../../src/common/ui/font-settings.mjs'

test('font choices normalize to known ids and keep the saved choice on a partial patch', () => {
  assert.equal(normalizeAppearanceSettings({}).uiFont, 'default')
  assert.equal(normalizeAppearanceSettings({}).codeFont, 'default')
  const picked = normalizeAppearanceSettings({ uiFont: ' Plex ', codeFont: 'JETBRAINS' })
  assert.equal(picked.uiFont, 'plex')
  assert.equal(picked.codeFont, 'jetbrains')
  const unknown = normalizeAppearanceSettings({ uiFont: 'comic-sans', codeFont: 7 })
  assert.equal(unknown.uiFont, 'default')
  assert.equal(unknown.codeFont, 'default')

  const next = normalizeAppearanceSettings({ mode: 'light' }, normalizeAppearanceSettings({ uiFont: 'figtree', codeFont: 'system' }))
  assert.equal(next.uiFont, 'figtree')
  assert.equal(next.codeFont, 'system')

  // The IPC patch keeps the font fields, so the choice is saved.
  assert.deepEqual(sanitizeAppearancePatch({ uiFont: 'figtree', codeFont: 'cascadia' }), { uiFont: 'figtree', codeFont: 'cascadia' })
  assert.deepEqual(sanitizeAppearancePatch({ codeFont: 'nope' }), { codeFont: 'default' })
})

test('the code font cards fill their four-column grid', () => {
  assert.equal(CODE_FONT_IDS.length % 4, 0)
})

test('every font stack ends in a generic family, and the default clears the overrides', () => {
  for (const uiFont of UI_FONT_IDS.filter((id) => id !== 'default')) {
    const vars = buildFontCssVariables({ uiFont })
    assert.match(vars['--font-sans'], /, sans-serif$/, uiFont)
    assert.match(vars['--font-display'], /, sans-serif$/, uiFont)
  }
  for (const codeFont of CODE_FONT_IDS.filter((id) => id !== 'default')) {
    assert.match(buildFontCssVariables({ codeFont })['--font-mono'], /, monospace$/, codeFont)
  }
  assert.deepEqual(buildFontCssVariables({}), { '--font-sans': null, '--font-display': null, '--font-mono': null })
})

test('every bundled font a stack names is shipped with a font face and its license', () => {
  const css = fs.readFileSync(path.resolve('src/renderer/styles/globals-foundation.css'), 'utf8')
  const faces = new Set([...css.matchAll(/font-family:\s*'([^']+)';\s*\n\s*src:\s*url\('\.\/fonts\/([^']+)'\)/g)].map((m) => {
    assert.ok(fs.existsSync(path.resolve('src/renderer/styles/fonts', m[2])), m[2])
    return m[1]
  }))
  const bundled = ['inter', 'geist', 'plex', 'source-sans', 'atkinson', 'figtree']
  for (const id of bundled) {
    const family = buildFontCssVariables({ uiFont: id })['--font-sans'].match(/^'([^']+)'/)[1]
    assert.ok(faces.has(family), `${id} → ${family} has an @font-face`)
    assert.ok(fontDisplayName('ui', id), id)
  }
  for (const dir of ['ibm-plex', 'source-sans', 'atkinson-hyperlegible-next', 'figtree']) {
    assert.match(fs.readFileSync(path.resolve('third_party/licenses', dir, 'OFL.txt'), 'utf8'), /SIL Open Font License/)
  }
})

test('the appearance runtime sets font variables and clears them for the default fonts', async () => {
  const previousWindow = globalThis.window
  const previousDocument = globalThis.document
  const styleValues = new Map()
  globalThis.window = {}
  globalThis.document = {
    documentElement: {
      dataset: {},
      style: {
        setProperty(name, value) { styleValues.set(String(name), String(value)) },
        removeProperty(name) { styleValues.delete(String(name)) },
      },
    },
  }

  try {
    const runtimeUrl = pathToFileURL(path.resolve('src/renderer/theme/appearance-runtime.mjs')).href
    const appearance = await import(`${runtimeUrl}?font-settings-test=${Date.now()}`)
    assert.equal(styleValues.has('--font-sans'), false)

    appearance.applyAppearanceSettings({ uiFont: 'plex', codeFont: 'cascadia' })
    assert.match(styleValues.get('--font-sans'), /^'IBM Plex Sans'/)
    assert.match(styleValues.get('--font-display'), /^'IBM Plex Sans'/)
    assert.match(styleValues.get('--font-mono'), /^'Cascadia Mono'/)

    // A mode change keeps the fonts; a hover preview never touches them.
    appearance.applyAppearanceSettings({ mode: 'light' })
    assert.match(styleValues.get('--font-sans'), /^'IBM Plex Sans'/)
    appearance.previewThemeSettings({ appearance: { uiFont: 'default' } })
    assert.match(styleValues.get('--font-sans'), /^'IBM Plex Sans'/)
    appearance.clearThemePreview()

    appearance.applyAppearanceSettings({ uiFont: 'default', codeFont: 'default' })
    assert.equal(styleValues.has('--font-sans'), false)
    assert.equal(styleValues.has('--font-display'), false)
    assert.equal(styleValues.has('--font-mono'), false)
  } finally {
    globalThis.window = previousWindow
    globalThis.document = previousDocument
  }
})

test('the interface font is one dropdown whose options each show in their own font; code fonts are cards of highlighted code', () => {
  const block = fs.readFileSync(path.resolve('src/renderer/components/settings/SettingsFontBlock.jsx'), 'utf8')
  assert.match(block, /<select[\s\S]*?data-ui=\{`\$\{kind\}-font-select`\}[\s\S]*?style=\{\{ fontFamily: stackFor\(value\) \}\}/)
  assert.match(block, /<option[\s\S]*?data-font-option=\{id\}[\s\S]*?style=\{\{ fontFamily: stackFor\(id\) \}\}/)
  assert.match(block, /<FontSelect\s+kind="ui"/)
  assert.match(block, /<CodeFontPicker\s/)
  // Each code font card shows highlighted code in that font, in the current scheme colors.
  assert.match(block, /color: `var\(--color-syntax-\$\{token\}\)`/)
  assert.match(block, /<CodeFontSample stack=\{fontSampleStack\('code', id\)/)
  // A customizable select: plain <option> elements cannot take a font otherwise.
  const css = fs.readFileSync(path.resolve('src/renderer/styles/settings-select.css'), 'utf8')
  assert.match(css, /\.settings-select,\s*\.settings-select::picker\(select\)\s*\{\s*appearance: base-select;/)
  assert.match(block, /className="settings-select"/)
  // The names share one left edge: the ✓ slot keeps one font and width, and each name is pulled back by its font's side bearing.
  assert.match(css, /\.settings-select option::checkmark \{\s*font-family: var\(--font-default-sans\);[\s\S]*?inline-size: 1em;/)
  assert.match(block, /measureText\(option\.textContent \|\| ''\)\.actualBoundingBoxLeft \/ 10/)
  assert.match(block, /option\.style\.paddingInlineStart = /)
})

test('the code editors take the chosen code font from the root and remeasure once it loads', async () => {
  const source = fs.readFileSync(path.resolve('src/renderer/theme/specialized-theme-adapters.mjs'), 'utf8')
  assert.match(source, /editor\.updateOptions\(\{ fontFamily \}\)/)
  assert.match(source, /monaco\.editor\.remeasureFonts/)
  // The editors' options carry no font of their own: an options update (word wrap, read only)
  // would put it back over the chosen one.
  const { MONACO_OPTIONS } = await import('../../src/renderer/components/editor/editor-monaco-helpers.mjs')
  assert.equal('fontFamily' in MONACO_OPTIONS, false)
  const previousWindow = globalThis.window
  const previousDocument = globalThis.document
  globalThis.document = { documentElement: {} }
  globalThis.window = { getComputedStyle: () => ({ getPropertyValue: (name) => (name === '--font-mono' ? " 'Cascadia Mono', monospace " : '') }) }
  try {
    const { resolveCodeFontFamily } = await import(pathToFileURL(path.resolve('src/renderer/theme/specialized-theme-adapters.mjs')).href)
    assert.equal(resolveCodeFontFamily(), "'Cascadia Mono', monospace")
  } finally {
    globalThis.window = previousWindow
    globalThis.document = previousDocument
  }
})
