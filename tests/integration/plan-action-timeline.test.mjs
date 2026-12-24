import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'
import { normalizeChatTurnOptions, persistTurnUserAction } from '../../src/main/ipc-handlers/chat-stream-handler-helpers.mjs'
import { executeSendMessage, buildTimelineBlocks } from '../../src/renderer/components/chat/chat-panel-helpers.mjs'
import { mapTimelineFromPersistedEvents } from '../../src/renderer/store/chat/timeline-hydration.mjs'
import { sanitizeHistoryMessageForModel } from '../../src/renderer/components/chat/chat-panel-attachment-utils.mjs'

const require = createRequire(import.meta.url)
const preload = require('../../src/preload/preload-normalizers.cjs')
after(closeViteSsrLoader)

test('timeline actions survive both normalizers without accepting arbitrary labels', () => {
  for (const normalize of [normalizeChatTurnOptions, preload.normalizeChatTurnOptions]) {
    for (const timelineAction of ['synthesize_direction', 'draft_plan', 'revise_plan', 'implement_plan', 'terminate_plan',
      'helpers_finished', 'command_finished', 'continue_helpers']) {
      assert.equal(normalize({ timelineAction }).timelineAction, timelineAction)
    }
    assert.equal(normalize({ timelineAction: 'arbitrary input' }).timelineAction, undefined)
  }
})

test('quiet Plan actions get a separate turn marker without changing model history', () => {
  const echoes = []
  let stream
  executeSendMessage({
    rawContent: 'Internal Plan action',
    selectedProvider: 'example', activeThreadId: 'thread',
    options: {
      echoUser: false, echoAssistant: false, omitTurnHistoryMessage: true,
      currentUserMessage: '',
      turnOptions: { timelineAction: 'draft_plan' },
    },
    getChatState: () => ({ messages: [{ role: 'user', content: 'Plan the feature' }] }),
    addUserMessage: (...args) => { echoes.push(args); return 'action-turn' },
    chatStream: (...args) => { stream = args },
  })
  assert.equal(echoes.length, 1)
  assert.equal(echoes[0][1].timelineAction, 'draft_plan')
  assert.equal(stream[7], 'action-turn')
  assert.equal(stream[8], '')
  assert.deepEqual(stream[2], [{ role: 'user', content: 'Plan the feature' }])
})

test('hydrated Plan action marker anchors its own card after the previous reply', () => {
  const mapped = mapTimelineFromPersistedEvents([
    { eventId: 1, kind: 'assistant_message', turnId: 'prior-turn', content: 'Plan direction', createdAt: 1000 },
    { eventId: 2, kind: 'turn_started', turnId: 'action-turn', createdAt: 2000, meta: { turnId: 'action-turn' } },
    { eventId: 3, kind: 'user_action', turnId: 'action-turn', createdAt: 2001, meta: { timelineAction: 'draft_plan' } },
    { eventId: 4, kind: 'turn_completed', turnId: 'action-turn', createdAt: 47000, meta: { turnId: 'action-turn' } },
  ])
  const blocks = buildTimelineBlocks(mapped.timeline)
  assert.equal(blocks[0].entry.message.content, 'Plan direction')
  assert.equal(blocks[1].entry.message.timelineAction, 'draft_plan')
  assert.equal(blocks[2].turnId, 'action-turn')
  assert.equal(mapped.liveExecution.turnsById['action-turn'].completedAt, 47000)
})

test('Plan actions persist as typed events and remain excluded from later model history', () => {
  const events = []
  persistTurnUserAction({
    persistTimelineEvent: (kind, payload) => events.push({ kind, ...payload }),
    timelineAction: 'implement_plan', threadId: 'thread', turnId: 'action-turn',
  })
  assert.equal(events[0].kind, 'user_action')
  assert.equal(events[0].turn, 'action-turn')
  assert.equal(events[0].meta.timelineAction, 'implement_plan')
  assert.equal(sanitizeHistoryMessageForModel({ role: 'user', content: 'You chose: Implement plan', timelineAction: 'implement_plan' }), null)
})

test('a Revise plan action keeps its review comments, bounded, through both normalizers and persistence', () => {
  const longInstruction = `Explain   the\nboundary ${'x'.repeat(500)}`
  const notes = [
    ...Array.from({ length: 25 }, (_, index) => ({ instruction: `Comment ${index}`, excerpt: 'A paragraph' })),
  ]
  const revise = { kind: 'revise_plan', planId: 'plan', requestId: 'req', expectedRevision: 3, expectedDirectionRevision: 0 }
  for (const normalize of [normalizeChatTurnOptions, preload.normalizeChatTurnOptions]) {
    const kept = normalize({ planAction: { ...revise, reviewNotes: notes } }).planAction.reviewNotes
    assert.equal(kept.length, 20)
    assert.deepEqual(kept[0], { instruction: 'Comment 0', excerpt: 'A paragraph' })
    const [long] = normalize({ planAction: { ...revise, reviewNotes: [{ instruction: longInstruction, blockText: 'b'.repeat(200) }, { instruction: '  ' }] } }).planAction.reviewNotes
    assert.equal(long.instruction.length, 400)
    assert.ok(long.instruction.startsWith('Explain the boundary x'))
    assert.equal(long.excerpt.length, 80)
    assert.equal(normalize({ planAction: { ...revise, kind: 'draft_plan', reviewNotes: notes } }).planAction.reviewNotes, undefined)
  }

  const events = []
  const persist = (kind, payload) => events.push({ kind, ...payload })
  persistTurnUserAction({ persistTimelineEvent: persist, timelineAction: 'revise_plan', reviewNotes: notes.slice(0, 2), threadId: 'thread', turnId: 'revise-turn' })
  persistTurnUserAction({ persistTimelineEvent: persist, timelineAction: 'implement_plan', reviewNotes: notes.slice(0, 2), threadId: 'thread', turnId: 'implement-turn' })
  persistTurnUserAction({ persistTimelineEvent: persist, timelineAction: 'revise_plan', reviewNotes: [], threadId: 'thread', turnId: 'empty-turn' })
  assert.deepEqual(events[0].meta.reviewNotes, notes.slice(0, 2))
  assert.equal(events[1].meta.reviewNotes, undefined)
  assert.equal(events[2].meta.reviewNotes, undefined)
})

test('the live Revise plan marker gets the review comments sent with the action', () => {
  const echoes = []
  const reviewNotes = [{ instruction: 'Explain the failure boundary.', excerpt: 'Preserve this paragraph.' }]
  executeSendMessage({
    rawContent: 'Internal Plan lifecycle action',
    selectedProvider: 'example', activeThreadId: 'thread',
    options: {
      echoUser: false, echoAssistant: false, omitTurnHistoryMessage: true, currentUserMessage: '',
      turnOptions: { timelineAction: 'revise_plan', planAction: { kind: 'revise_plan', reviewNotes } },
    },
    getChatState: () => ({ messages: [] }),
    addUserMessage: (...args) => { echoes.push(args); return 'revise-turn' },
    chatStream: () => {},
  })
  assert.equal(echoes[0][1].timelineAction, 'revise_plan')
  assert.deepEqual(echoes[0][1].reviewNotes, reviewNotes)
})

test('a Change direction keeps the words that asked for it in the thread, under its own label', async () => {
  const synthesize = { kind: 'synthesize_direction', planId: 'plan', requestId: 'req', expectedRevision: 3, expectedDirectionRevision: 1, expectedAnswerRevision: 0 }
  const notes = [{ instruction: 'Use a CLI flag instead of a config file.' }]
  for (const normalize of [normalizeChatTurnOptions, preload.normalizeChatTurnOptions]) {
    assert.equal(normalize({ planAction: { ...synthesize, reviewNotes: notes } }).planAction.reviewNotes[0].instruction, notes[0].instruction)
  }
  const events = []
  persistTurnUserAction({ persistTimelineEvent: (kind, event) => events.push(event), timelineAction: 'synthesize_direction', reviewNotes: notes, threadId: 'thread', turnId: 'turn' })
  assert.equal(events[0].meta.reviewNotes[0].instruction, notes[0].instruction)
  const { default: UserActionMarker } = await ssrLoadRendererModule('/components/chat/UserActionMarker.jsx')
  const changed = renderToStaticMarkup(React.createElement(UserActionMarker, { action: 'synthesize_direction', reviewNotes: notes }))
  assert.match(changed, /<div>Change direction<\/div>/)
  assert.match(changed, /Use a CLI flag instead of a config file\./)
  const answered = renderToStaticMarkup(React.createElement(UserActionMarker, {
    action: 'synthesize_direction', reviewNotes: [{ excerpt: 'Which way up?', instruction: 'Portrait' }],
  }))
  assert.match(answered, /Which way up\?/)
  assert.match(answered, /Portrait/)
  assert.doesNotMatch(answered, /Change direction|response sent/)
  // A retry sends no words of its own, so the marker keeps its line.
  assert.match(renderToStaticMarkup(React.createElement(UserActionMarker, { action: 'synthesize_direction' })), /Plan direction response sent/)
})

test('prompt-carrying timeline actions keep their model prompt while staying compact markers in UI', () => {
  const echoes = []
  let stream
  executeSendMessage({
    rawContent: 'Implement the approved Bosun architecture plan in order.',
    selectedProvider: 'example', activeThreadId: 'thread',
    options: {
      echoUser: false, currentUserMessage: '',
      turnOptions: { timelineAction: 'implement_plan' },
    },
    getChatState: () => ({ messages: [{ role: 'user', content: 'Draft Bosun plan' }] }),
    addUserMessage: (...args) => { echoes.push(args); return 'impl-turn' },
    chatStream: (...args) => { stream = args },
  })
  assert.equal(echoes[0][0], '', 'UI marker keeps empty display content')
  assert.equal(echoes[0][1].timelineAction, 'implement_plan')
  assert.equal(echoes[0][1].modelContent, 'Implement the approved Bosun architecture plan in order.')
  assert.equal(stream[2].at(-1).content, 'Implement the approved Bosun architecture plan in order.')

  const persisted = []
  persistTurnUserAction({
    persistTimelineEvent: (kind, payload) => persisted.push({ kind, ...payload }),
    timelineAction: 'implement_plan',
    content: 'Implement the approved Bosun architecture plan in order.',
    threadId: 'thread',
    turnId: 'impl-turn',
  })
  assert.equal(persisted[0].kind, 'user_action')
  assert.equal(persisted[0].role, 'user')
  assert.equal(persisted[0].content, 'Implement the approved Bosun architecture plan in order.')

  const mapped = mapTimelineFromPersistedEvents([
    { eventId: 10, kind: 'turn_started', turnId: 'impl-turn', createdAt: 1000, meta: { turnId: 'impl-turn' } },
    { eventId: 11, kind: 'user_action', role: 'user', turnId: 'impl-turn', createdAt: 1001,
      content: 'Implement the approved Bosun architecture plan in order.', meta: { timelineAction: 'implement_plan' } },
    { eventId: 12, kind: 'assistant_message', role: 'assistant', turnId: 'impl-turn', createdAt: 2000,
      content: 'Finished M1.', meta: { turnId: 'impl-turn' } },
  ])
  const actionMsg = mapped.messages.find((m) => m.timelineAction === 'implement_plan')
  assert.equal(actionMsg.content, '', 'hydrated UI marker keeps empty display content')
  assert.equal(actionMsg.modelContent, 'Implement the approved Bosun architecture plan in order.')
  assert.equal(actionMsg.sourceEventId, 11)
  const sanitized = sanitizeHistoryMessageForModel(actionMsg)
  assert.equal(sanitized.role, 'user')
  assert.equal(sanitized.content, 'Implement the approved Bosun architecture plan in order.')
  assert.equal(sanitized.addomHistory.sourceEventId, 11)
})
