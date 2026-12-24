import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { configureDiagnostics } from '../../src/renderer/monaco-diagnostics-setup.mjs'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

test.after(closeViteSsrLoader)

test('bundled worker configuration uses current TypeScript and JSON namespaces', () => {
  const calls = []
  const defaults = (id) => ({
    setEagerModelSync: (value) => calls.push([id, 'sync', value]),
    setDiagnosticsOptions: (value) => calls.push([id, 'diagnostics', value]),
    setCompilerOptions: (value) => calls.push([id, 'compiler', value]),
  })
  configureDiagnostics({
    typescript: {
      ScriptTarget: { ES2022: 1 }, ModuleKind: { ESNext: 2 },
      ModuleResolutionKind: { NodeJs: 3 }, JsxEmit: { ReactJSX: 4 },
      javascriptDefaults: defaults('js'), typescriptDefaults: defaults('ts'),
    },
    json: { jsonDefaults: defaults('json') },
  })
  assert.equal(calls.length, 7)
  assert.equal(calls.find(([id, kind]) => id === 'js' && kind === 'compiler')[2].checkJs, true)
  assert.equal(calls.find(([id, kind]) => id === 'ts' && kind === 'diagnostics')[2].noSyntaxValidation, false)
  assert.deepEqual(calls.find(([id]) => id === 'json')[2], { validate: true, allowComments: true, enableSchemaRequest: false })
})

test('empty Problems panel keeps its status without redundant severity filters', async () => {
  const { ProblemsPanel } = await ssrLoadRendererModule('/components/editor/EditorDiagnosticsPanels.jsx')
  const empty = renderToStaticMarkup(React.createElement(ProblemsPanel, { filePath: 'math.js', problems: [], collapsed: false }))
  assert.match(empty, /No problems in this file/)
  assert.doesNotMatch(empty, /aria-pressed/)
  const populated = renderToStaticMarkup(React.createElement(ProblemsPanel, {
    filePath: 'math.js', collapsed: false,
    problems: [{ id: 'issue', severity: 8, source: 'syntax', message: 'Missing delimiter', startLineNumber: 1, startColumn: 1 }],
  }))
  assert.match(populated, /aria-pressed/)
  assert.match(populated, /Missing delimiter/)
})

test('a tab problem badge opens that tab and its Problems panel', () => {
  const tabBar = fs.readFileSync(path.resolve('src/renderer/components/editor/EditorTabBar.jsx'), 'utf8')
  const view = fs.readFileSync(path.resolve('src/renderer/components/editor/EditorPanelView.jsx'), 'utf8')
  assert.match(tabBar, /data-ui="editor-tab-problems-badge"\s*onClick=\{\(event\) => \{ event\.stopPropagation\(\); onActivate\(tab\.id\); onOpenProblems\?\.\(\) \}\}/)
  assert.match(view, /onOpenProblems=\{\(\) => setProblemsPanelCollapsed\(false\)\}/)
})
