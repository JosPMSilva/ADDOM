import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

after(closeViteSsrLoader)

test('choice dialogs preserve literal commands separately from prose', async () => {
  const { default: store, requestAppChoice } = await ssrLoadRendererModule('/store/useAppStore.js')
  const { default: Dialog } = await ssrLoadRendererModule('/components/ui/AppDecisionDialog.jsx')
  const command = 'node -e "const f = () => 1;\nconsole.log(f())"'
  const detailSections = [{ heading: 'Running commands', items: [command] }]
  const pending = requestAppChoice({ message: 'Stop these jobs?', detailSections, choices: [{ value: 'cancel', label: 'Cancel' }] })
  try {
    const dialog = store.getState().confirmDialog
    assert.deepEqual(dialog.detailSections, detailSections)
    const html = renderToStaticMarkup(React.createElement(Dialog, { dialog }))
    assert.match(html, /data-ui="app-decision-command-list"/)
    assert.match(html, /font-mono/)
    assert.match(html, /font-variant-ligatures:none/)
    assert.match(html, /const f = \(\) =&gt; 1;\nconsole.log/)
    assert.doesNotMatch(html, /⇒/)
  } finally {
    store.getState().clearConfirmDialog()
    assert.equal(await pending, 'cancel')
  }
})

test('a job named by its reason keeps its command under it, and three choices share one row with the safe one apart on the right', async () => {
  const { default: store, requestAppChoice } = await ssrLoadRendererModule('/store/useAppStore.js')
  const { default: Dialog } = await ssrLoadRendererModule('/components/ui/AppDecisionDialog.jsx')
  const item = { text: 'Watch the tests', plain: true, command: 'npm run test:watch' }
  const note = { text: '2 more in 1 other thread. See them all in the Commands panel.', plain: true, note: true }
  const pending = requestAppChoice({ message: 'Stop these jobs?', detailSections: [
    { heading: 'Fix the login · shop', group: true, items: [item] }, { items: [note] },
  ], choices: [
    { value: 'cancel', label: 'Cancel' }, { value: 'leave', label: 'Leave running and quit' }, { value: 'stop', label: 'Stop all and quit' },
  ] })
  try {
    const dialog = store.getState().confirmDialog
    assert.deepEqual(dialog.detailSections, [
      { heading: 'Fix the login · shop', group: true, items: [item] }, { heading: '', items: [note] },
    ])
    const html = renderToStaticMarkup(React.createElement(Dialog, { dialog }))
    assert.match(html, /<li[^>]*>Watch the tests<span[^>]*font-mono[^>]*>npm run test:watch<\/span><\/li>/)
    assert.match(html, /<p class="[^"]*font-semibold[^"]*">Fix the login · shop<\/p>/)
    assert.match(html, /<li class="[^"]*italic[^"]*">2 more in 1 other thread\. See them all in the Commands panel\.<\/li>/)
    assert.match(html, /justify-between[^"]*"><div class="flex flex-wrap items-center/)
    assert.match(html, /<button[^>]*rounded-full[^>]*>Stop all and quit<\/button>/)
    const labels = [...html.matchAll(/<button[^>]*>([^<]+)<\/button>/g)].map((match) => match[1])
    assert.deepEqual(labels, ['Leave running and quit', 'Stop all and quit', 'Cancel'])
    assert.match(html, /<button[^>]*autofocus=""[^>]*>Cancel<\/button>/i)
  } finally {
    store.getState().clearConfirmDialog()
    assert.equal(await pending, 'cancel')
  }
})

test('a collapsed agent step exposes the actual saved-role route', async () => {
  const { default: Group } = await ssrLoadRendererModule('/components/agents/AgentStreamReferenceGroup.jsx')
  const html = renderToStaticMarkup(React.createElement(Group, { item: { id: 'route-fixture', references: [{
    key: 'run:helper', runId: 'run', nodeId: 'helper', label: 'Codebase Explorer',
    status: 'completed', providerId: 'ollama', modelId: 'gemma4:26b',
  }] } }))
  assert.match(html, /data-collapsed="true"/)
  const header = html.split('</button>')[0]
  assert.match(header, /data-ui="agent-stream-group-route"/)
  assert.match(header, /Ollama.*gemma4:26b/)
  // The closed group names who it holds, before the route.
  assert.match(header, /data-ui="agent-stream-group-names"[^>]*>Codebase Explorer<.*agent-stream-group-route/)
})

test('a collapsed agent step keeps the subagents its agents started', async () => {
  const { default: Group } = await ssrLoadRendererModule('/components/agents/AgentStreamReferenceGroup.jsx')
  const render = (descendantCount) => renderToStaticMarkup(React.createElement(Group, { item: { id: 'sub-fixture', references: [{
    key: 'run:coord', runId: 'run', nodeId: 'coord', label: 'Coordinator Agent',
    status: 'completed', providerId: 'ollama', modelId: 'gemma4:26b', descendantAgents: descendantCount,
  }] } })).split('</button>')[0]
  assert.match(render(2), /data-ui="agent-stream-group-names"[^>]*>Coordinator Agent<.*data-ui="agent-stream-group-subagents"[^>]*>2 subagents</)
  assert.doesNotMatch(render(0), /agent-stream-group-subagents/)
})

test('successful agent tool status stays available without duplicate visible text', async () => {
  const { default: Row } = await ssrLoadRendererModule('/components/chat/ExecutionEvidenceDisclosure.jsx')
  const html = renderToStaticMarkup(React.createElement(Row, { item: {
    id: 'agent-step', toolKind: 'agent', label: 'Executou agente', statusMark: '✓',
    accessibleStatus: 'Concluído com sucesso', expandable: false,
  } }))
  assert.match(html, /data-status-mark="✓"[^>]*aria-hidden="true"><svg[^>]*data-icon="check"/)
  assert.match(html, /class="sr-only">Concluído com sucesso/)
  assert.doesNotMatch(html.replace(/<span class="sr-only">[^<]*<\/span>/g, ''), /Concluído com sucesso/)
})

test('command identities render literally in monospace without ligatures', async () => {
  const { default: Row } = await ssrLoadRendererModule('/components/chat/ExecutionEvidenceDisclosure.jsx')
  const html = renderToStaticMarkup(React.createElement(Row, { item: {
    id: 'command-fixture', toolKind: 'command', verb: 'Ran', identity: 'node -e "setTimeout(() => {}, 400000)"',
  } }))
  assert.match(html, /chat-typo-exec-row-identity[^"]*font-mono/)
  assert.match(html, /font-variant-ligatures:none/)
  assert.match(html, /() =&gt;/)
})

test('collapsed command summaries disable both standard and contextual ligatures', async () => {
  const { default: Header } = await ssrLoadRendererModule('/components/chat/LiveExecutionStreamHeader.jsx')
  const html = renderToStaticMarkup(React.createElement(Header, {
    t: (key, options) => options.defaultValue, turn: {}, collapsedSummary: 'Ran node -e "() => 1"', expanded: false,
  }))
  const summary = html.match(/<span[^>]*data-ui="execution-collapsed-summary"[^>]*>/)?.[0] || ''
  assert.match(summary, /font-variant-ligatures:none/)
  assert.match(summary, /font-feature-settings:.*liga.*0.*calt.*0/)
  assert.match(html, /() =&gt; 1/)
  // The summary takes only the room the status leaves (zero basis), so the status keeps its width.
  assert.match(summary, /class="[^"]*\bflex-1\b[^"]*\bbasis-0\b/)

  // On a quiet settled line with a collapsed summary, status keeps shrink-0 so overflow clips only the summary.
  const quietHtml = renderToStaticMarkup(React.createElement(Header, {
    t: (key, options) => options.defaultValue,
    turn: { createdAt: 1000, completedAt: 2000 },
    statusLabel: 'Completed with errors',
    collapsedSummary: 'Read 3 files · Context compacted',
    expanded: false,
    quiet: true,
  }))
  assert.match(quietHtml, /title="Completed with errors"[^>]*class="[^"]*\bshrink-0\b/)
  assert.match(quietHtml, /data-ui="execution-collapsed-summary"[^>]*title="Read 3 files · Context compacted"/)
})
