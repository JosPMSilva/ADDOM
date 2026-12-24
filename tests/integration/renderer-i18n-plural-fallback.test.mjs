import './renderer-locales-fixture.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'

import {
  createRendererTranslator,
  formatPluralPatterns,
  interpolateText,
} from '../../src/renderer/i18n/index.mjs'

test('plural patterns are formatted before the full formatter is ready', () => {
  const pattern = '{count, plural, one {# conflict} other {# conflicts}}'
  assert.equal(formatPluralPatterns(pattern, { count: 1 }), '1 conflict')
  assert.equal(formatPluralPatterns(pattern, { count: 2 }), '2 conflicts')
  assert.equal(
    formatPluralPatterns('Read · {count, plural, one {# file} other {# files}} today', { count: 3 }),
    'Read · 3 files today',
  )
})

test('plural patterns follow the plural rules of the locale and exact matches', () => {
  const polish = '{count, plural, one {# plik} few {# pliki} many {# plików} other {# plików}}'
  assert.equal(formatPluralPatterns(polish, { count: 1 }, 'pl'), '1 plik')
  assert.equal(formatPluralPatterns(polish, { count: 3 }, 'pl'), '3 pliki')
  assert.equal(formatPluralPatterns(polish, { count: 5 }, 'pl'), '5 plików')
  assert.equal(formatPluralPatterns('{n, plural, =0 {none} other {#}}', { n: 0 }), 'none')
})

test('text without a plural pattern is left to the brace interpolation', () => {
  assert.equal(interpolateText('Files changed: {{count}}', { count: 4 }), 'Files changed: 4')
  assert.equal(formatPluralPatterns('{unrelated} braces', { count: 4 }), '{unrelated} braces')
})

test('the file-change and turn header counts read as words in the fallback translator', () => {
  const t = createRendererTranslator({ locale: 'en', namespaces: ['core'] })
  assert.equal(t('core:chat.fileChanges.conflictCount', { count: 2 }), '2 conflicts')
  assert.equal(t('core:executionStream.header.fileCount', { count: 1 }), '1 file')
  const pt = createRendererTranslator({ locale: 'pt-BR', namespaces: ['core'] })
  assert.equal(pt('core:executionStream.header.fileCount', { count: 2 }), '2 arquivos')
})
