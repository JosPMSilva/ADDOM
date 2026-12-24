import test from 'node:test'
import assert from 'node:assert/strict'
import { readMonacoDocumentOutline } from '../../src/renderer/components/editor/editor-monaco-document-outline.mjs'

test('bundled Monaco worker supplies nested outline symbols without an external service', async () => {
  const symbolProviders = { has: () => true }
  const model = { uri: { toString: () => 'file:///project/math.js' }, getLanguageId: () => 'javascript',
    getPositionAt: (offset) => ({ lineNumber: Math.floor(offset / 10) + 1, column: offset % 10 + 1 }) }
  const monaco = { typescript: { getJavaScriptWorker: async () => async () => ({
    getNavigationTree: async () => ({ text: '<global>', childItems: [
      { text: 'average', kind: 'function', spans: [{ start: 0, length: 40 }], nameSpan: { start: 9, length: 7 }, childItems: [
        { text: 'total', kind: 'const', spans: [{ start: 20, length: 6 }] },
      ] },
    ] }),
  }) } }
  const result = await readMonacoDocumentOutline(monaco, model, symbolProviders)
  assert.equal(result.available, true)
  assert.equal(result.items[0].name, 'average')
  assert.equal(result.items[0].selectionColumn, 10)
  assert.equal(result.items[0].children[0].name, 'total')
  assert.equal(result.items[0].rangeEndOffset, 40)
})

test('unsupported languages keep the existing external-service fallback', async () => {
  assert.equal(await readMonacoDocumentOutline({}, { getLanguageId: () => 'python' }, { has: () => true }), null)
})

test('a TypeScript model waits while Monaco has no document-symbol provider for it yet', async () => {
  const monaco = { typescript: { getTypeScriptWorker: async () => { throw new Error('worker must not be read before setup') } } }
  const result = await readMonacoDocumentOutline(monaco, { getLanguageId: () => 'typescript' }, { has: () => false })
  assert.equal(result.loading, true)
  assert.equal(result.available, false)
})

test('the outline lists symbols in file order, names an import, and folds a function\'s locals', async () => {
  const { flattenOutlineRows, normalizeOutlineState, outlineItemFolded } = await import('../../src/renderer/components/editor/editor-monaco-helpers.mjs')
  const model = { uri: { toString: () => 'file:///project/stock.ts' }, getLanguageId: () => 'typescript',
    getPositionAt: (offset) => ({ lineNumber: Math.floor(offset / 10) + 1, column: offset % 10 + 1 }) }
  // TypeScript's navigation tree lists each level by name.
  const monaco = { typescript: { getTypeScriptWorker: async () => async () => ({
    getNavigationTree: async () => ({ text: '<global>', childItems: [
      { text: 'importCsv', kind: 'function', spans: [{ start: 200, length: 200 }], childItems: [
        { text: 'qty', kind: 'const', spans: [{ start: 340, length: 3 }] },
        { text: 'sku', kind: 'const', spans: [{ start: 210, length: 3 }] },
      ] },
      { text: 'Stock', kind: 'alias', spans: [{ start: 0, length: 20 }] },
    ] }),
  }) } }
  // Every outline source passes through the same state, which puts each level in file order.
  const { items } = normalizeOutlineState(await readMonacoDocumentOutline(monaco, model, { has: () => true }))
  assert.deepEqual(items.map((item) => [item.name, item.kindLabel]), [['Stock', 'Import'], ['importCsv', 'Function']])
  assert.deepEqual(items[1].children.map((item) => item.name), ['sku', 'qty'])
  const folded = (activeId = '', choices = new Map()) => (item) => outlineItemFolded(item, choices, activeId)
  const rows = flattenOutlineRows(items, 0, [], folded())
  assert.deepEqual(rows.map((row) => [row.name, row.hasChildren, row.collapsed]), [['Stock', false, false], ['importCsv', true, true]])
  // Without a choice, the symbol at the cursor is not folded away.
  const local = items[1].children[1].id
  assert.deepEqual(flattenOutlineRows(items, 0, [], folded(local)).map((row) => row.name), ['Stock', 'importCsv', 'sku', 'qty'])
  // Hide while the cursor is inside folds it at once, and it stays folded when the cursor leaves.
  const hidden = new Map([[items[1].id, true]])
  assert.deepEqual(flattenOutlineRows(items, 0, [], folded(local, hidden)).map((row) => row.name), ['Stock', 'importCsv'])
  assert.deepEqual(flattenOutlineRows(items, 0, [], folded('', hidden)).map((row) => row.name), ['Stock', 'importCsv'])
  // Show holds with the cursor elsewhere.
  const shown = new Map([[items[1].id, false]])
  assert.deepEqual(flattenOutlineRows(items, 0, [], folded('', shown)).map((row) => row.name), ['Stock', 'importCsv', 'sku', 'qty'])
})
