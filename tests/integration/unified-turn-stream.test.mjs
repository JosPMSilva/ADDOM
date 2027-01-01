import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createStreamRuntime } from '../../src/renderer/components/chat/chat-event-bridge-stream-runtime.mjs'
import {
  appendLiveExecutionReasoningEvent,
  createEmptyLiveExecutionState,
  reconcileFinalAssistantTextInLiveExecution,
  upsertLiveExecutionActivity,
} from '../../src/renderer/store/chat/live-execution-store.mjs'
import { mapTimelineFromPersistedEvents } from '../../src/renderer/store/chat/timeline-hydration.mjs'
import { planTimelineFollowFrame } from '../../src/renderer/components/chat/use-chat-panel-bottom-anchor.mjs'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

after(() => closeViteSsrLoader())

test('CanonicalExecutionStream renders mid-turn and terminal assistant prose with FinalAnswerDocument', async () => {
  const { default: Stream } = await ssrLoadRendererModule('/components/chat/CanonicalExecutionStream.jsx')
  const html = renderToStaticMarkup(React.createElement(Stream, {
    live: false,
    collapseReasoning: true,
    items: [
      { id: 'c1', kind: 'commentary', label: '### Checking `retry-queue.mjs`\n\nI will inspect **two timers**.' },
      { id: 't1', kind: 'tool', toolKind: 'file_read', verb: 'Read', identity: 'retry-queue.mjs', state: 'succeeded' },
      { id: 'c2', kind: 'commentary', isTerminalAnswer: true, label: '## Done\n\n| File | Status |\n| --- | --- |\n| `retry-queue.mjs` | Fixed |' },
    ],
  }))
  const docCount = html.match(/data-final-answer-document="true"/g)?.length || 0
  assert.equal(docCount, 2, 'both mid-turn and terminal prose render through FinalAnswerDocument')
  assert.match(html, /data-terminal-answer="true"/)
  assert.match(html, /<h3[^>]*>Checking[\s\S]*retry-queue\.mjs/)
  assert.match(html, /<strong[^>]*>two timers<\/strong>/)
  assert.match(html, /<table[^>]*class="final-answer-table"/)
  assert.ok(html.indexOf('two timers') < html.indexOf('retry-queue.mjs') || html.indexOf('Checking') < html.indexOf('Done'))
})

test('stream runtime routes both commentary and final_answer text through the single text channel with phase boundaries', () => {
  const appended = []
  const runtime = createStreamRuntime({
    useChatStore: {
      getState: () => ({
        appendChunk: (id, delta, options = {}) => appended.push({ id, delta, phase: options.phase || '', round: options.round }),
        appendReasoning() {},
        setStreamMeta() {},
        markStreamStarted() {},
        finalizeStreamMeta() {},
      }),
    },
  })
  runtime.queueBufferedChannelChunk('msg-1', 'text', 'Checking files.', { threadId: 't1', turnId: 'turn-1', round: 1, phase: 'commentary' })
  runtime.queueBufferedChannelChunk('msg-1', 'text', 'All fixed.', { threadId: 't1', turnId: 'turn-1', round: 1, phase: 'final_answer' })
  runtime.flushBufferedAllForMessage('msg-1')
  assert.deepEqual(
    appended.map(({ delta, phase }) => ({ delta, phase })),
    [
      { delta: 'Checking files.', phase: 'commentary' },
      { delta: 'All fixed.', phase: 'final_answer' },
    ],
  )
  runtime.clearBuffers()
})

test('reconcileFinalAssistantTextInLiveExecution marks trailing live prose terminal in place without touching pre-tool commentary', () => {
  let state = createEmptyLiveExecutionState()
  state = appendLiveExecutionReasoningEvent(state, {
    threadId: 'th1', turnId: 'turn1', messageId: 'execution_commentary:turn1:1',
    reasoningRole: 'commentary', chunk: 'Checking retry-queue.mjs first.', emittedAt: 10,
  })
  state = upsertLiveExecutionActivity(state, {
    id: 'tool-1', type: 'result', eventKind: 'tool_result', threadId: 'th1', turnId: 'turn1',
    stepId: 's1', toolName: 'read_file', detail: 'ok', createdAt: 20, finishedAt: 21,
  })
  state = appendLiveExecutionReasoningEvent(state, {
    threadId: 'th1', turnId: 'turn1', messageId: 'execution_commentary:turn1:2',
    reasoningRole: 'commentary', chunk: 'Fixed both timers.', emittedAt: 30,
  })
  state = reconcileFinalAssistantTextInLiveExecution(state, {
    turnId: 'turn1',
    finalText: 'Fixed both timers.',
  })
  const turn = state.turnsById.turn1
  assert.equal(turn.reasoningById['execution_commentary:turn1:1']?.isTerminalAnswer, undefined)
  const finalEntry = Object.values(turn.reasoningById).find((entry) => entry.detail === 'Fixed both timers.')
  assert.equal(finalEntry?.isTerminalAnswer, true)
  assert.equal(finalEntry?.state, 'done')
})

test('TurnShell hides duplicate MessageBubble document when the unified stream already owns the terminal answer', async () => {
  const { default: TurnShell } = await ssrLoadRendererModule('/components/chat/TurnShell.jsx')
  const { MemoMessageBubble } = await ssrLoadRendererModule('/components/chat/MessageBubble.jsx')
  const turn = {
    turnId: 'turn-live-settle',
    status: 'done',
    itemOrder: ['reasoning:execution_commentary:turn-live-settle:1'],
    reasoningById: {
      'execution_commentary:turn-live-settle:1': {
        id: 'execution_commentary:turn-live-settle:1',
        role: 'commentary',
        detail: 'Single rendered answer.',
        state: 'done',
        isTerminalAnswer: true,
        createdAt: 10,
      },
    },
    eventOrder: [],
    eventsById: {},
  }
  const message = {
    id: 'msg-1',
    role: 'assistant',
    content: 'Single rendered answer.',
    status: 'done',
    streamMeta: { turnId: 'turn-live-settle' },
  }
  const html = renderToStaticMarkup(React.createElement(
    TurnShell,
    { turnId: 'turn-live-settle', executionTurn: turn },
    React.createElement(MemoMessageBubble, { message }),
  ))
  assert.equal(html.match(/Single rendered answer\./g)?.length, 1, 'terminal text renders exactly once')
  assert.equal(html.match(/data-final-answer-document="true"/g)?.length, 1)
  assert.match(html, /data-ui="message-actions"/)
  assert.doesNotMatch(html, /data-ui="live-execution-header-shell"/, 'normal settled turn drops the top execution box')
})

test('persisted thread hydration keeps mid-turn commentary and final assistant message without duplicating', () => {
  const mapped = mapTimelineFromPersistedEvents([
    { eventId: 1, threadId: 't1', turnId: 'turn-h', kind: 'turn_started', createdAt: 1, meta: { turnId: 'turn-h' } },
    { eventId: 2, threadId: 't1', turnId: 'turn-h', kind: 'execution_commentary_chunk', content: 'Inspecting files.', createdAt: 2, meta: { threadId: 't1', round: 1 } },
    { eventId: 3, threadId: 't1', turnId: 'turn-h', kind: 'tool_result', content: 'ok', createdAt: 3, meta: { threadId: 't1', stepId: 's1', toolName: 'read_file' } },
    { eventId: 4, threadId: 't1', turnId: 'turn-h', kind: 'assistant_message', content: 'All done.', createdAt: 4, meta: { threadId: 't1' } },
    { eventId: 5, threadId: 't1', turnId: 'turn-h', kind: 'turn_completed', createdAt: 5, meta: { status: 'completed' } },
  ])
  const turn = mapped.liveExecution.turnsById['turn-h']
  assert.equal(turn.itemOrder.length, 2)
  assert.ok(turn.itemOrder[0].startsWith('reasoning:execution_commentary:'))
  assert.ok(turn.itemOrder[1].startsWith('tool:'))
  assert.equal(mapped.messages[0].content, 'All done.')
})

test('LiveExecutionStreamHeader renders calm inline status without dot chrome or mono mismatch', async () => {
  const { default: Header } = await ssrLoadRendererModule('/components/chat/LiveExecutionStreamHeader.jsx')
  const t = (_key, options = {}) => options.defaultValue || ''
  const workingHtml = renderToStaticMarkup(React.createElement(Header, {
    t,
    canExpand: false,
    expanded: false,
    isLiveTurn: true,
    waitingForUser: false,
    statusLabel: 'Working…',
    quiet: true,
    turn: { createdAt: 1_000_000, updatedAt: 1_043_000 },
  }))
  assert.match(workingHtml, /addom-shimmer-text-quiet/)
  assert.match(workingHtml, /chat-typo-exec-header-elapsed/)
  assert.doesNotMatch(workingHtml, /execution-quiet-separator|bg-accent-soft|animate-pulse|font-mono/)

  const waitingHtml = renderToStaticMarkup(React.createElement(Header, {
    t,
    canExpand: false,
    expanded: false,
    isLiveTurn: true,
    waitingForUser: true,
    statusLabel: 'Waiting for you',
    quiet: true,
    turn: { createdAt: 1_000_000, updatedAt: 1_043_000 },
  }))
  assert.match(waitingHtml, /Waiting for you/)
  assert.match(waitingHtml, /text-text-tertiary/)
  assert.doesNotMatch(waitingHtml, /addom-shimmer-text-quiet|execution-quiet-separator|bg-accent-soft|animate-pulse|font-mono/)
})

test('LiveExecutionStreamBlock keeps mid-turn work expanded while live, then folds work behind a single summary line on settle', async () => {
  const { default: Block } = await ssrLoadRendererModule('/components/chat/LiveExecutionStreamBlock.jsx')
  const baseTurn = {
    turnId: 'turn-hybrid',
    createdAt: 1_000_000,
    completedAt: 1_153_000,
    itemOrder: [
      'reasoning:execution_commentary:turn-hybrid:1',
      'tool:cmd-1',
      'reasoning:execution_commentary:turn-hybrid:2:final',
    ],
    reasoningById: {
      'execution_commentary:turn-hybrid:1': {
        id: 'execution_commentary:turn-hybrid:1',
        role: 'commentary',
        phase: 'commentary',
        detail: 'Checking all seven planets first.',
        state: 'done',
      },
      'execution_commentary:turn-hybrid:2:final': {
        id: 'execution_commentary:turn-hybrid:2:final',
        role: 'commentary',
        phase: 'final_answer',
        detail: 'All seven planets passed.',
        state: 'active',
      },
    },
    sessionsById: {
      'cmd-1': {
        id: 'cmd-1',
        toolKind: 'command',
        toolName: 'run_command',
        state: 'succeeded',
        inputDetail: 'npm test',
      },
    },
  }

  const liveHtml = renderToStaticMarkup(React.createElement(Block, {
    turn: { ...baseTurn, status: 'active' },
    isLiveTurn: true,
    hasAnswer: true,
  }))
  assert.doesNotMatch(liveHtml, /data-ui="settled-work-disclosure"/, 'work stays open while live')
  assert.match(liveHtml, /Checking all seven planets first\.[\s\S]*All seven planets passed\./)
  assert.match(liveHtml, /npm test/)

  const settledTurn = {
    ...baseTurn,
    status: 'done',
    reasoningById: {
      ...baseTurn.reasoningById,
      'execution_commentary:turn-hybrid:2:final': {
        ...baseTurn.reasoningById['execution_commentary:turn-hybrid:2:final'],
        state: 'done',
        isTerminalAnswer: true,
      },
    },
  }
  const settledHtml = renderToStaticMarkup(React.createElement(Block, {
    turn: settledTurn,
    isLiveTurn: false,
    hasAnswer: true,
  }))
  assert.match(settledHtml, /data-ui="settled-work-toggle"[^>]*aria-expanded="false"/)
  assert.match(settledHtml, /title="Ran a command"[\s\S]*>Worked for 2m 33s</)
  assert.doesNotMatch(settledHtml, /Checking all seven planets first\./, 'mid-turn work folds away by default on settle')
  assert.match(settledHtml, /data-terminal-answer="true"[\s\S]*All seven planets passed\./)
  assert.doesNotMatch(settledHtml, /data-ui="live-execution-header-shell"/)

  const stoppedHtml = renderToStaticMarkup(React.createElement(Block, {
    turn: { ...baseTurn, status: 'cancelled' },
    isLiveTurn: false,
    hasAnswer: false,
  }))
  assert.doesNotMatch(stoppedHtml, /data-ui="settled-work-disclosure"/, 'stopped turns keep work expanded')
  assert.match(stoppedHtml, /Checking all seven planets first\./)
  assert.match(stoppedHtml, /Stopped by you/)
})

const ANSWER = 'All seven planets passed.'
function settledTurn({ userMessage = false, commandState = 'succeeded' } = {}) {
  return {
    turnId: 'turn-fold', threadId: 'th', status: 'done', createdAt: 1_000_000, completedAt: 1_100_000,
    itemOrder: ['reasoning:c1', 'tool:cmd', ...(userMessage ? ['user_message:u1'] : []), 'reasoning:c2'],
    reasoningById: {
      c1: { id: 'c1', role: 'commentary', phase: 'commentary', detail: 'Checking first.', state: 'done' },
      c2: { id: 'c2', role: 'commentary', phase: 'final_answer', detail: ANSWER, state: 'done', isTerminalAnswer: true },
    },
    sessionsById: { cmd: { id: 'cmd', toolKind: 'command', toolName: 'run_command', state: commandState, inputDetail: 'npm test' } },
    userMessagesById: userMessage ? { u1: { id: 'u1', text: 'Check Pluto too.', emittedAt: 1_050_000 } } : {},
  }
}

test('a folded turn keeps the messages the user sent meanwhile, and a failed step only shows on its line', async () => {
  const { default: Block } = await ssrLoadRendererModule('/components/chat/LiveExecutionStreamBlock.jsx')
  const render = (turn) => renderToStaticMarkup(React.createElement(Block, { turn, isLiveTurn: false, hasAnswer: true }))
  const html = render(settledTurn({ userMessage: true, commandState: 'failed' }))
  assert.match(html, />Worked for 1m 40s · 1 command failed<[\s\S]*Check Pluto too\.[\s\S]*All seven planets passed\./)
  assert.doesNotMatch(html, /Checking first\.|data-ui="live-execution-header-shell"/)
})

test('an answer stays in view when the turn has agents no step accounts for', async () => {
  const { default: Block } = await ssrLoadRendererModule('/components/chat/LiveExecutionStreamBlock.jsx')
  const { default: store } = await ssrLoadRendererModule('/store/useAgentRunStore.js')
  // Server rendering reads the store's initial state.
  const initial = store.getInitialState()
  const before = { runsById: initial.runsById, nodesById: initial.nodesById, childIdsByParent: initial.childIdsByParent }
  const agents = {
    runsById: { r1: { id: 'r1', turnId: 'turn-fold', threadId: 'th', rootNodeId: 'root', status: 'completed' } },
    nodesById: { n1: { id: 'n1', runId: 'r1', parentNodeId: 'root', label: 'Helper', status: 'completed', createdAt: 1_000_005 } },
    childIdsByParent: { 'r1:root': ['n1'], 'r1::root': ['n1'] },
  }
  Object.assign(initial, agents)
  store.setState(agents)
  try {
    const { selectTurnAgentReferences } = await ssrLoadRendererModule('/store/agents/agent-stream-references.mjs')
    assert.equal(selectTurnAgentReferences(store.getState(), 'turn-fold').length, 1)
    const html = renderToStaticMarkup(React.createElement(Block, { turn: settledTurn(), isLiveTurn: false, hasAnswer: true }))
    assert.match(html, /data-ui="settled-work-toggle"[\s\S]*data-terminal-answer="true"[\s\S]*All seven planets passed\./)
  } finally {
    Object.assign(initial, before)
    store.setState(before)
  }
})

test('helpers a step started stay under the words that announced them', async () => {
  const { default: Block } = await ssrLoadRendererModule('/components/chat/LiveExecutionStreamBlock.jsx')
  const { default: store } = await ssrLoadRendererModule('/store/useAgentRunStore.js')
  const initial = store.getInitialState()
  const before = { runsById: initial.runsById, nodesById: initial.nodesById, childIdsByParent: initial.childIdsByParent }
  const agents = {
    runsById: { r1: { id: 'r1', turnId: 'turn-helpers', threadId: 'th', rootNodeId: 'root', status: 'running' } },
    nodesById: { n1: { id: 'n1', runId: 'r1', parentNodeId: 'root', roleLabel: 'Tide reader', status: 'running', createdAt: 1_000_300 } },
    childIdsByParent: { 'r1:root': ['n1'], 'r1::root': ['n1'] },
  }
  Object.assign(initial, agents)
  store.setState(agents)
  try {
    const html = renderToStaticMarkup(React.createElement(Block, { isLiveTurn: true, turn: {
      turnId: 'turn-helpers', threadId: 'th', status: 'active', createdAt: 1_000_000,
      itemOrder: ['reasoning:say', 'tool:start'],
      reasoningById: { say: { id: 'say', role: 'commentary', detail: 'Starting a helper now.', createdAt: 1_000_100 } },
      sessionsById: { start: { id: 'start', stepId: 'start', toolName: 'delegate_tasks', toolKind: 'agent', state: 'succeeded', startedAt: 1_000_299, agentRunIds: ['r1'] } },
    } }))
    assert.ok(html.indexOf('Starting a helper now.') < html.indexOf('Tide reader'))
    // The helper says what is happening, so nothing else does.
    assert.match(html, /Tide reader[\s\S]*data-ui="live-turn-tail"/)
    assert.doesNotMatch(html, /Working…/)
  } finally {
    Object.assign(initial, before)
    store.setState(before)
  }
})

test('a closed group of steps shows the pictures it took, the older ones behind a count', async () => {
  const { default: Stream } = await ssrLoadRendererModule('/components/chat/CanonicalExecutionStream.jsx')
  const shots = Array.from({ length: 8 }, (_, index) => ({
    id: `shot-${index}`, kind: 'tool', toolKind: 'browser', state: 'succeeded', label: 'Took a screenshot',
    statusMark: '✓', evidenceSections: [], imageId: `att_${index}`,
  }))
  const html = renderToStaticMarkup(React.createElement(Stream, { items: shots }))
  assert.match(html, /data-group-collapsed="true"[\s\S]*data-ui="execution-image-strip"/)
  assert.match(html, />\+2</)
  assert.equal((html.match(/addom-attachment:\/\/attachment\/att_/g) || []).length, 6)
  assert.match(html, /att_7/)
})

test('words written before a provider search are not repeated in the answer', () => {
  const write = (state, id, chunk, emittedAt) => appendLiveExecutionReasoningEvent(state, {
    threadId: 'th', turnId: 'turn-search', messageId: id, reasoningRole: 'commentary', chunk, emittedAt,
  })
  let state = write(createEmptyLiveExecutionState(), 'one', 'Let me look that up. ', 1000)
  state = upsertLiveExecutionActivity(state, {
    id: 'ws', type: 'executing', eventKind: 'provider_tool_status', toolName: 'web_search', stepId: 'ws',
    threadId: 'th', turnId: 'turn-search', createdAt: 1500,
  })
  state = write(state, 'two', 'The answer is 42.', 2000)
  state = reconcileFinalAssistantTextInLiveExecution(state, {
    turnId: 'turn-search', finalText: 'Let me look that up. The answer is 42.', markCompleted: true, completedAt: 2500,
  })
  const texts = Object.values(state.turnsById['turn-search'].reasoningById)
  assert.deepEqual(texts.map((entry) => entry.detail.trim()), ['Let me look that up.', 'The answer is 42.'])
  assert.equal(texts[1].isTerminalAnswer, true)
})

test('reconcileFinalAssistantTextInLiveExecution marks turn done atomically on chat:done without locking finalEnding and scroll follow avoids smooth bounce on shrink', () => {
  let state = createEmptyLiveExecutionState()
  state = upsertLiveExecutionActivity(state, {
    id: 'start-1', type: 'turn', eventKind: 'turn_started', threadId: 'th1', turnId: 'turn-atomic',
    turnState: 'active', createdAt: 1000,
  })
  state = appendLiveExecutionReasoningEvent(state, {
    threadId: 'th1', turnId: 'turn-atomic', messageId: 'execution_commentary:turn-atomic:1:final',
    reasoningRole: 'commentary', chunk: 'Done.', emittedAt: 2000, streamMeta: { phase: 'final_answer' },
  })
  state = reconcileFinalAssistantTextInLiveExecution(state, {
    turnId: 'turn-atomic',
    finalText: 'Done.',
    markCompleted: true,
    completedAt: 2500,
  })
  assert.equal(state.turnsById['turn-atomic']?.status, 'done')
  assert.equal(state.turnsById['turn-atomic']?.finalEnding, undefined)
  assert.equal(state.turnsById['turn-atomic']?.reasoningById['execution_commentary:turn-atomic:1:final']?.isTerminalAnswer, true)

  // Authoritative turn_completed arriving afterward still stamps its timestamp cleanly.
  state = upsertLiveExecutionActivity(state, {
    id: 'end-1', type: 'turn', eventKind: 'turn_completed', threadId: 'th1', turnId: 'turn-atomic',
    turnState: 'completed', finishedAt: 3000, createdAt: 3000,
  })
  assert.equal(state.turnsById['turn-atomic']?.completedAt, 3000)
  assert.equal(state.turnsById['turn-atomic']?.finalEnding, true)

  // When settled work folds and scrollHeight shrinks while at the bottom, skip smooth-scroll bounce.
  const shrinkPlan = planTimelineFollowFrame({
    pending: { signal: true, smooth: true, growth: true },
    wasNearBottom: true,
    previousScrollHeight: 2400,
    scrollHeight: 1200,
    clientHeight: 800,
    scrollTop: 400,
  })
  assert.equal(shrinkPlan.scroll, null)
  assert.equal(shrinkPlan.nearBottom, true)
})
