import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { createRequestApprovalHandler } from '../../src/main/chat/approval-flow.mjs'
import { attachHelperToolApproval, closeHelperToolApproval, closeThreadHelperToolApprovals } from '../../src/main/chat/helper-tool-approval.mjs'
import { trackBackgroundHelperRun, untrackBackgroundHelperRun } from '../../src/main/chat/background-helper-runs.mjs'
import { resolveToolApprovalPromptDecision } from '../../src/main/chat/tool-approval-rules.mjs'
import { buildAgentMessages } from '../../src/main/moa/agent-runtime-helpers.mjs'
import { executeAgentToolCall, resolveAgentRuntimeTooling, withoutProviderWebTools } from '../../src/main/moa/agent-runtime-tooling.mjs'
import { resolveProviderToolSurface } from '../../src/main/chat/tool-surface-selection.mjs'

const projectFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-helper-fetch-'))
test.after(() => fs.rmSync(projectFolder, { recursive: true, force: true }))

const flush = () => new Promise((resolve) => setImmediate(resolve))

// A renderer stand-in: records approval cards and withdrawals, and answers on request.
function createRenderer() {
  const ipc = new EventEmitter()
  const sender = new EventEmitter()
  const requests = []
  const withdrawn = []
  const requestApprovalFn = createRequestApprovalHandler({
    recordDecisionFn: () => {}, // Renderer-only fixture; its thread IDs are not persisted chats.
    ipcMainRef: { on: (channel, fn) => ipc.on(channel, fn), removeListener: (channel, fn) => ipc.removeListener(channel, fn) },
    sendVersionedFn: (_sender, channel, payload) => {
      if (channel === 'tool:approval-request') requests.push(payload)
      if (channel === 'tool:approval-withdrawn') withdrawn.push(payload)
    },
    toVersionedChannelFn: (channel) => channel,
  })
  const answer = (request, decision, approvalMeta) => ipc.emit(request.responseChannel, { sender }, { decision, ...(approvalMeta ? { approvalMeta } : {}) })
  return { sender, requests, withdrawn, requestApprovalFn, answer }
}

function createTurn({ permissionMode = 'ask', requestApprovalFn } = {}) {
  const loop = { cancelled: false, abortController: new AbortController() }
  attachHelperToolApproval(loop, {
    sender: new EventEmitter(), wid: 1, settings: { permissionMode, commandSafety: {} },
    activeThreadId: 'thread-1', activeTurnId: 'turn-1', projectFolder,
    send: () => {}, persistTimelineEvent: () => {}, requestApprovalFn,
  })
  return loop
}

function attachRenderer(loop, renderer) {
  delete loop.requestHelperToolApproval
  attachHelperToolApproval(loop, {
    sender: renderer.sender, wid: 1, settings: { permissionMode: 'ask', commandSafety: {} },
    activeThreadId: 'thread-1', activeTurnId: 'turn-1', projectFolder,
    send: () => {}, persistTimelineEvent: () => {}, requestApprovalFn: renderer.requestApprovalFn,
  })
  return loop
}

const fetchCall = (url, id) => ({ id, name: 'fetch_page', input: { url } })
const helperRuntime = (loop) => ({ requestHelperToolApproval: loop.requestHelperToolApproval, stepId: 'turn-1:step:2', delegationId: 'delegation-1' })

test('a helper receives typed explicit-decision evidence, but auto-approval and timeout are not user decisions', async () => {
  const renderer = createRenderer(), loop = attachRenderer(createTurn(), renderer)
  const input = { toolName: 'fetch_page', toolInput: { url: 'https://example.com/denied' }, toolCallId: 'denied-call' }
  const pending = loop.requestHelperToolApproval(input)
  await flush()
  renderer.answer(renderer.requests[0], 'denied')
  const result = await pending
  assert.equal(result.recordedDecision.approvalId, renderer.requests[0].approvalId)
  assert.equal(result.recordedDecision.explicitUserDecision, true)
  assert.equal(result.recordedDecision.decision, 'denied')
  assert.equal(result.recordedDecision.scope, 'once')
  const auto = createTurn({ permissionMode: 'full_access' })
  assert.equal((await auto.requestHelperToolApproval(input)).recordedDecision, undefined)
  const timeout = createTurn({ requestApprovalFn: async () => ({ decision: 'denied', denyReason: 'timeout' }) })
  assert.equal((await timeout.requestHelperToolApproval(input)).recordedDecision, undefined)
})

// The evidence names the grant the user chose on the card, as the main chat's record does.
test('a helper\'s approval for the rest of the turn is recorded with that scope', async () => {
  const renderer = createRenderer(), loop = attachRenderer(createTurn(), renderer)
  const pending = loop.requestHelperToolApproval({ toolName: 'fetch_page', toolInput: { url: 'https://granted.example/a' }, toolCallId: 'granted-call' })
  await flush()
  renderer.answer(renderer.requests[0], 'approved', { grant: { scope: 'rest_of_turn' } })
  const result = await pending
  assert.equal(result.decision, 'approved')
  assert.equal(result.recordedDecision.scope, 'rest_of_turn')
})

test('helpers get fetch_page on every turn, so one conversation keeps one tool list, and refuse it without a live approval path', async () => {
  assert.equal('fetch_page' in resolveAgentRuntimeTooling({}, {}).agentTools, true)
  const loop = createTurn()
  assert.equal('fetch_page' in resolveAgentRuntimeTooling({}, helperRuntime(loop)).agentTools, true)

  const refused = await executeAgentToolCall({ toolCall: fetchCall('https://example.com/', 'call-1'), projectFolder, runtime: {} })
  assert.equal(refused.isToolError, true)
  assert.match(refused.result, /no active turn to ask/)

  const prompt = buildAgentMessages({ instruction: 'x', expected_output_format: 'text' }, { name: 'Scout' }, { toolNames: ['read_file', 'fetch_page'] })[0].content
  assert.match(prompt, /checked under the permission mode of the parent chat/)
  assert.match(prompt, /never start another agent to get around it/)
  assert.doesNotMatch(prompt, /the user approves each fetch/)
})

test('two parallel helpers: one card at a time, a denial stops the other helper and the root call', async () => {
  const renderer = createRenderer()
  const loop = attachRenderer(createTurn(), renderer)
  const first = executeAgentToolCall({ toolCall: fetchCall('https://example.com/a', 'call-a'), toolCallId: 'call-a', agentRole: 'Scout A', projectFolder, runtime: helperRuntime(loop) })
  const second = executeAgentToolCall({ toolCall: fetchCall('https://example.org/b', 'call-b'), toolCallId: 'call-b', agentRole: 'Scout B', projectFolder, runtime: helperRuntime(loop) })
  await flush()
  assert.equal(renderer.requests.length, 1)
  assert.equal(renderer.requests[0].toolName, 'fetch_page')
  assert.equal(renderer.requests[0].originLabel, 'helper Scout A')
  assert.equal(renderer.requests[0].originAgentRole, 'Scout A')
  assert.equal(renderer.requests[0].turnId, 'turn-1')

  renderer.answer(renderer.requests[0], 'denied')
  const [firstResult, secondResult] = await Promise.all([first, second])
  assert.equal(firstResult.isToolError, true)
  assert.match(firstResult.result, /not approved \(user_denied\)/)
  assert.equal(secondResult.isToolError, true)
  assert.match(secondResult.result, /Network action blocked for this turn/)
  assert.equal(renderer.requests.length, 1)
  assert.equal(loop.cancelled, false)

  const root = resolveToolApprovalPromptDecision({ toolName: 'fetch_page', projectFolder, permissionMode: 'ask',
    toolInput: { url: 'https://example.net/' }, networkApprovalState: loop })
  assert.equal(root.action, 'deny')
  assert.equal(root.denyReason, 'network_denied_for_turn')
})

test('Full access approves helper fetches without a card; private targets are refused without one', async () => {
  let prompts = 0
  const requestApprovalFn = async () => { prompts += 1; return { decision: 'approved' } }
  const full = createTurn({ permissionMode: 'full_access', requestApprovalFn })
  assert.equal((await full.requestHelperToolApproval({ toolName: 'fetch_page', toolInput: { url: 'https://example.com/' }, toolCallId: 'c1' })).decision, 'approved')

  const ask = createTurn({ requestApprovalFn })
  const local = await ask.requestHelperToolApproval({ toolName: 'fetch_page', toolInput: { url: 'http://127.0.0.1:8080/' }, toolCallId: 'c2' })
  assert.equal(local.decision, 'denied')
  assert.equal(prompts, 0)
  assert.notEqual(ask.networkDeniedForTurn, true)
})

test('interrupting one helper withdraws its card and leaves the parent turn running', async () => {
  const renderer = createRenderer()
  const loop = attachRenderer(createTurn(), renderer)
  const helper = new AbortController()
  const pending = loop.requestHelperToolApproval({ toolName: 'fetch_page', toolInput: { url: 'https://example.com/' }, toolCallId: 'c1', signal: helper.signal })
  await flush()
  assert.equal(renderer.requests.length, 1)
  helper.abort()
  assert.deepEqual(await pending, { decision: 'denied', denyReason: 'cancelled' })
  assert.deepEqual(renderer.withdrawn, [{ approvalId: renderer.requests[0].approvalId, threadId: 'thread-1' }])
  assert.equal(loop.cancelled, false)
  assert.equal(loop.abortController.signal.aborted, false)
  assert.notEqual(loop.networkDeniedForTurn, true)

  const next = loop.requestHelperToolApproval({ toolName: 'fetch_page', toolInput: { url: 'https://example.com/' }, toolCallId: 'c2' })
  await flush()
  assert.equal(renderer.requests.length, 2)
  renderer.answer(renderer.requests[1], 'approved')
  assert.equal((await next).decision, 'approved')
})

test('cancelling the parent turn ends waiting and queued helper approvals; a timeout does not deny the turn', async () => {
  const renderer = createRenderer()
  const loop = attachRenderer(createTurn(), renderer)
  const waiting = loop.requestHelperToolApproval({ toolName: 'fetch_page', toolInput: { url: 'https://example.com/' }, toolCallId: 'c1' })
  const queued = loop.requestHelperToolApproval({ toolName: 'fetch_page', toolInput: { url: 'https://example.org/' }, toolCallId: 'c2' })
  await flush()
  loop.abortController.abort()
  assert.equal((await waiting).denyReason, 'cancelled')
  assert.equal((await queued).denyReason, 'cancelled')
  assert.equal(renderer.requests.length, 1)

  let calls = 0
  const timedOut = createTurn({ requestApprovalFn: async () => { calls += 1; return { decision: 'denied', denyReason: 'timeout' } } })
  assert.equal((await timedOut.requestHelperToolApproval({ toolName: 'fetch_page', toolInput: { url: 'https://example.com/' }, toolCallId: 'c3' })).denyReason, 'timeout')
  assert.equal((await timedOut.requestHelperToolApproval({ toolName: 'fetch_page', toolInput: { url: 'https://example.com/' }, toolCallId: 'c4' })).denyReason, 'timeout')
  assert.equal(calls, 2)
  assert.notEqual(timedOut.networkDeniedForTurn, true)
})

test('a helper that outlives its turn cannot ask', async () => {
  let prompts = 0
  const loop = createTurn({ requestApprovalFn: async () => { prompts += 1; return { decision: 'approved' } } })
  closeHelperToolApproval(loop)
  const outcome = await executeAgentToolCall({ toolCall: fetchCall('https://example.com/', 'c1'), projectFolder, runtime: helperRuntime(loop) })
  assert.equal(outcome.isToolError, true)
  assert.match(outcome.result, /turn_ended/)
  assert.equal(prompts, 0)
})

test('helper approval events stay off the delegation step and the turn returns to the delegation', async () => {
  const sent = []
  const states = []
  const ipc = new EventEmitter()
  const sender = new EventEmitter()
  const requests = []
  const requestApprovalFn = createRequestApprovalHandler({
    recordDecisionFn: () => {},
    ipcMainRef: { on: (channel, fn) => ipc.on(channel, fn), removeListener: (channel, fn) => ipc.removeListener(channel, fn) },
    sendVersionedFn: (_sender, channel, payload) => { if (channel === 'tool:approval-request') requests.push(payload) },
    toVersionedChannelFn: (channel) => channel,
  })
  const loop = { cancelled: false, abortController: new AbortController() }
  attachHelperToolApproval(loop, {
    sender, wid: 1, settings: { permissionMode: 'ask', commandSafety: {} },
    activeThreadId: 'thread-1', activeTurnId: 'turn-1', projectFolder, requestApprovalFn,
    send: (channel, payload) => sent.push({ channel, payload }), persistTimelineEvent: () => {},
    sendTurnState: (state, payload) => states.push({ state, payload }),
  })
  const pending = loop.requestHelperToolApproval({ toolName: 'fetch_page', toolInput: { url: 'https://example.com/' }, toolCallId: 'c1', stepId: 'turn-1:step:2', stepSequence: 2 })
  await flush()
  ipc.emit(requests[0].responseChannel, { sender }, { decision: 'approved' })
  assert.equal((await pending).decision, 'approved')
  const countdown = sent.find((row) => row.channel === 'chat:approval-countdown')
  assert.equal(countdown.payload.stepId, '')
  assert.equal(countdown.payload.toolName, 'fetch_page')
  assert.deepEqual(states.map((row) => row.state), ['waiting_for_approval', 'running_tool'])
  assert.equal(states[1].payload.stepId, 'turn-1:step:2')
  assert.equal(states[1].payload.toolName, 'delegate_tasks')
})

test('closing the turn withdraws an open helper card, and a late answer does not approve it', async () => {
  const renderer = createRenderer()
  const loop = attachRenderer(createTurn(), renderer)
  const open = loop.requestHelperToolApproval({ toolName: 'fetch_page', toolInput: { url: 'https://example.com/' }, toolCallId: 'c1' })
  const queued = loop.requestHelperToolApproval({ toolName: 'fetch_page', toolInput: { url: 'https://example.org/' }, toolCallId: 'c2' })
  await flush()
  assert.equal(renderer.requests.length, 1)
  closeHelperToolApproval(loop)
  renderer.answer(renderer.requests[0], 'approved')
  assert.equal((await open).denyReason, 'turn_ended')
  assert.equal((await queued).denyReason, 'turn_ended')
  assert.deepEqual(renderer.withdrawn.map((row) => row.approvalId), [renderer.requests[0].approvalId])
  await flush()
  assert.equal(renderer.requests.length, 1)
})

test('interrupting a queued helper answers it at once, without waiting for the open card', async () => {
  const renderer = createRenderer()
  const loop = attachRenderer(createTurn(), renderer)
  const first = loop.requestHelperToolApproval({ toolName: 'fetch_page', toolInput: { url: 'https://example.com/' }, toolCallId: 'c1' })
  const helperB = new AbortController()
  const second = loop.requestHelperToolApproval({ toolName: 'fetch_page', toolInput: { url: 'https://example.org/' }, toolCallId: 'c2', signal: helperB.signal })
  await flush()
  helperB.abort()
  assert.deepEqual(await second, { decision: 'denied', denyReason: 'cancelled' })
  assert.equal(renderer.requests.length, 1)
  renderer.answer(renderer.requests[0], 'approved')
  assert.equal((await first).decision, 'approved')
  await flush()
  assert.equal(renderer.requests.length, 1)
  assert.equal(loop.cancelled, false)
})

test('a helper approval that times out withdraws its card', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const renderer = createRenderer()
  const loop = attachRenderer(createTurn(), renderer)
  const pending = loop.requestHelperToolApproval({ toolName: 'fetch_page', toolInput: { url: 'https://example.com/' }, toolCallId: 'c1' })
  for (let i = 0; i < 5 && renderer.requests.length === 0; i += 1) await Promise.resolve().then(() => new Promise((resolve) => setImmediate(resolve)))
  assert.equal(renderer.requests.length, 1)
  t.mock.timers.tick(15 * 60 * 1000)
  assert.equal((await pending).denyReason, 'timeout')
  assert.deepEqual(renderer.withdrawn.map((row) => row.approvalId), [renderer.requests[0].approvalId])
})

test('a provider-run web search is left off a helper surface, which keeps the approved fetch_page', () => {
  const addomTools = { fetch_page: { id: 'addom.fetch_page' }, read_file: { id: 'read_file' } }
  const hosted = resolveProviderToolSurface({ adapterProfile: { toolFamily: 'openai_hosted' }, addomTools,
    providerTools: { web_search: { id: 'openai.web_search' }, file_search: { id: 'openai.file_search' } } })
  assert.equal(Boolean(hosted.tools.web_search), true)
  const helper = withoutProviderWebTools(hosted)
  assert.equal(helper.tools.fetch_page.id, 'addom.fetch_page')
  assert.deepEqual(helper.toolExecutionMap, {})
  assert.equal(Boolean(helper.tools.file_search), true)

  const { read_file } = addomTools
  const withoutApproval = withoutProviderWebTools(resolveProviderToolSurface({ adapterProfile: { toolFamily: 'openai_hosted' },
    addomTools: { read_file }, providerTools: { web_search: { id: 'openai.web_search' } } }))
  assert.deepEqual(Object.keys(withoutApproval.tools), ['read_file'])
  assert.equal('web_search' in withoutProviderWebTools({ tools: { web_search: {}, read_file } }).tools, false)
})

test('interrupting only the helper returns the parent turn to the delegation; a parent cancel does not', async () => {
  for (const interrupt of ['helper', 'parent']) {
    const states = []
    const ipc = new EventEmitter()
    const sender = new EventEmitter()
    const requestApprovalFn = createRequestApprovalHandler({
      recordDecisionFn: () => {},
      ipcMainRef: { on: (channel, fn) => ipc.on(channel, fn), removeListener: (channel, fn) => ipc.removeListener(channel, fn) },
      sendVersionedFn: () => {}, toVersionedChannelFn: (channel) => channel,
    })
    const loop = { cancelled: false, abortController: new AbortController() }
    attachHelperToolApproval(loop, {
      sender, wid: 1, settings: { permissionMode: 'ask', commandSafety: {} },
      activeThreadId: 'thread-1', activeTurnId: 'turn-1', projectFolder, requestApprovalFn,
      send: () => {}, persistTimelineEvent: () => {}, sendTurnState: (state) => states.push(state),
    })
    const helper = new AbortController()
    const pending = loop.requestHelperToolApproval({ toolName: 'fetch_page', toolInput: { url: 'https://example.com/' }, toolCallId: 'c1', stepId: 'turn-1:step:2', signal: helper.signal })
    await flush()
    if (interrupt === 'helper') helper.abort()
    else loop.abortController.abort()
    assert.equal((await pending).denyReason, 'cancelled')
    await flush()
    assert.deepEqual(states, interrupt === 'helper' ? ['waiting_for_approval', 'running_tool'] : ['waiting_for_approval'], interrupt)
  }
})

test('a switch to Ask during the turn makes the helper\'s next fetch ask', async () => {
  let prompts = 0
  let storedMode = 'full_access'
  const requestApprovalFn = async () => { prompts += 1; return { decision: 'approved' } }
  const loop = createTurn({ permissionMode: 'full_access', requestApprovalFn })
  loop.readPermissionMode = () => storedMode
  const fetch = (id) => loop.requestHelperToolApproval({ toolName: 'fetch_page', toolInput: { url: 'https://example.com/' }, toolCallId: id })
  assert.equal((await fetch('c1')).decision, 'approved')
  assert.equal(prompts, 0)
  storedMode = 'ask'
  assert.equal((await fetch('c2')).decision, 'approved')
  assert.equal(prompts, 1)
})

test('agents outliving a completed parent turn keep fetch_page approval alive until they settle or Stop is pressed', async () => {
  const threadId = 'thread-outlive-approval'
  const renderer = createRenderer()
  const states = []
  const loop = { cancelled: false, abortController: new AbortController() }
  attachHelperToolApproval(loop, {
    sender: renderer.sender, wid: 1, settings: { permissionMode: 'ask', commandSafety: {} },
    activeThreadId: threadId, activeTurnId: 'turn-1', projectFolder,
    send: () => {}, persistTimelineEvent: () => {},
    sendTurnState: (state) => states.push(state),
    requestApprovalFn: renderer.requestApprovalFn,
  })
  trackBackgroundHelperRun('run-outlive-1', { threadId, controller: new AbortController(), done: Promise.resolve(), expectedCount: 1 })
  try {
    // Parent turn completes normally while agent is still running -> approval bridge detaches and stays live.
    closeHelperToolApproval(loop, { keepAliveIfAgentsRunning: true })
    const pending = loop.requestHelperToolApproval({ toolName: 'fetch_page', toolInput: { url: 'https://example.com/after-turn' }, toolCallId: 'c-after' })
    await flush()
    assert.equal(renderer.requests.length, 1, 'detached bridge still prompts for fetch_page')
    renderer.answer(renderer.requests[0], 'approved')
    assert.equal((await pending).decision, 'approved')
    assert.deepEqual(states, [], 'detached bridge must not emit turn-state updates onto a finished turn')

    // Once running agents finish, the detached bridge closes automatically.
    untrackBackgroundHelperRun('run-outlive-1')
    const afterDone = await loop.requestHelperToolApproval({ toolName: 'fetch_page', toolInput: { url: 'https://example.com/late' }, toolCallId: 'c-late' })
    assert.equal(afterDone.denyReason, 'turn_ended')
  } finally {
    untrackBackgroundHelperRun('run-outlive-1')
    closeThreadHelperToolApprovals(threadId)
  }

  // Clicking Stop (closeThreadHelperToolApprovals) withdraws any open detached card immediately.
  const stopThreadId = 'thread-outlive-stop'
  const stopRenderer = createRenderer()
  const stopLoop = { cancelled: false, abortController: new AbortController() }
  attachHelperToolApproval(stopLoop, {
    sender: stopRenderer.sender, wid: 1, settings: { permissionMode: 'ask', commandSafety: {} },
    activeThreadId: stopThreadId, activeTurnId: 'turn-2', projectFolder,
    send: () => {}, persistTimelineEvent: () => {},
    requestApprovalFn: stopRenderer.requestApprovalFn,
  })
  trackBackgroundHelperRun('run-outlive-2', { threadId: stopThreadId, controller: new AbortController(), done: Promise.resolve(), expectedCount: 1 })
  try {
    closeHelperToolApproval(stopLoop, { keepAliveIfAgentsRunning: true })
    const open = stopLoop.requestHelperToolApproval({ toolName: 'fetch_page', toolInput: { url: 'https://example.com/open' }, toolCallId: 'c-open' })
    await flush()
    assert.equal(stopRenderer.requests.length, 1)
    closeThreadHelperToolApprovals(stopThreadId)
    assert.equal((await open).denyReason, 'turn_ended')
    assert.deepEqual(stopRenderer.withdrawn.map((row) => row.approvalId), [stopRenderer.requests[0].approvalId])
  } finally {
    untrackBackgroundHelperRun('run-outlive-2')
    closeThreadHelperToolApprovals(stopThreadId)
  }
})
