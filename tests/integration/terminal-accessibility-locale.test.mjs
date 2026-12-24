import './renderer-locales-fixture.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRendererTranslator } from '../../src/renderer/i18n/index.mjs'
import { getTerminalViewportLabels } from '../../src/renderer/components/terminal/terminal-viewport-labels.mjs'
import * as accessibility from '../../src/renderer/components/terminal/terminal-accessibility-labels.mjs'

test('xterm input and output announcements follow the interface language, including an existing input', () => {
  const TerminalClass = { strings: { promptLabel: 'Terminal input', tooMuchOutput: 'old' } }
  const attributes = {}
  const terminal = { textarea: { setAttribute: (key, value) => { attributes[key] = value } } }
  for (const [locale, expected] of [['pt-BR', 'Entrada do terminal'], ['de', 'Terminal-Eingabe'], ['en', 'Terminal input']]) {
    const labels = getTerminalViewportLabels(createRendererTranslator({ locale }))
    accessibility.localizeTerminalAccessibility(TerminalClass, terminal, labels)
    assert.equal(TerminalClass.strings.promptLabel, expected)
    assert.equal(attributes['aria-label'], expected)
    assert.equal(TerminalClass.strings.tooMuchOutput, labels.tooMuchOutput)
  }
})

test('terminal accessibility translations exist in all shipped locales and flow into viewport updates', () => {
  for (const locale of fs.readdirSync('src/renderer/i18n/locales')) {
    const labels = getTerminalViewportLabels(createRendererTranslator({ locale }))
    assert.ok(labels.inputLabel && labels.tooMuchOutput, locale)
    assert.doesNotMatch(labels.inputLabel + labels.tooMuchOutput, /core:terminal/)
  }
  const view = fs.readFileSync('src/renderer/components/terminal/TerminalViewport.jsx', 'utf8')
  const controller = fs.readFileSync('src/renderer/components/terminal/use-xterm-viewport.js', 'utf8')
  assert.match(view, /nextAccessibilityLabels: this\.props\.labels/)
  assert.match(controller, /localizeTerminalAccessibility\(Terminal, terminal, nextAccessibilityLabels\)/)
})

test('the search counter and the text size show their numbers in every language', () => {
  for (const locale of fs.readdirSync('src/renderer/i18n/locales')) {
    const labels = getTerminalViewportLabels(createRendererTranslator({ locale }))
    assert.match(labels.searchResultCount(3, 27), /3\D+27/, locale)
    assert.match(labels.terminalFontSize(14), /14/, locale)
  }
})
