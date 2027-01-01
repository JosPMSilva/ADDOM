import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createCanonicalRootEventWriter } from '../../src/main/chat/canonical-root-event-writer.mjs'
import { stopAfterMaxToolRounds } from '../../src/main/chat/chat-stream-rounds-tool-batch-helpers.mjs'
import { buildChatTimelineViewModel } from '../../src/renderer/components/chat/chat-panel-helpers.mjs'
import * as anchor from '../../src/renderer/components/chat/use-chat-panel-bottom-anchor.mjs'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

test.after(closeViteSsrLoader)

test('round-limit failure preserves only the latest assistant text, excluding internal reasoning and tools', () => {
  let failure
  stopAfterMaxToolRounds({ maxToolRounds: 200, history: [
    { role: 'assistant', content: 'Earlier narration' },
    { role: 'assistant', content: [{ type: 'reasoning', text: 'Private reasoning' }, { type: 'text', text: 'The dashboard is built; tests remain.' }, { type: 'tool-call', toolName: 'run_command' }] },
    { role: 'tool', content: 'Secret command output' },
  ], commitFailureTurn: (value) => { failure = value } })
  assert.equal(failure.errorMeta.partialAssistantText, 'The dashboard is built; tests remain.')
  assert.equal(failure.errorMeta.maxToolRounds, 200)
})

test('canonical error delivery carries the same recovery metadata as reload', () => {
  const sent = []
  const writer = createCanonicalRootEventWriter({ threadId: 'thread', turnId: 'turn', assistantMessageId: 'answer',
    listRecords: () => [], send: (channel, payload) => sent.push({ channel, payload }),
    appendMany: (_id, drafts) => drafts.map((draft) => ({ inserted: true, event: { canonical: { ...draft, schemaVersion: 1 } } })),
  })
  writer.commitFailureTurn({ message: 'Maximum rounds reached', reason: 'max_tool_rounds', errorMeta: { partialAssistantText: 'Dashboard built.', maxToolRounds: 200 } })
  const error = sent.find((event) => event.channel === 'chat:error').payload
  assert.equal(error.reason, 'max_tool_rounds')
  assert.equal(error.partialAssistantText, 'Dashboard built.')
  assert.equal(error.maxToolRounds, 200)
  assert.equal(error.assistantMessageId, 'answer')
})

test('failed round-limit execution offers Continue while unrelated failures do not', async () => {
  const { default: Block } = await ssrLoadRendererModule('/components/chat/LiveExecutionStreamBlock.jsx')
  for (const reason of ['max_tool_rounds', 'preflight_failure']) {
    const markup = renderToStaticMarkup(React.createElement(Block, { onContinueInterruptedTurn: () => {}, turn: {
      turnId: 'turn', threadId: 'thread', status: 'error', eventOrder: ['end'], eventsById: {
        end: { id: 'end', kind: 'transport', activity: { eventKind: 'turn_completed', turnStatus: 'error', reason } },
      },
    } }))
    assert.equal(markup.includes('interrupted-turn-continue'), reason === 'max_tool_rounds')
  }
})

test('a newly sent user prompt resumes bottom-follow without overriding deliberate later scrollback', () => {
  assert.equal(anchor.shouldFollowNewUserMessage({ previousMessageId: 'old', nextMessageId: 'new', threadChanged: false }), true)
  assert.equal(anchor.shouldFollowNewUserMessage({ previousMessageId: 'new', nextMessageId: 'new', threadChanged: false }), false)
  assert.equal(anchor.shouldFollowNewUserMessage({ previousMessageId: '', nextMessageId: 'old', threadChanged: true }), false)
})

test('older stored round-limit failures show their historical limit accurately', async () => {
  const { MessageBubble } = await ssrLoadRendererModule('/components/chat/MessageBubble.jsx')
  const markup = renderToStaticMarkup(React.createElement(MessageBubble, { message: {
    id: 'old-limit', role: 'assistant', status: 'error', failureReason: 'max_tool_rounds', content: 'Maximum tool call rounds (40) reached. Stopping.',
  } }))
  assert.match(markup, /limit of 40 tool rounds/)
  assert.doesNotMatch(markup, /limit of 200/)
})

test('long failed turns render the prompt, partial answer, localized reason, retry and Continue live and after reload', async () => {
  const { default: store } = await ssrLoadRendererModule('/store/useChatStore.js')
  const { mapTimelineFromPersistedEvents } = await ssrLoadRendererModule('/store/chat/timeline-hydration.mjs')
  const { ChatPanelTimelineArea: Timeline } = await ssrLoadRendererModule('/components/chat/ChatPanelTimelineArea.jsx')
  const threadId = 'round-limit-recovery-thread'
  const turnId = 'round-limit-recovery-turn'
  store.getState().setActiveThread(threadId)
  store.getState().addUserMessage('Build the fixture dashboard.')
  const id = store.getState().addAssistantPlaceholder({ threadId })
  store.getState().markStreamStarted(id, { threadId, turnId })
  const tools = Array.from({ length: 100 }, (_, i) => ({ id: `activity-${i}`, type: 'pending', eventKind: 'tool_pending', threadId, turnId, label: 'Preparing action', createdAt: 100 + i }))
  for (const activity of tools) store.getState().pushToolActivity(activity)
  const meta = { threadId, turnId, reason: 'max_tool_rounds', maxToolRounds: 200, partialAssistantText: 'The fixture dashboard is built; tests remain.' }
  store.getState().markError(id, 'Maximum tool call rounds (200) reached.', { ...meta, failureReason: meta.reason })
  store.getState().pushToolActivity({ id: 'terminal', type: 'turn', eventKind: 'turn_completed', turnState: 'completed', turnStatus: 'error', ...meta })
  const reloaded = mapTimelineFromPersistedEvents([
    { eventId: 1, kind: 'user_message', content: 'Build the fixture dashboard.', meta: { threadId, turnId } },
    ...tools.map((activity, i) => ({ eventId: i + 2, kind: 'tool_pending', content: activity.label, meta: activity })),
    { eventId: 103, kind: 'chat_error', content: 'Maximum tool call rounds (200) reached.', meta },
    { eventId: 104, kind: 'turn_completed', content: 'Turn completed (error).', meta: { ...meta, state: 'completed', status: 'error' } },
  ])
  for (const state of [store.getState(), reloaded]) {
    const view = buildChatTimelineViewModel(state.timeline)
    const markup = renderToStaticMarkup(React.createElement(Timeline, {
      ...view, scrollContainerRef: { current: null }, notices: [], configuredProvidersCount: 1,
      liveExecutionTurns: state.liveExecution.turnsById, onContinueInterruptedTurn: () => {},
      onRetryMessage: () => {}, isStreaming: false,
    }))
    assert.match(markup, /Build the fixture dashboard/)
    assert.match(markup, /fixture dashboard is built; tests remain/)
    assert.match(markup, /limit of 200 tool rounds/)
    assert.match(markup, /interrupted-turn-continue/)
    assert.match(markup, /(?:aria-label="Retry"|>Retry<)/)
  }
})

test('a chat turn has no total cap on tool rounds by default', async () => {
  const { readFileSync } = await import('node:fs')
  const handler = readFileSync(new URL('../../src/main/ipc-handlers/chat-stream-handler.mjs', import.meta.url), 'utf8')
  assert.match(handler, /const MAX_TOOL_ROUNDS = Number\.POSITIVE_INFINITY/)
  assert.match(handler, /MAX_CONSECUTIVE_ERROR_ROUNDS = 3/)
  assert.match(handler, /MAX_CONSECUTIVE_IDENTICAL_TOOL_ROUNDS = 3/)
})
