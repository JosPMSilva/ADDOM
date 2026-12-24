// A wake turn (ADDOM starts it when background work ends) opens with ADDOM's notice. That row is no
// user request: it keeps the stored OpenAI response chain and is never read as the user's request,
// yet it still carries its turn's context, and the mark changes nothing on the prefix-cached routes.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import {
  APPLICATION_NOTICE_KIND, isApplicationNoticeMessage, isWakeTimelineAction, isWakeTurnOpenerMessage, markWakeTurnOpener,
} from '../../src/common/chat/turn-user-message.mjs'
import { resolveWakeTurnPayload } from '../../src/renderer/components/chat/use-background-helper-wake.mjs'
import { isOpenAINewUserTurn, isTurnContextOpener, prepareOpenAITurnMessages, applyOpenAITurnInstructions } from '../../src/main/api-clients/openai-turn-instructions.mjs'
import { prepareOpenAIContinuationMessages } from '../../src/main/api-clients/ai-provider-openai-runtime.mjs'
import { captureProviderRequest } from '../../src/main/api-clients/provider-request-capture.mjs'
import { findAnthropicTurnOpenerIndex } from '../../src/main/api-clients/anthropic-prompt-cache.mjs'
import { moveTurnContextToOpener } from '../../src/main/api-clients/provider-turn-state.mjs'
import { contextSourcesToHistory } from '../../src/main/chat/continuity/context-source-policy.mjs'
import { applyTurnOpeners } from '../../src/main/chat/turn-opener-history.mjs'
import { resolveDelegationRequestText } from '../../src/main/chat/delegation-turn-intent.mjs'
import { createOpenAIResponseMetaEmitter } from '../../src/main/chat/chat-stream-openai-round.mjs'
import { preparePreCallRoundContext } from '../../src/main/chat/chat-stream-precall-round.mjs'
import { createBaseArgs } from './chat-stream-precall-round-test-helpers.mjs'

const read = file => fs.readFileSync(path.resolve(file), 'utf8')
const commandWake = resolveWakeTurnPayload({ pending: ['job-1'], pendingKinds: { 'job-1': 'command' } })
const helperWake = resolveWakeTurnPayload({ pending: ['helper-1'], pendingKinds: { 'helper-1': 'helper' } })
const jobNotice = { role: 'user', content: '[ADDOM notice, not a message from the user: background commands you started have ended]\n- Job bg-1 exited with code 0.',
  addomHistory: { kind: APPLICATION_NOTICE_KIND, backgroundJobIds: ['bg-1'] } }
// The opener exactly as the renderer sends it (role and text), before ADDOM marks it.
const sentOpener = payload => ({ role: 'user', content: payload.text })
const priorTurn = [
  { role: 'system', content: 'You are ADDOM.' },
  { role: 'user', content: 'Delegate a review of stats.mjs and run the tests in the background.' },
  { role: 'assistant', content: 'Started the tests; I will report when they finish.' },
]

test('the wake opener as sent reads as a new user request; marked, it is ADDOM\'s notice', () => {
  for (const payload of [commandWake, helperWake]) {
    assert.ok(isWakeTimelineAction(payload.timelineAction))
    const unmarked = sentOpener(payload)
    // The wake text matches no notice label, so it looked like a request.
    assert.equal(isOpenAINewUserTurn(unmarked, jobNotice), true)
    const marked = markWakeTurnOpener(unmarked, payload.timelineAction)
    assert.equal(marked.addomHistory.kind, APPLICATION_NOTICE_KIND)
    assert.equal(marked.addomHistory.timelineAction, payload.timelineAction)
    assert.equal(isApplicationNoticeMessage(marked), true)
    assert.equal(isWakeTurnOpenerMessage(marked), true)
    assert.equal(isOpenAINewUserTurn(marked, jobNotice), false)
    assert.equal(isTurnContextOpener(marked, jobNotice), true)
  }
  // A plan action the user chose (Implement plan) stays the user's request.
  assert.equal(isWakeTimelineAction('implement_plan'), false)
  const implement = { role: 'user', content: 'Implement the approved plan.' }
  assert.equal(markWakeTurnOpener(implement, 'implement_plan'), implement)
})

test('the handler marks the incoming wake opener before anything reads it', () => {
  const handler = read('src/main/ipc-handlers/chat-stream-handler.mjs')
  assert.match(handler, /const messages = markIncomingWakeOpener\(incomingMessages, rawTurnOptions\?\.timelineAction\)/)
  assert.ok(handler.indexOf('markIncomingWakeOpener(incomingMessages') < handler.indexOf('resolveEffectiveTurnUserMessage({'))
})

test('an OpenAI API-key wake turn continues the stored chain with only its delta', () => {
  const history = [...priorTurn, jobNotice, markWakeTurnOpener(sentOpener(commandWake), commandWake.timelineAction)]
  const { messages, openAIContext } = prepareOpenAIContinuationMessages(history, {
    threadId: '', openai: { previousResponseId: 'resp_prev', conversationId: '' },
  })
  assert.equal(openAIContext.previousResponseId, 'resp_prev')
  assert.equal(openAIContext.instructionCount, 0)
  assert.deepEqual(messages.map(row => row.role), ['user', 'user'])
  assert.equal(messages[0], jobNotice)
  assert.equal(messages[1].content, commandWake.text)

  // A real user request still starts over from ADDOM's history.
  const userTurn = [...priorTurn, { role: 'user', content: 'Now explain the result.' }]
  const reset = prepareOpenAIContinuationMessages(userTurn, { threadId: '', openai: { previousResponseId: 'resp_prev' } })
  assert.equal(reset.openAIContext.previousResponseId, '')
})

test('the wake opener carries its turn context and is not read as the user\'s request', () => {
  const opener = markWakeTurnOpener(sentOpener(helperWake), helperWake.timelineAction)
  const system = { role: 'system', content: 'You are ADDOM.', addomTurnContext: { date: '2026-12-02' } }
  const prepared = prepareOpenAITurnMessages([system, ...priorTurn.slice(1), jobNotice, opener])
  const last = prepared.at(-1)
  assert.equal(last.addomHistory.turnContextCaptured, true)
  assert.match(JSON.stringify(last.content), /2026-12-02/)
  assert.equal(prepared[1].addomHistory?.turnContextCaptured, undefined)

  // Readers of "the user's request" (compaction goal, echo check, delegation routing) skip the notice.
  const history = [...priorTurn, jobNotice, opener]
  assert.equal(resolveDelegationRequestText('', { history }), priorTurn[1].content)
  const latest = [...history].reverse().find(entry => entry?.role === 'user' && !isApplicationNoticeMessage(entry))
  assert.equal(latest, priorTurn[1])
})

test('an automatic compaction before a wake turn clears the chain and reports why on that round', async () => {
  const invalidated = []
  const { args } = createBaseArgs({
    continuityRuntime: { async applyBeforeModelCall() { return { history: [], compaction: { checkpointCommitted: true, compacted: true } } } },
    invalidateOpenAIThreadState: (threadId, reason) => invalidated.push([threadId, reason]),
  })
  const result = await preparePreCallRoundContext(args)
  assert.deepEqual(invalidated, [['thread-precall', 'automatic_compaction']])
  assert.equal(result.openAIContinuation?.previousResponseId, '')
  assert.equal(result.openAIContinuation?.invalidReason, 'automatic_compaction')

  const events = []
  const emit = createOpenAIResponseMetaEmitter({
    activeThreadId: 'thread-wake', activeTurnId: 'turn-wake', providerId: 'openai', model: 'gpt-6-luna', round: 1,
    openAIContinuation: result.openAIContinuation, send: () => {}, persistTimelineEvent: (kind, payload) => events.push({ kind, payload }),
  })
  emit({ responseId: 'resp_after', previousResponseIdSent: '' })
  const status = events.find(event => event.kind === 'openai_continuity_status')
  assert.equal(status.payload.meta.chainInvalidReason, 'automatic_compaction')
  assert.equal(status.payload.meta.previousResponseIdUsed, '')
})

test('a manual /compact names its reason on the in-memory continuation too', () => {
  const source = read('src/main/chat/chat-stream-precall-round.mjs')
  assert.match(source, /if \(manual\?\.compacted && effectiveOpenAIContinuation\) \{\s*effectiveOpenAIContinuation = \{ \.\.\.effectiveOpenAIContinuation, previousResponseId: '', conversationId: '', invalidReason: 'manual_compaction' \}/)
})

test('a replayed wake user_action keeps its notice mark and its captured turn context', () => {
  const sources = [
    { kind: 'user_message', role: 'user', content: priorTurn[1].content, turnId: 'turn-1', eventId: 1 },
    { kind: 'assistant_final', role: 'assistant', content: priorTurn[2].content, turnId: 'turn-1', eventId: 2 },
    { kind: 'user_action', role: 'user', content: commandWake.text, turnId: 'turn-2', eventId: 3, meta: { timelineAction: 'command_finished' } },
    { kind: 'user_action', role: 'user', content: 'Implement the approved plan.', turnId: 'turn-3', eventId: 4, meta: { timelineAction: 'implement_plan' } },
  ]
  const rows = contextSourcesToHistory(sources)
  const wake = rows.find(row => row.addomHistory?.turnId === 'turn-2')
  const implement = rows.find(row => row.addomHistory?.turnId === 'turn-3')
  assert.equal(wake.addomHistory.kind, APPLICATION_NOTICE_KIND)
  assert.equal(wake.addomHistory.timelineAction, 'command_finished')
  assert.equal(isWakeTurnOpenerMessage(wake), true)
  assert.equal(implement.addomHistory.kind, undefined)
  assert.equal(isOpenAINewUserTurn(implement), true)

  const snapshot = { message: { role: 'user', content: [{ type: 'text', text: commandWake.text }, { type: 'text', text: 'turn context: date 2026-12-02' }],
    addomHistory: { turnId: 'turn-2', turnContextCaptured: true, turnContextFields: { date: '2026-12-02' } } } }
  const replayed = applyTurnOpeners(rows, [snapshot]).find(row => row.addomHistory?.turnId === 'turn-2')
  assert.equal(replayed.addomHistory.turnContextCaptured, true)
  assert.equal(replayed.addomHistory.kind, APPLICATION_NOTICE_KIND)
  assert.match(JSON.stringify(replayed.content), /date 2026-12-02/)
})

test('the mark changes nothing for Anthropic, Gemini or DeepSeek opener and cache placement', () => {
  const unmarked = sentOpener(commandWake)
  const marked = markWakeTurnOpener(unmarked, commandWake.timelineAction)
  const system = { role: 'system', content: 'You are ADDOM.\nterminal_tool_cycles=3' }
  for (const prefix of [priorTurn.slice(1), [{ role: 'user', content: '[ADDOM checkpoint summary]', addomContext: { kind: 'checkpoint_summary' } }]]) {
    const plain = [system, ...prefix, jobNotice, unmarked]
    const withMark = [system, ...prefix, jobNotice, marked]
    assert.equal(findAnthropicTurnOpenerIndex(withMark), findAnthropicTurnOpenerIndex(plain))
    const strip = rows => rows.map(({ role, content }) => ({ role, content }))
    assert.deepEqual(strip(moveTurnContextToOpener(withMark)), strip(moveTurnContextToOpener(plain)))
    // The turn context lands on the wake opener itself, never on an earlier request.
    const moved = moveTurnContextToOpener(withMark)
    assert.match(JSON.stringify(moved.at(-1).content), /terminal_tool_cycles=3/)
    assert.doesNotMatch(JSON.stringify(moved.slice(0, -1)), /terminal_tool_cycles=3/)
  }
})

test('a chained wake turn keeps `instructions` identical to full replay even with a post-assistant execution note', async () => {
  const baseSystem = { role: 'system', content: 'You are ADDOM.\n\n[ADDOM Runtime Context]\nPlatform: win32' }
  const midTurnNote = { role: 'system', content: 'Earlier mid-turn recovery note.', addomContext: { kind: 'tool_recovery_note' } }
  const sxNote = {
    role: 'system',
    content: 'ADDOM prior-turn context (application records, not assistant-authored text):\nActions: run_command Start-Sleep 20',
    addomHistory: { contextKind: 'execution_evidence', turnId: 'turn-1', sourceEventId: 101 },
  }
  const history = [
    baseSystem,
    { role: 'user', content: priorTurn[1].content, addomHistory: { turnId: 'turn-1', turnContextCaptured: true, turnContextFields: { date: '2026-12-02' } } },
    midTurnNote,
    { role: 'assistant', content: priorTurn[2].content, addomHistory: { turnId: 'turn-1', sourceEventId: 101 } },
    sxNote,
    jobNotice,
    markWakeTurnOpener(sentOpener(commandWake), commandWake.timelineAction),
  ]

  for (const transportMode of ['responses_stream', 'responses_websocket_experimental']) {
    const common = {
      providerId: 'openai',
      apiKey: 'sk-test-fake',
      model: 'gpt-6-luna',
      providerRuntimeSettings: { transportMode, reasoningEffort: 'high', promptCachingEnabled: true, usePreviousResponseId: true },
      tools: {},
      messages: history,
    }
    const full = await captureProviderRequest({
      ...common,
      requestContext: { projectId: 'p1', threadId: 'th1', turnId: 'turn-2', mode: 'execute', turnState: '[Turn State]\nMode: Execute', openai: { store: true, previousResponseId: '' } },
    })
    const chained = await captureProviderRequest({
      ...common,
      requestContext: { projectId: 'p1', threadId: 'th1', turnId: 'turn-2', mode: 'execute', turnState: '[Turn State]\nMode: Execute', openai: { store: true, previousResponseId: 'resp_prev_123' } },
    })
    assert.equal(chained.body.previous_response_id, 'resp_prev_123', `${transportMode}: keeps previous_response_id`)
    assert.equal(full.body.instructions, undefined, `${transportMode}: full replay omits top-level instructions`)
    assert.equal(chained.body.instructions, undefined, `${transportMode}: chained wake omits top-level instructions`)
    assert.equal(full.body.input[0].role, 'developer', `${transportMode}: full replay places host instructions at input[0]`)
    assert.match(full.body.input[0].content, /You are ADDOM\./, `${transportMode}: full replay carries host text in input[0]`)
    assert.equal(chained.body.input.some(item => String(item?.content || '').includes('You are ADDOM.')), false,
      `${transportMode}: chained wake does not re-send host instructions already stored in the response chain`)
    assert.equal(chained.body.input[0].content, sxNote.content, `${transportMode}: post-assistant execution note stays in input[0]`)
    assert.ok(['developer', 'system'].includes(chained.body.input[0].role), `${transportMode}: sx note stays a developer/system input item`)
  }
})

test('applyOpenAITurnInstructions honors instructionCount and instruction-only deltas disable chaining', () => {
  const body = applyOpenAITurnInstructions({
    model: 'gpt-6-luna',
    input: [
      { role: 'system', content: 'Host instructions\n[ADDOM Runtime Context]\nterminal_tool_cycles=2' },
      { role: 'system', content: 'Post-assistant execution note' },
      { role: 'user', content: [{ type: 'input_text', text: 'Wake notice' }] },
    ],
  }, { instructionCount: 1 })
  assert.equal(body.input.length, 3)
  assert.equal(body.input[0].role, 'developer')
  assert.equal(body.input[0].content, 'Host instructions\n[ADDOM Runtime Context]')
  assert.equal(body.input[1].role, 'system')
  assert.equal(body.input[1].content, 'Post-assistant execution note')
  assert.match(body.instructions, /terminal_tool_cycles=2/)

  // With instructionCount: 0 (chained delta), leading notes stay untouched while breakpoints still apply.
  const chained = applyOpenAITurnInstructions({
    model: 'gpt-6.2-sol',
    previous_response_id: 'resp_prev',
    input: [
      { role: 'developer', content: 'Post-assistant execution note' },
      { role: 'user', content: [{ type: 'input_text', text: 'Wake notice' }, { type: 'input_text', text: '[ADDOM CURRENT TURN CONTEXT]\nctx' }] },
    ],
  }, { instructionCount: 0 })
  assert.equal(chained.instructions, undefined)
  assert.equal(chained.input[0].content, 'Post-assistant execution note')
  assert.deepEqual(chained.input[1].content[0].prompt_cache_breakpoint, { mode: 'explicit' })

  // Without any user or tool row after the last assistant, an sx note alone cannot chain.
  const sxOnly = [
    ...priorTurn,
    { role: 'system', content: 'ADDOM prior-turn context', addomHistory: { contextKind: 'execution_evidence' } },
  ]
  const fallback = prepareOpenAIContinuationMessages(sxOnly, { threadId: '', openai: { store: true, previousResponseId: 'resp_prev' } })
  assert.equal(fallback.openAIContext.previousResponseId, '')
  assert.equal(fallback.openAIContext.instructionCount, 1)
})
