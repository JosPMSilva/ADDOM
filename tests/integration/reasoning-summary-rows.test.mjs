import test from 'node:test'
import assert from 'node:assert/strict'

import { REASONING_PHASE_BOUNDARY } from '../../src/common/chat/reasoning-phase-boundary.mjs'
import { buildExecutionStreamItems } from '../../src/renderer/components/chat/live-execution-stream-items.mjs'
import { thoughtTitles, thoughtBodyText, isHeadingOnlyThought } from '../../src/renderer/components/chat/live-execution-stream-thoughts.mjs'
import { groupExecutionStreamItems } from '../../src/renderer/components/chat/execution-stream-grouping.mjs'
import { mapTimelineFromPersistedEvents } from '../../src/renderer/store/chat/timeline-hydration.mjs'
import { createOpenAIResponsesWebSocketResponseState } from '../../src/main/api-clients/experimental/openai-websocket/openai-websocket-response-state.mjs'
import { createReasoningPhaseRuntime } from '../../src/main/chat/chat-stream-reasoning-phases.mjs'

// Reasoning summaries arrive as `**Title**\n\nbody` per part. The bridge flushes deltas every few
// milliseconds, so one flushed chunk often holds the title and the first words after it.
const THREAD_ID = 'thread-summary'
const TURN_ID = 'turn-summary'

function createMemoryLocalStorage() {
  const map = new Map()
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(String(key), String(value)) },
    removeItem: (key) => { map.delete(String(key)) },
    clear: () => { map.clear() },
  }
}

async function withChatStore(testFn) {
  const prevWindow = globalThis.window
  const prevLocalStorage = globalThis.localStorage
  const localStorage = createMemoryLocalStorage()
  let injectedCrypto = false
  if (!globalThis.crypto) {
    globalThis.crypto = { randomUUID: () => `uuid_${Math.random().toString(36).slice(2, 10)}` }
    injectedCrypto = true
  }
  globalThis.window = { localStorage }
  globalThis.localStorage = localStorage
  try {
    const mod = await import(`../../src/renderer/store/useChatStore.js?summaryRows=${Date.now()}_${Math.random().toString(36).slice(2, 8)}`)
    const store = mod.default
    store.setState(store.getInitialState(), true)
    return await testFn({ store })
  } finally {
    globalThis.window = prevWindow
    globalThis.localStorage = prevLocalStorage
    if (injectedCrypto) delete globalThis.crypto
  }
}

function startStream(api) {
  api.setActiveThread(THREAD_ID)
  const messageId = api.addAssistantPlaceholder({ threadId: THREAD_ID })
  api.markStreamStarted(messageId, {
    startedAt: 1_000,
    threadId: THREAD_ID,
    turnId: TURN_ID,
    providerId: 'openai',
    model: 'gpt-6-luna',
  })
  return messageId
}

function streamChunks(api, messageId, chunks, segment = 0) {
  for (const chunk of chunks) {
    api.appendReasoning(messageId, chunk, { threadId: THREAD_ID, reasoningSegment: segment })
  }
}

function settle(api, messageId, current, segment = 0) {
  api.finalizeReasoning(messageId, current, {
    threadId: THREAD_ID,
    authoritative: true,
    currentText: current,
    reasoningSegment: segment,
  })
  api.markReasoningDone(messageId, { threadId: THREAD_ID })
}

function thoughtItems(store) {
  const turn = store.getState().liveExecution.turnsById[TURN_ID]
  return buildExecutionStreamItems(turn, {}, { collapseSettled: false }).filter((item) => item.kind === 'reasoning')
}

const FIRST = '**Inspecting build processes**\n\nI need to inspect my MCP artifact revisions.'
const FIRST_FLUSHES = ['**Inspecting build processes**\n\nI need to', ' inspect my', ' MCP artifact', ' revisions.']

test('a flushed title with the first words keeps every word on the live row', async () => {
  await withChatStore(async ({ store }) => {
    const api = store.getState()
    const messageId = startStream(api)
    streamChunks(api, messageId, FIRST_FLUSHES)

    const [item] = thoughtItems(store)
    assert.equal(item.label, FIRST)
    assert.deepEqual(thoughtTitles(item), ['Inspecting build processes'])
  })
})

test('the settled row keeps the stored thought whole', async () => {
  await withChatStore(async ({ store }) => {
    const api = store.getState()
    const messageId = startStream(api)
    streamChunks(api, messageId, FIRST_FLUSHES)
    settle(api, messageId, FIRST)

    const items = thoughtItems(store)
    assert.equal(items.length, 1)
    assert.equal(items[0].label, FIRST)
    assert.deepEqual(thoughtTitles(items[0]), ['Inspecting build processes'])
    assert.equal(isHeadingOnlyThought(items[0]), false)
  })
})

test('a two-part summary keeps both parts whether the part marker flushes alone or inside a chunk', async () => {
  const whole = `${FIRST}\n\n**Checking the dev proxy**\n\nThe proxy needs a config change.`
  const shapes = [
    [...FIRST_FLUSHES, REASONING_PHASE_BOUNDARY, '**Checking the dev proxy**\n\nThe', ' proxy needs a config change.'],
    [...FIRST_FLUSHES.slice(0, -1), ` revisions.${REASONING_PHASE_BOUNDARY}**Checking the dev proxy**\n\nThe proxy`, ' needs a config change.'],
  ]
  for (const flushes of shapes) {
    await withChatStore(async ({ store }) => {
      const api = store.getState()
      const messageId = startStream(api)
      streamChunks(api, messageId, flushes)
      const [live] = thoughtItems(store)
      assert.equal(live.label, whole)
      assert.deepEqual(thoughtTitles(live), ['Inspecting build processes', 'Checking the dev proxy'])

      settle(api, messageId, whole)
      const settled = thoughtItems(store)
      assert.equal(settled.length, 1)
      assert.equal(settled[0].label, whole)
    })
  }
})

function startTool(api, stepId, createdAt) {
  api.pushToolActivity({
    id: `tool:${TURN_ID}:${stepId}`,
    type: 'tool_call',
    eventKind: 'tool_start',
    threadId: THREAD_ID,
    turnId: TURN_ID,
    stepId,
    toolName: 'read_file',
    detail: `${stepId}.md`,
    createdAt,
  })
}

test('a settled thought between tools folds into the tool group with its whole text', async () => {
  await withChatStore(async ({ store }) => {
    const api = store.getState()
    const messageId = startStream(api)
    startTool(api, 'read-0', 1_100)
    streamChunks(api, messageId, FIRST_FLUSHES, 1)
    settle(api, messageId, FIRST, 1)
    startTool(api, 'read-1', 2_000)
    startTool(api, 'read-2', 2_100)
    startTool(api, 'read-3', 2_200)

    const turn = store.getState().liveExecution.turnsById[TURN_ID]
    const items = buildExecutionStreamItems(turn, {}, { collapseSettled: false })
    const grouped = groupExecutionStreamItems(items, { collapseReasoning: true, live: true })
    const group = grouped.find((item) => item.kind === 'group')
    assert.ok(group, 'the later tools fold into a group')
    const thought = group.items.find((item) => item.kind === 'reasoning')
    assert.ok(thought, 'the thought folds into the group in its place')
    assert.equal(thought.label, FIRST)
  })
})

test('a thought that quotes the answer keeps its text when the answer lands', async () => {
  await withChatStore(async ({ store }) => {
    const api = store.getState()
    const messageId = startStream(api)
    const answer = 'The dev proxy now forwards API calls to port 8787.'
    const thought = `**Drafting the reply**\n\nI will open with: ${answer}`
    streamChunks(api, messageId, [thought])
    settle(api, messageId, thought)
    api.finalizeMessage(messageId, answer, { threadId: THREAD_ID, turnId: TURN_ID })

    const turn = store.getState().liveExecution.turnsById[TURN_ID]
    const items = buildExecutionStreamItems(turn, {}, { collapseSettled: false }).filter((item) => item.kind === 'reasoning')
    assert.equal(items.length, 1)
    assert.equal(items[0].label, thought)
  })
})

test('the WebSocket route marks each new summary part from its index', () => {
  const calls = []
  const state = createOpenAIResponsesWebSocketResponseState({
    modelId: 'gpt-6-luna',
    onReasoning: (delta, meta) => calls.push([delta, meta?.boundaryBefore === true]),
  })
  const delta = (summaryIndex, text) => state.handleEvent({
    type: 'response.reasoning_summary_text.delta', item_id: 'rs_1', output_index: 0, summary_index: summaryIndex, delta: text,
  })
  delta(0, '**Inspecting build processes**\n\nI')
  delta(0, ' need to look.')
  delta(1, '**Checking the dev proxy**\n\nThe')
  delta(1, ' proxy needs a change.')
  assert.deepEqual(calls.map(([, boundary]) => boundary), [false, false, true, false])
})

test('a reloaded thread shows the stored thought whole with its title', () => {
  const meta = { threadId: THREAD_ID, providerId: 'openai', assistantMessageId: 'assistant-reload', round: 1, reasoningSegment: 0 }
  const hydrated = mapTimelineFromPersistedEvents([
    { eventId: 1, kind: 'execution_reasoning_chunk', turnId: TURN_ID, content: FIRST, createdAt: 100, meta },
    { eventId: 2, kind: 'reasoning_done', turnId: TURN_ID, content: FIRST, createdAt: 105, meta: { ...meta, current: FIRST, full: FIRST } },
  ])
  const turn = hydrated.liveExecution.turnsById[TURN_ID]
  const items = buildExecutionStreamItems(turn, {}, { collapseSettled: false }).filter((item) => item.kind === 'reasoning')
  assert.equal(items.length, 1)
  assert.equal(items[0].label, FIRST)
  assert.deepEqual(thoughtTitles(items[0]), ['Inspecting build processes'])
})

test('a provider tool inside one round never gives the next round its segment number', () => {
  const cursor = { next: 0 }
  const segments = []
  for (const round of [10, 11]) {
    const phases = createReasoningPhaseRuntime({ providerId: 'openai', round, segmentCursor: cursor })
    segments.push(phases.append('**Thought**').segment)
    if (round === 10) {
      phases.handleProviderToolStatus({ toolCallId: 'ws_1', toolName: 'web_search' })
      segments.push(phases.append('**After the search**').segment)
    }
  }
  assert.deepEqual(segments, [9, 10, 11])
})

test('the row body leaves out the first paragraph when it is the title the row shows', () => {
  assert.equal(thoughtBodyText(FIRST, 'Inspecting build processes'), 'I need to inspect my MCP artifact revisions.')
  const twoParts = `${FIRST}

**Checking the dev proxy**

The proxy needs a change.`
  // The row names the newest part; the first part keeps its title so both parts stay marked.
  assert.equal(thoughtBodyText(twoParts, 'Checking the dev proxy'), twoParts)
  assert.equal(thoughtBodyText('**Inspecting** the build first.', 'Inspecting'), '**Inspecting** the build first.')
  assert.equal(thoughtBodyText(FIRST, ''), FIRST)
})
