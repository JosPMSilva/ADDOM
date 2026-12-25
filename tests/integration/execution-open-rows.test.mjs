import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { ssrLoadRendererModule, closeViteSsrLoader } from '../helpers/vite-ssr-loader.mjs'
import { extractRunCommandMeta } from '../../src/main/chat/tool-event-mapper.mjs'

after(closeViteSsrLoader)

const commandItem = {
  id: 'cmd', kind: 'tool', toolKind: 'command', expandable: true, verb: 'Ran', identity: 'node -e "x=>1"', state: 'succeeded', statusMark: '✓',
  evidenceSections: [{ key: 'command', value: 'node -e "x=>1"' }, { key: 'output:o', value: 'ok', stream: 'stdout' }],
}

test('a row the reader opened opens again after the turn regroups it', async () => {
  const { ExecutionOpenRowsContext, useExecutionGroupOpen } = await ssrLoadRendererModule('/components/chat/execution-open-rows.mjs')
  const { default: Disclosure } = await ssrLoadRendererModule('/components/chat/ExecutionEvidenceDisclosure.jsx')
  const withOpen = (ids, element) => renderToStaticMarkup(React.createElement(ExecutionOpenRowsContext.Provider, { value: new Set(ids) }, element))
  // The remounted row reads its open state from the stream's set, so its card is back.
  assert.match(withOpen(['cmd'], React.createElement(Disclosure, { item: commandItem })), /aria-expanded="true"[\s\S]*data-ui="command-evidence-card"/)
  assert.doesNotMatch(withOpen([], React.createElement(Disclosure, { item: commandItem })), /command-evidence-card/)
  // The group that now holds the open row starts open.
  function Probe({ items }) {
    const [open] = useExecutionGroupOpen(items)
    return React.createElement('span', null, open ? 'open' : 'closed')
  }
  assert.match(withOpen(['cmd'], React.createElement(Probe, { items: [{ id: 'list' }, { id: 'cmd' }] })), />open</)
  assert.match(withOpen(['other'], React.createElement(Probe, { items: [{ id: 'list' }, { id: 'cmd' }] })), />closed</)
  // The stream owns one set for its lifetime; the live and settled layouts share it.
  const source = fs.readFileSync(new URL('../../src/renderer/components/chat/CanonicalExecutionStream.jsx', import.meta.url), 'utf8')
  assert.match(source, /<ExecutionOpenRowsContext\.Provider value=\{openRowsRef\.current\}>/)
  assert.match(source, /useExecutionGroupOpen\(group\.items\)/)
})

test('an open group keeps only the counts; the rows below name each step', async () => {
  const { formatToolClusterSummary } = await ssrLoadRendererModule('/components/chat/live-execution-stream-clusters.mjs')
  const tools = [
    { id: 'list', kind: 'tool', toolKind: 'file_list', verb: 'Listed', identity: 'folder', state: 'succeeded' },
    commandItem,
  ]
  assert.match(formatToolClusterSummary(tools), /node -e/)
  assert.doesNotMatch(formatToolClusterSummary(tools, { identities: false }), /node -e/)
  const { default: Stream } = await ssrLoadRendererModule('/components/chat/CanonicalExecutionStream.jsx')
  const source = fs.readFileSync(new URL('../../src/renderer/components/chat/CanonicalExecutionStream.jsx', import.meta.url), 'utf8')
  assert.ok(Stream)
  assert.match(source, /toolClusterSummaryPieces\(tools, \{ identities: !expanded \}\)/)
})

test('a group says apart how its steps ended, so a narrow row clips only what they did', async () => {
  const { toolClusterSummaryPieces } = await ssrLoadRendererModule('/components/chat/live-execution-stream-clusters.mjs')
  const step = (toolKind, state) => ({ id: `${toolKind}-${state}`, kind: 'tool', toolKind, state })
  assert.deepEqual(
    toolClusterSummaryPieces([step('file_read', 'succeeded'), step('search', 'succeeded'), step('command', 'failed')], { identities: false }),
    { done: 'Read 1 file, ran a search', outcome: ', 1 step failed' },
  )
  assert.equal(toolClusterSummaryPieces([step('file_read', 'succeeded')]).outcome, '')
  assert.equal(toolClusterSummaryPieces([step('command', 'failed'), step('command', 'failed')]).outcome, '')
})

test('row labels keep "=>" literal instead of a contextual arrow', async () => {
  const { default: Label } = await ssrLoadRendererModule('/components/chat/ExecutionToolRowLabel.jsx')
  for (const props of [{ verb: 'Listed a folder, ran node -e "x=>1"' }, { verb: 'Ran', identity: 'node -e "x=>1"', identityMono: true }]) {
    assert.match(renderToStaticMarkup(React.createElement(Label, props)), /^<span class="chat-typo-exec-row-label[^"]*\[font-variant-ligatures:none\]/)
  }
})

test('a successful foreground command records exit code 0; a missing code never reads as 0', async () => {
  assert.equal(extractRunCommandMeta('stdout:\nok', { command: 'node x.js' }, false).exitCode, 0)
  assert.equal(extractRunCommandMeta('Tool error: Command failed with exit code 2 (pwsh).', { command: 'x' }, true).exitCode, 2)
  // Timed out or stopped: no code to report.
  assert.equal(extractRunCommandMeta('Command timed out after 1000 ms (pwsh).', { command: 'x' }, true).exitCode, null)
  // A background start has not exited yet.
  assert.equal(extractRunCommandMeta('Started background job 1.', { command: 'x', background: true }, false).exitCode, null)
  const source = fs.readFileSync(new URL('../../src/renderer/store/chat/timeline-hydration-tool-result.mjs', import.meta.url), 'utf8')
  assert.match(source, /meta\.exitCode !== null && meta\.exitCode !== undefined && meta\.exitCode !== ''/)
})
