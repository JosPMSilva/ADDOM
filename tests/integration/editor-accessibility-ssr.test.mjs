import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let FileTree = null
let OutlinePanel = null
let EditorOutlineHeader = null

before(async () => {
  const [fileTreeMod, diagnosticsMod, outlineHeaderMod] = await Promise.all([
    ssrLoadRendererModule('/components/editor/EditorFileTree.jsx'),
    ssrLoadRendererModule('/components/editor/EditorDiagnosticsPanels.jsx'),
    ssrLoadRendererModule('/components/editor/EditorOutlineHeader.jsx'),
  ])
  FileTree = fileTreeMod?.FileTree || null
  OutlinePanel = diagnosticsMod?.OutlinePanel || null
  EditorOutlineHeader = outlineHeaderMod?.default || null
})

after(async () => {
  await closeViteSsrLoader()
})

test('FileTree exposes tree semantics, labeled header actions, and a full-row active highlight', () => {
  assert.equal(typeof FileTree, 'function')

  const html = renderToStaticMarkup(React.createElement(FileTree, {
    tree: [
      { name: 'build-electron.log', path: 'build-electron.log', type: 'file', isText: true, ext: '.log' },
    ],
    loading: false,
    projectFolder: 'C:/workspace/addom',
    activeFilePath: 'build-electron.log',
    onOpenFile: () => {},
    onOpenProjectFolder: () => {},
    onRefresh: () => {},
  }))

  assert.match(html, /role="tree"/)
  assert.match(html, /aria-label="Open project folder"/)
  assert.match(html, /aria-label="Refresh file tree"/)
  assert.match(html, /title="C:\/workspace\/addom"/)
  assert.match(html, /aria-label="Project folder: C:\/workspace\/addom"/)
  // The header shows the project folder name; the full path stays in the tooltip and label.
  assert.match(html, /data-ui="editor-file-tree-project-name"[^>]*><span aria-hidden="true" class="min-w-0 truncate">addom<\/span>/)
  assert.doesNotMatch(html, />C:\/workspace\/<\/span>/)
  // The open file fills its whole row, like the selected thread in the sidebar.
  assert.match(html, /aria-selected="true"[^>]*class="[^"]*bg-surface-panel text-text-primary/)
  assert.doesNotMatch(html, /border-l-2 border-accent|border-r-2 border-accent/)
  assert.doesNotMatch(html, /font-mono text-\[11px\]">build-electron\.log/)
})

test('FileTree puts the project browser actions in its one header row', () => {
  const html = renderToStaticMarkup(React.createElement(FileTree, {
    tree: [],
    loading: false,
    projectFolder: 'C:/workspace/addom',
    headerActions: React.createElement('button', { type: 'button', 'aria-label': 'New file' }),
    onOpenFile: () => {},
  }))
  assert.match(html, /h-panel-header[^"]*border-b[^>]*>.*aria-label="New file"/)
  assert.doesNotMatch(html, /aria-label="Open project folder"/)
  assert.doesNotMatch(html, /aria-label="Refresh file tree"/)
})

test('OutlinePanel explains missing symbols and shows setup hints, without a filter', () => {
  assert.equal(typeof OutlinePanel, 'function')

  const html = renderToStaticMarkup(React.createElement(OutlinePanel, {
    filePath: 'src/example.ts',
    outline: {
      supported: true,
      available: false,
      loading: false,
      reason: 'service_unavailable',
      message: 'RAW ENGLISH SHOULD NOT LEAK',
      items: [],
    },
    setupHints: [{
      id: 'workspace::formatting::clang-format::clang_format_not_installed',
      actionLabel: 'Format',
      capabilityKey: 'formatting',
      providerId: 'clang-format',
      providerLabel: 'clang-format',
      reason: 'clang_format_not_installed',
      message: 'RAW ENGLISH SHOULD NOT LEAK',
    }],
    onSelectSymbol: () => {},
    onDismissSetupHint: () => {},
  }))

  assert.doesNotMatch(html, /Filter symbols/)
  assert.match(html, />Setup<\/p>/)
  assert.match(html, />clang-format<\/span>/)
  assert.match(html, /title="Dismiss format setup hint"/)
  assert.match(html, /Symbols are unavailable because the editor service is not ready\./)
  assert.match(html, /clang-format was not found in this project or on PATH\./)
  assert.doesNotMatch(html, /RAW ENGLISH SHOULD NOT LEAK/)
})

test('the outline header shows the count and a filter button, or the labeled filter box', () => {
  const render = (props) => renderToStaticMarkup(React.createElement(EditorOutlineHeader, { title: 'Outline', symbolCount: 28, ...props }))

  const closed = render()
  assert.match(closed, />Outline<\/p>/)
  assert.match(closed, /title="Symbols: 28">28<\/span>/)
  assert.match(closed, /<button[^>]*aria-label="Filter symbols"/)
  assert.doesNotMatch(closed, /<input/)

  const open = render({ filterOpen: true, filter: 'parse' })
  assert.match(open, /<label[^>]*for="editor-outline-filter-input"[^>]*>Filter symbols<\/label>/)
  assert.match(open, /<input[^>]*id="editor-outline-filter-input"[^>]*value="parse"/)
  assert.match(open, /<button[^>]*aria-label="Close filter"/)
})

test('an outline row keeps its kind and export mark for screen readers and the tooltip', () => {
  const html = renderToStaticMarkup(React.createElement(OutlinePanel, {
    outline: {
      supported: true,
      available: true,
      items: [{ id: 'a', name: 'parse', kind: 'function', modifiers: ['export'], startLineNumber: 12, startColumn: 1 }],
    },
  }))
  assert.match(html, /title="parse\nFunction, export - L12:C1"/)
  assert.match(html, />parse<\/span><span class="sr-only">Function, export<\/span><span[^>]*>12<\/span>/)
})

test('the outline count matches the rows in the list, without folded symbols', () => {
  const html = renderToStaticMarkup(React.createElement(OutlinePanel, {
    outline: {
      supported: true,
      available: true,
      items: [{ id: 'a', name: 'parse', kind: 'function', startLineNumber: 1, children: [{ id: 'b', name: 'inner', kind: 'const', startLineNumber: 2 }] }],
    },
  }))
  assert.match(html, /title="Symbols: 1"/)
  assert.doesNotMatch(html, />inner</)
})

test('FileTree shows a quiet note for entries a wide folder did not list', () => {
  const html = renderToStaticMarkup(React.createElement(FileTree, {
    tree: [
      { name: 'a.txt', path: 'a.txt', type: 'file', isText: true, ext: '.txt' },
      { name: '', path: '\u0000omitted', type: 'omitted', omittedCount: 1234 },
    ],
    loading: false,
    projectFolder: 'C:/workspace/addom',
    activeFilePath: '',
    onOpenFile: () => {},
    onOpenProjectFolder: () => {},
    onRefresh: () => {},
  }))
  assert.match(html, /data-ui="editor-file-tree-omitted">More items not shown: 1,?234</)
  assert.equal((html.match(/role="treeitem"/g) || []).length, 1)
})
