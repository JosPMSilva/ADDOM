import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let ProblemsPanel, OutlinePanel, EditorTabBar, syncLocale
before(async () => {
  const panels = await ssrLoadRendererModule('/components/editor/EditorDiagnosticsPanels.jsx')
  ProblemsPanel = panels.ProblemsPanel; OutlinePanel = panels.OutlinePanel
  EditorTabBar = (await ssrLoadRendererModule('/components/editor/EditorTabBar.jsx')).default
  const i18n = await ssrLoadRendererModule('/i18n/init.mjs')
  await i18n.initializeRendererI18n({ uiLocale: 'en' })
  syncLocale = i18n.syncRendererUiLocale
})
after(closeViteSsrLoader)

test('Polish diagnostic panels and tab totals retain counts without English suffixes', async () => {
  await syncLocale('pl')
  const problems = [{ id: 'error', severity: 8, message: 'Fixture error' }, { id: 'warning', severity: 4, message: 'Fixture warning' }, { id: 'info', severity: 1, message: 'Fixture info' }]
  const html = renderToStaticMarkup(React.createElement(ProblemsPanel, { filePath: 'fixture.js', problems, collapsed: false }))
  // The panel counts by its filters; the "Errors: n" counts are in the status bar that opens it.
  assert.match(html, />Błędy 1</)
  assert.match(html, />Ostrzeżenia 1</)
  const tabs = renderToStaticMarkup(React.createElement(EditorTabBar, { tabs: [{ id: 'fixture', label: 'fixture.js' }], activeTab: 'fixture', problemsByTab: { fixture: problems } }))
  assert.match(tabs, /title="Problemy: 3 \(Błędy: 1, Ostrzeżenia: 1, Informacje: 1\)"/)
  const outline = renderToStaticMarkup(React.createElement(OutlinePanel, { outline: { available: true, supported: true, items: [{ id: 'symbol', name: 'fixture', kindLabel: 'Function' }] } }))
  assert.match(outline, /Symbole: 1/)
  assert.doesNotMatch(outline, /symbolss|symbol1|\{\{/)
})

test('outline symbol kinds are shown in the interface language', async () => {
  await syncLocale('pt-BR')
  // Both outline providers send English kind labels next to the kind id.
  const items = [
    { id: 'a', name: 'start', kind: 'function', kindLabel: 'Function', startLineNumber: 1 },
    { id: 'b', name: 'PORT', kind: 'const', kindLabel: 'Const', startLineNumber: 2 },
    { id: 'c', name: 'Server', kind: 'class', kindLabel: 'Class', startLineNumber: 3 },
    { id: 'd', name: 'lib', kind: 'alias', kindLabel: 'Alias', startLineNumber: 4 },
    { id: 'e', name: 'odd', kind: 'label', kindLabel: 'Label', startLineNumber: 5 },
  ]
  const html = renderToStaticMarkup(React.createElement(OutlinePanel, { outline: { available: true, supported: true, items } }))
  for (const label of ['Função', 'Constante', 'Classe', 'Importação', 'Símbolo']) assert.match(html, new RegExp(`>${label}<`))
  assert.doesNotMatch(html, />(Function|Const|Class|Import|Symbol|Alias|Label)</)
  await syncLocale('en')
  const english = renderToStaticMarkup(React.createElement(OutlinePanel, { outline: { available: true, supported: true, items } }))
  for (const label of ['Function', 'Const', 'Class', 'Import', 'Symbol']) assert.match(english, new RegExp(`>${label}<`))
})
