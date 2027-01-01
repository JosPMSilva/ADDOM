import test from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createFileWriteInputReader } from '../../src/main/api-clients/file-write-input.mjs'
import { createStreamEventCollector } from '../../src/main/api-clients/ai-provider-adapter-stream-helpers.mjs'
import { createOpenAIResponsesWebSocketResponseState } from '../../src/main/api-clients/experimental/openai-websocket/openai-websocket-response-state.mjs'
import { createFileWriteProgress, registerFileWriteProgress } from '../../src/main/chat/file-write-progress.mjs'
import { insertAgentReferenceGroups } from '../../src/renderer/store/agents/agent-stream-references.mjs'
import { isDrawing, isOnlyDrawing, streamProgressKey, streamShowsActivity, writingFileItem } from '../../src/renderer/components/chat/turn-live-activity.mjs'
import { ssrLoadRendererModule, closeViteSsrLoader } from '../helpers/vite-ssr-loader.mjs'

test.after(closeViteSsrLoader)

function read(calls) {
  const seen = []
  const reader = createFileWriteInputReader((file) => seen.push(file))
  for (const [name, args, size = 7] of calls) {
    const id = `call-${name}-${seen.length}`
    reader.start(id, name)
    for (let index = 0; index < args.length; index += size) reader.delta(id, args.slice(index, index + size))
  }
  return seen
}

test('a file is named as soon as its path has streamed, whatever the content holds', () => {
  const args = JSON.stringify({ path: 'src/a "b".html', content: 'x "path": "other.js" *** Add File: no.js\n'.repeat(50) })
  assert.deepEqual(read([['write_file', args]]), [
    { toolKind: 'file_write', path: '' }, { toolKind: 'file_write', path: 'src/a "b".html' },
  ])
  assert.deepEqual(read([['edit_file', JSON.stringify({ old_text: '"path": "no.js"', path: 'src\\app.js', new_text: '' })]]).at(-1),
    { toolKind: 'file_edit', path: 'src\\app.js' })
})

test('a patch names the file it has reached, and another kind of call ends the naming', () => {
  const patch = JSON.stringify({ patch: `*** Begin Patch\n*** Update File: src/a.js\n@@\n-old\n+${'new '.repeat(600)}\n*** Add File: src/b.js\n+x\n*** End Patch` })
  assert.deepEqual(read([['apply_patch', patch], ['run_command', '{"command":"x"}']]), [
    { toolKind: 'file_edit', path: '' }, { toolKind: 'file_edit', path: 'src/a.js' }, { toolKind: 'file_write', path: 'src/b.js' }, null,
  ])
  assert.deepEqual(read([['read_file', '{"path":"a.js"}']]), [])
  assert.deepEqual(read([['plan_document_write', '{"expected_revision":0,"content":"# Plan"}']]), [{ toolKind: 'plan', path: '' }])
})

test('both kinds of provider connection report the file being written', () => {
  const sdk = [], socket = []
  const collector = createStreamEventCollector({ onFileWrite: (file) => sdk.push(file?.path) })
  collector.handleChunk({ type: 'tool-input-start', id: 'c1', toolName: 'write_file' })
  collector.handleChunk({ type: 'tool-input-delta', id: 'c1', delta: '{"path":"a.html","content":"' })
  const state = createOpenAIResponsesWebSocketResponseState({ onFileWrite: (file) => socket.push(file?.path) })
  state.handleEvent({ type: 'response.output_item.added', item: { type: 'function_call', id: 'i1', call_id: 'c1', name: 'write_file', arguments: '' } })
  state.handleEvent({ type: 'response.function_call_arguments.delta', item_id: 'i1', delta: '{"path":"a.html","content":"' })
  assert.deepEqual(sdk, ['', 'a.html'])
  assert.deepEqual(socket, ['', 'a.html'])
})

test('the windows are told once that the writing ended', () => {
  const sent = []
  registerFileWriteProgress((channel, payload) => sent.push([channel, payload.nodeId, payload.file]))
  try {
    const progress = createFileWriteProgress({ runId: 'r', nodeId: 'n' })
    progress.ended()
    progress.report({ toolKind: 'file_write', path: 'a.html' })
    progress.ended()
    progress.ended()
  } finally { registerFileWriteProgress(null) }
  assert.deepEqual(sent, [
    ['chat:file-write-progress', 'n', { toolKind: 'file_write', path: 'a.html' }],
    ['chat:file-write-progress', 'n', null],
  ])
})

const agent = (nodeId, label, status, extra = {}) => ({ key: nodeId, runId: 'run', nodeId, label, status, task: `Task of ${label}`, ...extra })
const visible = (html) => html.replace(/ (?:aria-label|title)="[^"]*"/g, '')

test('one agent is one row: its task moves while it works, then how it ended', async () => {
  const { default: Group } = await ssrLoadRendererModule('/components/agents/AgentStreamReferenceGroup.jsx')
  const render = (references) => visible(renderToStaticMarkup(React.createElement(Group, { item: { id: 'agents:g', references } })))
  const running = render([agent('a', 'Waiter', 'running', { startedAt: Date.now() - 12_000 })])
  assert.doesNotMatch(running, /aria-expanded/)
  assert.match(running, /addom-shimmer-text-quiet">Task of Waiter</)
  const done = render([agent('a', 'Waiter', 'completed', { preview: 'It waited.' })])
  assert.match(done, /data-ui="agent-stream-reference-line"[^>]*>Done</)
  assert.doesNotMatch(done, /It waited|Task of|elapsed|shimmer/)
  assert.match(render([agent('a', 'Waiter', 'failed', { preview: 'No network' })]), />Failed: No network</)
  assert.match(render([agent('a', 'Waiter', 'cut_off', { cutOffReason: 'max_duration' })]), />Stopped at its time limit\.</)
  assert.match(render([agent('a', 'Waiter', 'approval_required')]), /text-warning">Needs approval</)
  assert.match(render([agent('a', 'Waiter', 'running'), agent('b', 'Reader', 'running')]), /aria-expanded="true".*Agents · 2/)
})

test('the agents’ rows stand in for the wait on them and the bare title before it', () => {
  const wait = (id, state, extra = {}) => ({ id, kind: 'tool', toolKind: 'agent_wait', state, ...extra })
  const thought = (id, label) => ({ id, kind: 'reasoning', label })
  const references = [agent('a', 'Waiter', 'running')]
  const ids = (items) => insertAgentReferenceGroups(items, references, { standIn: true }).map((item) => item.id)
  assert.deepEqual(ids([thought('t1', '**Waiting for direction**'), wait('w1', 'active')]), ['agents:trailing'])
  assert.deepEqual(ids([thought('t1', '**Checking**\n\nThe agent may need a hint.'), wait('w1', 'succeeded')]), ['t1', 'agents:trailing'])
  assert.deepEqual(ids([wait('w1', 'failed'), wait('w2', 'succeeded', { agentName: 'Earlier helper' })]), ['w1', 'w2', 'agents:trailing'])
})

test('a row at work, a thought being written and a moving agent count as activity', () => {
  const tool = (state, extra = {}) => ({ id: 'x', kind: 'tool', state, ...extra })
  assert.equal(streamShowsActivity([tool('active')]), true)
  assert.equal(streamShowsActivity([{ kind: 'cluster', items: [tool('active')] }]), true)
  assert.equal(streamShowsActivity([tool('active', { awaitingApproval: true })]), false)
  assert.equal(streamShowsActivity([tool('succeeded')]), false)
  assert.equal(streamShowsActivity([{ kind: 'agents', references: [agent('a', 'A', 'running')] }, tool('succeeded')]), true)
  assert.equal(streamShowsActivity([{ kind: 'agents', references: [agent('a', 'A', 'queued')] }]), false)
  assert.equal(streamShowsActivity([tool('succeeded'), { id: 'r', kind: 'reasoning', label: 'a' }]), true)
  assert.notEqual(streamProgressKey([{ id: 'c', label: 'Hel' }]), streamProgressKey([{ id: 'c', label: 'Hello' }]))
})

test('a file being written is a moving step row that joins the steps before it', async () => {
  const { default: Stream } = await ssrLoadRendererModule('/components/chat/CanonicalExecutionStream.jsx')
  const render = (items) => renderToStaticMarkup(React.createElement(Stream, { live: true, collapseReasoning: true, items }))
  const writing = writingFileItem({ toolKind: 'file_write', path: 'src/moon.js' })
  assert.equal(streamShowsActivity([writing]), true)
  assert.match(render([writing]), /addom-shimmer-text-quiet[^>]*>.*Writing.*moon\.js/)
  const done = (id) => ({ id, kind: 'tool', toolKind: 'file_read', state: 'succeeded', statusMark: '✓', label: `Read ${id}`, verb: 'Read', identity: id })
  const html = render([done('a.js'), done('b.js'), writing])
  assert.match(html, /data-ui="execution-group"/)
  assert.match(html, /moon\.js/)
})

test('the newest step of a live turn has the turn\'s time, and no line repeats it', async () => {
  const { default: Block } = await ssrLoadRendererModule('/components/chat/LiveExecutionStreamBlock.jsx')
  const show = (turn, props = {}) => renderToStaticMarkup(React.createElement(Block, { isLiveTurn: true, turn: {
    turnId: 'live', threadId: 't', status: 'active', createdAt: Date.now() - 12_000, sessionsById: {}, reasoningById: {}, ...turn,
  }, ...props }))
  const times = (html) => (html.match(/>\d+\s?s</g) || []).length
  const step = (id, state) => ({ id, stepId: id, toolName: 'run_command', toolKind: 'command', inputDetail: `npm ${id}`, state, startedAt: Date.now() - 9_000 })

  const running = show({ itemOrder: ['tool:s1'], sessionsById: { s1: step('s1', 'active') } })
  assert.match(running, /npm s1<.*data-ui="live-turn-tail".*header-elapsed[^>]*>12\s?s</)
  assert.doesNotMatch(running, /Working…|live-execution-header-shell/)
  assert.equal(times(running), 1)

  // Several steps: the newest row has the time, whichever row that is.
  const several = show({ itemOrder: ['tool:s1', 'tool:s2', 'tool:s3'], sessionsById: { s1: step('s1', 'succeeded'), s2: step('s2', 'succeeded'), s3: step('s3', 'active') } })
  assert.equal((several.match(/live-turn-tail/g) || []).length, 1)
  assert.ok(several.indexOf('live-turn-tail') > several.indexOf('execution-group'))

  // A finished step keeps the time. The words below it do not take it.
  const words = { w: { id: 'w', role: 'commentary', detail: 'The tide is high.' } }
  const finished = { s1: step('s1', 'succeeded') }
  const between = show({ itemOrder: ['tool:s1'], sessionsById: finished })
  const answering = show({ itemOrder: ['tool:s1', 'reasoning:w'], sessionsById: finished, reasoningById: words })
  assert.match(between, /data-live-row="true"/)
  assert.ok(answering.indexOf('live-turn-tail') < answering.indexOf('The tide is high.'))
  for (const html of [between, answering]) {
    assert.match(html, /live-turn-tail/)
    assert.doesNotMatch(html, /Working…|live-execution-header-shell/)
    assert.equal(times(html), 1)
  }

  // Without a step there is no row for the time, so a line says the turn goes on.
  const wordsOnly = show({ itemOrder: ['reasoning:w'], reasoningById: words })
  assert.match(wordsOnly, /live-execution-header-shell.*>Working…<.*header-elapsed[^>]*>12\s?s</)
  assert.equal(times(wordsOnly), 1)

  // A chart being written has its own line, so that one has the time.
  const drawing = show({ itemOrder: ['reasoning:w'], reasoningById: { w: { id: 'w', role: 'commentary', detail: 'Here:\n\n```addom-chart\n{"type":"line",' } } })
  assert.doesNotMatch(drawing, /Working…/)
  assert.equal((drawing.match(/live-turn-tail/g) || []).length, 1)
})

test('a finished chart or mockup is drawn while the rest of its answer is still written', async () => {
  const { default: Answer } = await ssrLoadRendererModule('/components/chat/final-document/FinalAnswerDocument.jsx')
  const { LiveTailContext } = await ssrLoadRendererModule('/components/chat/live-tail-context.mjs')
  const count = (text) => {
    const html = renderToStaticMarkup(React.createElement(LiveTailContext.Provider, { value: React.createElement('i', { 'data-clock': true }) },
      React.createElement(Answer, { text, messageId: 'm', isStreaming: true })))
    return ['data-chat-render="(?:mockup|chart)"', 'data-ui="answer-drawing"', 'data-clock'].map((part) => (html.match(new RegExp(part, 'g')) || []).length)
  }
  const mockup = '```addom-mockup\n<div>\n  <p>Tide</p>\n</div>\n```'
  const chart = '```addom-chart\n{"type":"bar","title":"Tide","x":["A","B"],"series":[{"name":"S","values":[1,2]}]}\n```'
  const note = 'High water[^1].\n\n[^1]: From the almanac.\n\n'
  assert.deepEqual(count(mockup), [1, 0, 0], 'its closing fence is the last thing written')
  assert.deepEqual(count(`${note}${mockup}\n\nMore wo`), [1, 0, 0], 'footnotes join the answer into one part')
  assert.deepEqual(count(`${note}${chart}\n\n${mockup.slice(0, -4)}`), [1, 1, 1], 'only the one being written has a line, and the time')
  assert.deepEqual(count(`${note}${mockup}\n\n\`\`\`addom-mockup\n<div>\n  <p>Moon</p>\n</div>`), [1, 1, 1], 'also when both end alike')
  assert.deepEqual(count('- One:\n\n  ```addom-mockup\n  <div>\n    <p>Ti'), [0, 1, 1], 'indented in a list')
})

test('a chart or mockup counts as being drawn until its fence closes', () => {
  assert.equal(isDrawing('Text only'), false)
  assert.equal(isDrawing('A\n```addom-chart\n{'), true)
  assert.equal(isDrawing('A\n~~~~addom-mockup\n<p>```</p>\n~~~'), true, 'a shorter fence does not close it')
  assert.equal(isDrawing('A\n```addom-chart\n{}\n```\nAfter'), false)
  assert.equal(isOnlyDrawing('\n```addom-mockup\n<p>'), true)
  assert.equal(isOnlyDrawing('A\n```addom-mockup\n<p>'), false)
  assert.equal(isOnlyDrawing('```addom-chart\n{}\n```\n```addom-mockup\n<p>'), false)
  assert.equal(isDrawing('About `addom-chart`:\n```js\nlet a'), false)
})
