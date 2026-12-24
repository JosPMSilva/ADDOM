import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createSharedStreamWithTools, __setSharedStreamTextForTests, __resetSharedStreamTextForTests }
  from '../../src/main/api-clients/ai-provider-adapter-core.mjs'
import deepseekAdapter from '../../src/main/api-clients/ai-provider-deepseek.mjs'
import openaiAdapter from '../../src/main/api-clients/ai-provider-openai.mjs'
import geminiAdapter from '../../src/main/api-clients/ai-provider-gemini.mjs'
import anthropicAdapter from '../../src/main/api-clients/ai-provider-anthropic.mjs'
import { __resetChainTurnStatesForTests } from '../../src/main/api-clients/provider-turn-state.mjs'
import { emitUsageEvent } from '../../src/main/chat/chat-compaction-events.mjs'
import { buildChatUsagePayload } from '../../src/main/chat/chat-usage-payload.mjs'
import { publicDispatchEnvelope, createDispatchEnvelopeObserver } from '../../src/main/chat/dispatch-envelope-events.mjs'
import { __resetStoredDispatchesForTests, manifestEntry } from '../../src/main/chat/dispatch-manifest-store.mjs'
import { ANCHOR_MATCH, anchoredEnvelopeCount, anchoredReplyTokens } from '../../src/main/chat/context-count-anchor.mjs'
import { countEnvelopeLayered, countSourceConfidence, measurePendingDispatch } from '../../src/main/chat/context-count-layers.mjs'
import { estimateDispatchedPromptOccupancy } from '../../src/main/chat/context-occupancy-estimator.mjs'
import { estimateSingleTurnCost } from '../../src/main/chat/chat-cost-estimator.mjs'
import { buildCompactionUsageRefreshPayload } from '../../src/main/chat/chat-compaction-usage-refresh.mjs'
import { captureNativeToolParts, nativeCaptureRoute } from '../../src/main/chat/native-tool-capture.mjs'
import { countContextEnvelope } from '../../src/main/chat/continuity/context-assembly.mjs'
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-count-anchor-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, appendEvent, listTimeline } = await import('../../src/main/workspace/workspace-store.mjs')
const { createCanonicalRootEventWriter } = await import('../../src/main/chat/canonical-root-event-writer.mjs')
const { measuredRequest, resolveThreadCountAnchor } = await import('../../src/main/chat/context-count-anchor-store.mjs')
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })
test.afterEach(() => { __resetStoredDispatchesForTests(); __resetSharedStreamTextForTests(); __resetChainTurnStatesForTests() })

const deepseek = { providerId: 'deepseek', model: 'deepseek-chat', authMethod: 'api_key' }
const plan = { providerId: 'openai', model: 'gpt-6-luna', authMethod: 'chatgpt_plan' }
const prose = 'The reviewer documented architectural considerations, implementation tradeoffs and verification. '
const tools = { read_file: { description: 'Read a file.', inputSchema: { jsonSchema: { type: 'object', properties: { path: { type: 'string' } } } } } }

function thread(name) {
  const threadId = registerProject(path.join(scratch, name)).activeThread.id
  const user = appendEvent(threadId, { kind: 'user_message', role: 'user', turnId: 'turn-1', content: prose.repeat(300) })
  const userId = Number(user.eventId)
  const history = [{ role: 'system', content: 'Fixed host instruction.' },
    { role: 'user', content: prose.repeat(300), addomHistory: { turnId: 'turn-1', sourceEventId: userId } }]
  return { threadId, history }
}

// One request as the stream records it: the dispatch row from the observer,
// then the usage row carrying the provider's input for that request.
function recordRequest(f, { messages, route = deepseek, turnId = 'turn-1', ratio = 0.82, providerTokens = null, outputTokens = 500,
  reasoningTokens = 100, requestTools = {}, requestContext = null } = {}) {
  const snapshot = { ...measurePendingDispatch(messages, requestTools, { ...route, threadId: f.threadId, requestContext }), turnId }
  const writer = createCanonicalRootEventWriter({ threadId: f.threadId, turnId, send: () => {} })
  writer.persistTimelineEvent.commitAndProject = writer.commitAndProject
  createDispatchEnvelopeObserver({ threadId: f.threadId, persistTimelineEvent: writer.persistTimelineEvent })(snapshot)
  const inputTokens = providerTokens ?? Math.round(snapshot.inputTokens * ratio)
  emitUsageEvent({ send: () => {}, persistTimelineEvent: writer.persistTimelineEvent, usagePayload: buildChatUsagePayload({
    providerId: route.providerId, model: route.model, authMethod: route.authMethod, threadId: f.threadId, turnId, providerUsageAvailable: true,
    usage: { inputTokens, outputTokens, reasoningTokens, totalTokens: inputTokens + outputTokens,
      ...(route.providerId === 'anthropic' ? { raw: { input_tokens: inputTokens, output_tokens: outputTokens } } : {}) },
    providerResponseMeta: { dispatchEnvelope: publicDispatchEnvelope(snapshot) } }) })
  const usage = listTimeline(f.threadId).filter(row => row.kind === 'chat_usage').at(-1)
  return { snapshot, usage, providerTokens: usage.meta.providerOccupancyTokens }
}
const reply = (f, kind = 'assistant_final', turnId = 'turn-1', content = 'The answer is ready.') => {
  const event = appendEvent(f.threadId, { kind, role: 'assistant', turnId, content })
  return Number(event.eventId)
}
const answer = (id, extra = {}) => ({ role: 'assistant', content: 'The answer is ready.',
  addomHistory: { turnId: 'turn-1', sourceEventId: id, ...extra } })
const nextUser = { role: 'user', content: 'Please continue with the second part.' }
const count = (messages, anchor, route = deepseek, options = {}) => countEnvelopeLayered({ messages, tools: options.tools || {},
  route: { ...route, requestContext: options.requestContext || null }, anchor })
// What the count adds to the measured input: the estimate now less the
// estimate of the measured request, without the reply's own estimate.
const change = (messages, snapshot, replyIds, route = deepseek, options = {}) => {
  const current = measurePendingDispatch(messages, options.tools || {}, { ...route, requestContext: options.requestContext || null })
  const replyEstimate = current.manifest.filter(entry => replyIds.includes(Number(entry.sourceId)) && entry.r.startsWith('a'))
    .reduce((total, entry) => total + entry.e, 0)
  return current.inputTokens - snapshot.inputTokens - replyEstimate
}

test('an appended turn counts the provider input, the reply as reported and the estimated change', () => {
  const f = thread('append')
  const { snapshot, providerTokens } = recordRequest(f, { messages: f.history })
  const replyId = reply(f)
  const anchor = resolveThreadCountAnchor({ threadId: f.threadId, ...deepseek })
  assert.deepEqual(anchor.replyEventIds, [replyId])
  assert.equal(anchor.providerTokens, providerTokens)
  assert.equal(anchor.estimateTokens, snapshot.inputTokens)
  const next = [...f.history, answer(replyId, { executionNote: 'Tool read_file returned 40 lines.' }), nextUser]
  const counted = count(next, anchor)
  assert.equal(counted.countSource, 'anchored')
  assert.equal(counted.countAnchor.match, ANCHOR_MATCH.measured)
  assert.equal(counted.countAnchor.replyTokens, 400, 'reasoning that is not replayed is not counted')
  assert.equal(counted.tokens, providerTokens + 400 + change(next, snapshot, [replyId]))
  assert.ok(counted.countAnchor.changeEstimateTokens > 0)
  assert.equal(counted.estimateTokens, measurePendingDispatch(next, {}, deepseek).inputTokens, 'the estimate is always reported')
  assert.equal(countSourceConfidence(counted.countSource), 'calibrated_estimate')
})

test('a reply that carries its reasoning replays all of its output', () => {
  const anchor = { outputTokens: 500, reasoningTokens: 120 }
  assert.equal(anchoredReplyTokens(anchor, [{ r: 'a' }]), 380)
  assert.equal(anchoredReplyTokens(anchor, [{ r: 'ar' }]), 500)
  assert.equal(anchoredReplyTokens({ outputTokens: 50, reasoningTokens: 90 }, [{ r: 'a' }]), 0)
})

// Built from a measured DeepSeek pair: a request of 25,292 input tokens whose
// reply had 5,198 output tokens (2,216 of them reasoning), then a short new
// request that the provider counted at 30,572. DeepSeek sends the reply's
// reasoning back as reasoning_content, and counts it.
test('deepseek: the reply counts as the provider counts it, reasoning included', () => {
  const route = { providerId: 'deepseek', model: 'deepseek-flash', authMethod: 'api_key' }
  const f = thread('deepseek-measured')
  f.history.push({ role: 'assistant', content: prose.repeat(720) })
  const { providerTokens } = recordRequest(f, { messages: f.history, route, providerTokens: 25_292,
    outputTokens: 5_198, reasoningTokens: 2_216 })
  assert.equal(providerTokens, 25_292)
  const text = prose.repeat(20)
  const replyId = reply(f, 'assistant_message', 'turn-1', text)
  const native = captureNativeToolParts({ role: 'assistant', content: [{ type: 'reasoning', text: 'Weighing the options. '.repeat(40) },
    { type: 'text', text }] }, nativeCaptureRoute(route))
  const replied = { role: 'assistant', content: [{ type: 'text', text }], addomHistory: { turnId: 'turn-1', sourceEventId: replyId },
    addomToolCapture: { version: 1, route: nativeCaptureRoute(route), native } }
  const next = [...f.history, replied, { role: 'user', content: 'Thanks. Now compare the two approaches in a short table, '
    + 'with one row per tradeoff, and say which one you would ship first.' }]
  const anchor = resolveThreadCountAnchor({ threadId: f.threadId, ...route })
  const counted = count(next, anchor, route)
  const wire = measurePendingDispatch(next, {}, route).manifest.find(entry => entry.sourceId === String(replyId))
  assert.equal(wire.r, 'ar', 'the reply is flagged from the reasoning the request sends back')
  assert.equal(counted.countSource, 'anchored', counted.anchorFallbackReason)
  assert.equal(counted.countAnchor.replyTokens, 5_198)
  assert.ok(Math.abs(counted.tokens - 30_572) / 30_572 <= 0.01, `anchored ${counted.tokens} vs measured 30572`)
  const empty = manifestEntry({ role: 'assistant', content: 'Done.' }, { role: 'assistant', content: 'Done.',
    providerOptions: { openaiCompatible: { reasoning_content: '' } } }, { reasoningReplay: { providerNamespace: 'openaiCompatible', field: 'reasoning_content' } })
  assert.equal(empty.r, 'a')
})

test('a tool round anchors on the tool call as its reply and estimates the result', () => {
  const f = thread('tool-round')
  const { snapshot, providerTokens } = recordRequest(f, { messages: f.history, reasoningTokens: 0, outputTokens: 60 })
  const pendingId = reply(f, 'tool_pending', 'turn-1', '')
  const next = [...f.history,
    { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'call-1', toolName: 'read_file', input: { path: 'a.txt' } }],
      addomHistory: { turnId: 'turn-1', sourceEventId: pendingId } },
    { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'call-1', toolName: 'read_file', output: { type: 'text', value: 'file body '.repeat(40) } }] }]
  const anchor = resolveThreadCountAnchor({ threadId: f.threadId, ...deepseek })
  assert.deepEqual(anchor.replyEventIds, [pendingId])
  const counted = count(next, anchor)
  const result = measurePendingDispatch(next, {}, deepseek).manifest.find(entry => entry.identity === 'result:call-1')
  assert.equal(counted.countSource, 'anchored')
  assert.equal(counted.tokens, providerTokens + 60 + change(next, snapshot, [pendingId]))
  assert.ok(Math.abs(counted.countAnchor.changeEstimateTokens - result.e) <= result.e * 0.15,
    `the change is the tool result (${counted.countAnchor.changeEstimateTokens} vs ${result.e})`)
})

test('a change before the reply is priced by the estimate, not refused', () => {
  const f = thread('changes')
  const { snapshot, providerTokens } = recordRequest(f, { messages: f.history })
  const replyId = reply(f)
  const anchor = resolveThreadCountAnchor({ threadId: f.threadId, ...deepseek })
  const next = [...f.history, answer(replyId), nextUser]
  const base = count(next, anchor)
  const system = [{ role: 'system', content: `Fixed host instruction. ${prose.repeat(20)}` }, ...next.slice(1)]
  const longer = count(system, anchor)
  assert.equal(longer.countSource, 'anchored')
  assert.equal(longer.tokens, providerTokens + 400 + change(system, snapshot, [replyId]))
  assert.ok(longer.tokens > base.tokens, 'a longer system prompt counts more')
  const withTools = count(next, anchor, deepseek, { tools })
  assert.equal(withTools.countSource, 'anchored')
  assert.ok(withTools.tokens > base.tokens, 'added tools count')
  const trimmed = [next[0], { ...next[1], content: prose.repeat(100) }, ...next.slice(2)]
  const shorter = count(trimmed, anchor)
  assert.equal(shorter.countSource, 'anchored')
  assert.ok(shorter.tokens < base.tokens, 'a shortened row counts less')
})

test('another route, a missing reply or another checkpoint falls back to the estimate', () => {
  const f = thread('fallbacks')
  recordRequest(f, { messages: f.history })
  const replyId = reply(f)
  const anchor = resolveThreadCountAnchor({ threadId: f.threadId, ...deepseek })
  const next = [...f.history, answer(replyId), nextUser]
  const fallback = (messages, route = deepseek, useAnchor = anchor) => {
    const counted = count(messages, useAnchor, route)
    assert.equal(counted.countSource, 'estimate')
    assert.equal(counted.tokens, counted.estimateTokens)
    return counted.anchorFallbackReason
  }
  assert.equal(fallback(next, { ...deepseek, model: 'deepseek-reasoner' }), 'route_mismatch')
  assert.equal(fallback([...f.history, nextUser]), 'reply_not_in_envelope', 'a rewind took the reply out')
  assert.equal(fallback(next, deepseek, { ...anchor, checkpointId: 'context_other' }), 'checkpoint_changed')
  const summarized = [f.history[0], { role: 'user', content: 'Summary.', addomContext: { kind: 'checkpoint_summary', checkpointId: 'context_new' } },
    answer(replyId), nextUser]
  assert.equal(fallback(summarized), 'checkpoint_changed', 'a kept reply under a new checkpoint does not anchor')
  assert.equal(count(next, null).countSource, 'estimate')
  assert.equal(anchoredEnvelopeCount({ anchor: null, current: measurePendingDispatch(next, {}, deepseek) }).reason, 'anchor_unavailable')
})

test('a worker anchor without reply events keeps its reply at the estimate', () => {
  const history = thread('worker').history
  const measured = measurePendingDispatch(history, {}, deepseek)
  const current = measurePendingDispatch([...history, { role: 'assistant', content: 'Worker reply.' }, nextUser], {}, deepseek)
  const anchor = { ...deepseek, providerTokens: 9000, estimateTokens: measured.inputTokens, outputTokens: 50, reasoningTokens: 0,
    checkpointId: '', replyEventIds: null }
  const counted = anchoredEnvelopeCount({ anchor, current })
  assert.equal(counted.countSource, 'anchored')
  assert.equal(counted.tokens, 9000 + current.inputTokens - measured.inputTokens)
})

test('the anchor is the newest measurement on this route since the last checkpoint', () => {
  const f = thread('routes')
  recordRequest(f, { messages: f.history })
  const deepseekReply = reply(f)
  assert.equal(resolveThreadCountAnchor({ threadId: f.threadId, ...deepseek, authMethod: 'account' }), null)
  assert.equal(resolveThreadCountAnchor({ threadId: f.threadId, ...plan }), null, 'a route with no measurement estimates')
  const other = { providerId: 'openai', model: 'gpt-6-luna', authMethod: 'api_key' }
  recordRequest(f, { messages: [...f.history, answer(deepseekReply), nextUser], route: other, turnId: 'turn-2' })
  reply(f, 'assistant_final', 'turn-2', 'Answer on the other route.')
  // Back on the first route: its own measurement still holds its part.
  const back = resolveThreadCountAnchor({ threadId: f.threadId, ...deepseek })
  assert.equal(back.providerId, 'deepseek')
  assert.deepEqual(back.replyEventIds, [deepseekReply])
  assert.equal(resolveThreadCountAnchor({ threadId: f.threadId, ...other }).providerId, 'openai')
  // A skipped manual compaction leaves the anchor; a committed one starts over.
  appendEvent(f.threadId, { kind: 'context_compacted', role: 'system', turnId: 'turn-2', content: 'Skipped.', meta: { status: 'skipped' } })
  assert.equal(resolveThreadCountAnchor({ threadId: f.threadId, ...deepseek }).providerId, 'deepseek')
  appendEvent(f.threadId, { kind: 'context_compacted', role: 'system', turnId: 'turn-2', content: 'Compacted.', meta: { state: 'committed' } })
  assert.equal(resolveThreadCountAnchor({ threadId: f.threadId, ...deepseek }), null)
  assert.equal(resolveThreadCountAnchor({ threadId: 'no-such-thread', ...deepseek }), null)
})

test('a switch back counts the other route\'s rows as estimated change', () => {
  const f = thread('switch-back')
  const { snapshot, providerTokens } = recordRequest(f, { messages: f.history, reasoningTokens: 0 })
  const firstReply = reply(f)
  const other = { providerId: 'openai', model: 'gpt-6-luna', authMethod: 'api_key' }
  const onOther = [...f.history, answer(firstReply), { role: 'user', content: prose.repeat(40) }]
  recordRequest(f, { messages: onOther, route: other, turnId: 'turn-2' })
  const otherReply = reply(f, 'assistant_final', 'turn-2', prose.repeat(30))
  const back = [...onOther, { role: 'assistant', content: prose.repeat(30), addomHistory: { turnId: 'turn-2', sourceEventId: otherReply } }, nextUser]
  const anchor = resolveThreadCountAnchor({ threadId: f.threadId, ...deepseek })
  const counted = count(back, anchor)
  assert.equal(counted.countSource, 'anchored')
  assert.equal(counted.tokens, providerTokens + 500 + change(back, snapshot, [firstReply]))
  const otherRows = measurePendingDispatch(back, {}, deepseek).manifest.slice(-3).reduce((total, entry) => total + entry.e, 0)
  assert.ok(counted.tokens >= providerTokens + 500 + otherRows - 64, 'the other route\'s rows are all counted')
})

test('the latest measurement anchors even when the provider counted far above the estimate', () => {
  const f = thread('high-ratio')
  recordRequest(f, { messages: f.history, ratio: 0.9 })
  recordRequest(f, { messages: f.history, turnId: 'turn-2', ratio: 15 })
  const anchor = resolveThreadCountAnchor({ threadId: f.threadId, ...deepseek })
  assert.equal(anchor.turnId, 'turn-2', 'an older, smaller measurement is not taken instead')
  const usage = listTimeline(f.threadId).filter(row => row.kind === 'chat_usage').at(-1)
  assert.equal(measuredRequest(usage.meta).providerTokens, anchor.providerTokens)
})

test('the occupancy, turn cost and compaction refresh carry the anchored count and its source', () => {
  const f = thread('consumers')
  const { providerTokens } = recordRequest(f, { messages: f.history })
  const replyId = reply(f)
  const anchor = resolveThreadCountAnchor({ threadId: f.threadId, ...deepseek })
  const next = [...f.history, answer(replyId), nextUser]
  const layered = count(next, anchor)
  const occupancy = estimateDispatchedPromptOccupancy({ history: next, ...deepseek, countAnchor: anchor, threadId: f.threadId })
  assert.equal(occupancy.tokenEstimate, layered.tokens)
  assert.equal(occupancy.countSource, 'anchored')
  assert.equal(occupancy.occupancyConfidence, 'calibrated_estimate')
  assert.equal(occupancy.diagnostics.countAnchor.providerTokens, providerTokens)
  assert.equal(occupancy.diagnostics.envelopeEstimateTokens, layered.estimateTokens)
  const plain = estimateDispatchedPromptOccupancy({ history: next, ...deepseek })
  assert.equal(plain.countSource, 'estimate')
  assert.equal(plain.occupancyConfidence, 'rough_estimate')
  const cost = estimateSingleTurnCost({ ...deepseek, history: next, countAnchor: anchor, threadId: f.threadId })
  assert.equal(cost.estimatedInputTokens, layered.tokens)
  assert.equal(cost.inputCountSource, 'anchored')
  const refresh = buildCompactionUsageRefreshPayload({ modelLimit: 100000, estimatedAfterTokens: 20000, strategy: 'local_summary',
    scope: 'partial_reduce', compactionSource: 'local', status: 'applied', countSource: 'anchored' })
  assert.equal(refresh.occupancyConfidence, 'calibrated_estimate')
  assert.equal(refresh.countSource, 'anchored')
})

// The plan route replays each earlier turn's encrypted reasoning, which the
// rows rebuilt from stored events carry only as a capture. The live turn's
// rows carry theirs in the history itself. The count must be of the request
// as sent either way: before the first checkpoint, on a reasoning-heavy
// thread that crossed a turn, the count follows the provider.
const encrypted = n => ({ type: 'reasoning', text: '', providerOptions: { openai: { itemId: `rs_${n}`, reasoningEncryptedContent: 'gAAAAB'.repeat(4000) + n } } })
const planCall = n => ({ type: 'tool-call', toolCallId: `call_${n}`, toolName: 'read_file', input: { path: `f${n}.txt` },
  providerOptions: { openai: { itemId: `fc_${n}` } } })
const planResult = n => ({ role: 'tool', content: [{ type: 'tool-result', toolCallId: `call_${n}`, toolName: 'read_file',
  output: { type: 'text', value: `body ${n} `.repeat(200) } }] })
// An earlier turn's tool row, as rebuilt from its stored event.
function storedPlanRow(f, n, turnId) {
  const sourceEventId = reply(f, 'tool_pending', turnId, '')
  const native = captureNativeToolParts({ role: 'assistant', content: [encrypted(n), planCall(n)] }, nativeCaptureRoute(plan))
  return { row: { role: 'assistant', content: [planCall(n)], addomHistory: { turnId, sourceEventId },
    addomToolCapture: { version: 1, route: nativeCaptureRoute(plan), native, nativeReasoning: { version: 1, state: 'captured' } } }, sourceEventId }
}
// The live turn's tool row, as the model step leaves it in the history.
function livePlanRow(f, n, turnId) {
  const sourceEventId = reply(f, 'tool_pending', turnId, '')
  return { row: { role: 'assistant', content: [encrypted(n), planCall(n)], addomHistory: { turnId, sourceEventId } }, sourceEventId }
}

test('plan route: reasoning-heavy history across a turn counts as the provider does, before any checkpoint', () => {
  const f = thread('plan-cross-turn')
  const earlier = []
  for (let n = 0; n < 6; n++) earlier.push(storedPlanRow(f, n, 'turn-1').row, planResult(n))
  const opener = { role: 'user', content: 'Second task.', addomHistory: { turnId: 'turn-2', sourceEventId: reply(f, 'user_message', 'turn-2', 'Second task.') } }
  const live = livePlanRow(f, 6, 'turn-2')
  const history = [...f.history, ...earlier, opener, live.row, planResult(6)]
  const prepared = measurePendingDispatch(history, {}, plan)
  const replayed = prepared.manifest.filter(entry => entry.r.includes('r')).length
  assert.equal(replayed, 7, 'every earlier turn\'s reasoning and the live turn\'s go out with the request')
  assert.equal(countContextEnvelope(history, {}, plan), prepared.inputTokens, 'envelope estimate and pending dispatch share one prepared request')
  assert.ok(prepared.inputTokens > countContextEnvelope(history, {}, { ...plan, authMethod: 'api_key' }),
    'the prepared plan request includes replayed earlier-turn reasoning that another auth route omits')
  // The provider measured the request before the live reply, then the reply came.
  const measuredRows = [...f.history, ...earlier, opener]
  const { snapshot } = recordRequest(f, { messages: measuredRows, route: plan, turnId: 'turn-2', providerTokens: 240_000, outputTokens: 900, reasoningTokens: 700 })
  const nextLive = livePlanRow(f, 7, 'turn-2')
  const next = [...measuredRows, nextLive.row, planResult(7)]
  appendEvent(f.threadId, { kind: 'user_message', role: 'user', turnId: 'turn-3', content: 'unrelated' }) // ends the reply window
  const anchor = { ...resolveThreadCountAnchor({ threadId: f.threadId, ...plan }), replyEventIds: [nextLive.sourceEventId] }
  const counted = count(next, anchor, plan)
  assert.equal(counted.countSource, 'anchored', counted.anchorFallbackReason)
  assert.equal(counted.countAnchor.replyTokens, 900, 'a live reply that sends its reasoning back counts all of its output')
  assert.equal(counted.tokens, 240_000 + 900 + change(next, snapshot, [nextLive.sourceEventId], plan))
  assert.ok(counted.tokens >= 240_000 + 900, 'the count holds the measured input and the reply')
  assert.ok(counted.tokens < 240_000 + 900 + 3_000, 'only the new tool result is estimated')
  // A trigger between the measured input and the next request is crossed.
  const trigger = 241_500
  assert.ok(counted.tokens >= trigger)
})

test('plan route: a single long turn counts the same way (control)', () => {
  const f = thread('plan-one-turn')
  const rows = []
  for (let n = 0; n < 6; n++) rows.push(livePlanRow(f, n, 'turn-1').row, planResult(n))
  const measuredRows = [...f.history, ...rows]
  const { snapshot } = recordRequest(f, { messages: measuredRows, route: plan, providerTokens: 120_000, outputTokens: 400, reasoningTokens: 300 })
  const next = livePlanRow(f, 6, 'turn-1')
  const after = [...measuredRows, next.row, planResult(6)]
  const anchor = resolveThreadCountAnchor({ threadId: f.threadId, ...plan })
  assert.deepEqual(anchor.replyEventIds, [next.sourceEventId])
  const counted = count(after, anchor, plan)
  assert.equal(counted.countSource, 'anchored', counted.anchorFallbackReason)
  assert.equal(counted.tokens, 120_000 + 400 + change(after, snapshot, [next.sourceEventId], plan))
  assert.ok(counted.tokens - 120_400 < 3_000)
})

test('an encrypted reasoning item is estimated near the reasoning that produced it', () => {
  const item = { role: 'assistant', content: [{ type: 'reasoning', text: '', providerOptions: { openai: { itemId: 'rs_x',
    reasoningEncryptedContent: 'A'.repeat(14_700) } } }] }
  const sized = countContextEnvelope([item], {}) - countContextEnvelope([{ role: 'assistant', content: [] }], {})
  // Only a share of the ciphertext is counted, sized on a plan-route thread
  // at the reasoning tokens reported for it: far below the text's length.
  const fullText = Math.ceil(14_700 / 4)
  assert.ok(sized >= fullText * 0.14 && sized <= fullText * 0.2, `estimated ${sized} of ${fullText}`)
  const emptyAssistant = countContextEnvelope([{ role: 'assistant', content: [] }], {})
  // A kept Anthropic thinking block is sized by its signature, with or without its text: Haiku 5.5
  // keeps every earlier block and bills its full thinking, which the signature reflects. Recorded
  // rounds without text: 5,900 characters for 1,399 reasoning tokens, 952 for 28. With summarized
  // text: 105,172 for 29,036 and 68,184 for 19,408, where the summary text (28,965 and 25,549
  // characters) estimated at about a quarter of those tokens.
  const signed = (length, text = '') => countContextEnvelope([{ role: 'assistant', content: [{ type: 'reasoning', text,
    providerOptions: { anthropic: { signature: 'S'.repeat(length) } } }] }], {}) - emptyAssistant
  const summary = chars => 'Check the plan and the routes first. '.repeat(Math.ceil(chars / 37)).slice(0, chars)
  for (const [length, reasoningTokens, text] of [[5_900, 1_399, ''], [3_880, 867, ''], [952, 28, ''],
    [105_172, 29_036, summary(28_965)], [68_184, 19_408, summary(25_549)]]) {
    const sized = signed(length, text)
    assert.ok(sized >= reasoningTokens * 0.8 && sized <= reasoningTokens * 1.5 + 40, `${length} characters estimated ${sized}, ${reasoningTokens} reported`)
  }
  assert.equal(signed(5_900, summary(4_000)), signed(5_900), 'the summary text adds nothing beside the signature')
  // A short signature (e.g. unsummarized full thinking or stub) never collapses longer reasoning text,
  // and an empty providerOptions signature still falls back to providerMetadata.
  const shortSigned = countContextEnvelope([{ role: 'assistant', content: [{ type: 'reasoning', text: summary(4_000),
    providerOptions: { anthropic: { signature: 'sig_short' } } }] }], {}) - emptyAssistant
  assert.ok(shortSigned > 700 && shortSigned < 1_500, `short signature preserves visible reasoning text (${shortSigned})`)
  const metadataSigned = countContextEnvelope([{ role: 'assistant', content: [{ type: 'reasoning', text: '',
    providerOptions: { anthropic: { signature: '' } }, providerMetadata: { anthropic: { signature: 'S'.repeat(5_900) } } }] }], {}) - emptyAssistant
  const optionsSigned = countContextEnvelope([{ role: 'assistant', content: [{ type: 'reasoning', text: '',
    providerOptions: { anthropic: { signature: 'S'.repeat(5_900) } }, providerMetadata: { anthropic: { signature: '' } } }] }], {}) - emptyAssistant
  assert.equal(metadataSigned, optionsSigned, 'empty providerOptions signature falls back to providerMetadata')
  // Reasoning text without an Anthropic signature (DeepSeek, Moonshot, OpenRouter) is still counted as text.
  const plain = countContextEnvelope([{ role: 'assistant', content: [{ type: 'reasoning', text: summary(4_000) }] }], {}) - emptyAssistant
  assert.ok(plain > 700 && plain < 1_500, `plain reasoning text estimated ${plain}`)
  for (const row of [
    { role: 'assistant', content: [{ type: 'reasoning', text: '', providerOptions: { xai: { reasoningEncryptedContent: 'X'.repeat(14_700) } } }] },
    { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'g1', toolName: 'read_file', input: {}, providerOptions: { google: { thoughtSignature: 'G'.repeat(14_700) } } }] },
    { role: 'assistant', content: [{ type: 'reasoning', text: '', providerOptions: { anthropic: { redactedData: 'R'.repeat(14_700) } } }] },
    { role: 'assistant', content: [{ type: 'text', text: '' }], providerOptions: { openaiCompatible: { reasoning_details: [{ type: 'reasoning.encrypted', data: 'O'.repeat(14_700) }] } } },
  ]) {
    const tokens = countContextEnvelope([row], {}) - emptyAssistant
    assert.ok(tokens <= fullText * 0.25, `opaque reasoning blob scaled cleanly (${tokens} vs ${fullText})`)
  }
})

test('openai plan route: the pending count places the Turn State as the dispatch does', async () => {
  const requestContext = { threadId: 'turn-state-parity', turnId: 't2', turnState: 'Plan: step 2 of 3.' }
  const history = [{ role: 'system', content: 'Fixed host instruction.' }, { role: 'user', content: 'Second request.' }]
  const observed = []
  __setSharedStreamTextForTests(() => ({ text: Promise.resolve('done'), reasoningText: Promise.resolve(''), reasoning: Promise.resolve([]),
    toolCalls: Promise.resolve([]), finishReason: Promise.resolve('stop'), usage: Promise.resolve({ inputTokens: 8, outputTokens: 1 }),
    providerMetadata: Promise.resolve({}), response: Promise.resolve(null), warnings: Promise.resolve([]) }))
  await createSharedStreamWithTools({ adapter: { ...openaiAdapter, buildModel: () => ({ id: 'fake-model' }) }, providerId: 'openai', apiKey: 'synthetic-test-key',
    messages: history, options: { model: 'gpt-6-luna', tools, resolvedModelCapabilities: { supportsTools: true }, requestContext,
      onDispatchEnvelope: snapshot => observed.push(snapshot) } })
  const pending = measurePendingDispatch(history, tools, { providerId: 'openai', model: 'gpt-6-luna', threadId: 'turn-state-parity', requestContext })
  assert.equal(observed.length, 1)
  assert.ok(observed[0].manifest.some(entry => entry.r === 'o'), 'the dispatch sent a Turn State row')
  assert.deepEqual(pending.manifest, observed[0].manifest)
  assert.equal(pending.inputTokens, observed[0].inputTokens)
})

// The compaction-time manifest must be the manifest the stream measures for the
// same messages, or no later request could anchor on it.
const ADAPTERS = [
  ['deepseek', 'deepseek-chat', deepseekAdapter],
  ['openai', 'gpt-6-luna', openaiAdapter],
  ['gemini', 'gemini-4-hydrogen', geminiAdapter],
  ['anthropic', 'claude-sonnet-4-6', anthropicAdapter],
]
const parityHistory = [{ role: 'system', content: 'Fixed host instruction.' },
  { role: 'user', content: 'First request. '.repeat(40), addomHistory: { turnId: 't1', sourceEventId: 11 } },
  { role: 'assistant', content: 'First answer. '.repeat(30), addomHistory: { turnId: 't1', sourceEventId: 12, executionNote: 'Read 2 files.' } },
  { role: 'user', content: 'Second request.', addomHistory: { turnId: 't2', sourceEventId: 13 } }]
for (const [providerId, model, adapter] of ADAPTERS) {
  test(`${providerId}: the pending count measures the same request the stream dispatches`, async () => {
    const observed = []
    __setSharedStreamTextForTests(() => ({ text: Promise.resolve('done'), reasoningText: Promise.resolve(''), reasoning: Promise.resolve([]),
      toolCalls: Promise.resolve([]), finishReason: Promise.resolve('stop'), usage: Promise.resolve({ inputTokens: 8, outputTokens: 1 }),
      providerMetadata: Promise.resolve({}), response: Promise.resolve(null), warnings: Promise.resolve([]) }))
    await createSharedStreamWithTools({ adapter: { ...adapter, buildModel: () => ({ id: 'fake-model' }) }, providerId, apiKey: 'synthetic-test-key',
      messages: parityHistory, options: { model, tools, resolvedModelCapabilities: { supportsTools: true },
        requestContext: { threadId: 'parity', turnId: 't2' }, onDispatchEnvelope: snapshot => observed.push(snapshot) } })
    const pending = measurePendingDispatch(parityHistory, tools, { providerId, model, threadId: 'parity' })
    assert.equal(observed.length, 1)
    assert.equal(pending.scope, observed[0].scope)
    assert.equal(pending.toolsHash, observed[0].toolsHash)
    assert.deepEqual(pending.manifest, observed[0].manifest)
    assert.equal(pending.envelopeHash, observed[0].envelopeHash)
  })
}

test('anthropic: a moved prompt-cache breakpoint keeps the entry hash and count', () => {
  const message = { role: 'user', content: [{ type: 'text', text: 'Stable body.' }] }
  const marked = { ...message, providerOptions: { anthropic: { cacheControl: { type: 'ephemeral' } } },
    content: [{ type: 'text', text: 'Stable body.', providerOptions: { anthropic: { cacheControl: { type: 'ephemeral' } } } }] }
  const kept = { ...message, providerOptions: { anthropic: { cacheControl: { type: 'ephemeral' }, other: true } } }
  assert.deepEqual(manifestEntry(marked, marked), manifestEntry(message, message))
  assert.notEqual(manifestEntry(kept, kept).bodyHash, manifestEntry(message, message).bodyHash, 'other provider options still count')
})

async function compactionThread(name, ratio) {
  const { compactHistoryForContextWindow } = await import('../../src/main/chat/context-compaction.mjs')
  const { contextSourcesToHistory } = await import('../../src/main/chat/continuity/context-source-policy.mjs')
  const { readContinuitySources } = await import('../../src/main/chat/continuity/recorded-source-store.mjs')
  const { fixtureResponse, summaryFixtureOptions } = await import('./context-summary-fixture.mjs')
  const f = { threadId: registerProject(path.join(scratch, name)).activeThread.id }
  for (let n = 0; n < 8; n++) {
    appendEvent(f.threadId, { kind: 'user_message', role: 'user', turnId: `old-${n}`, content: `Request ${n}` })
    if (n < 7) appendEvent(f.threadId, { kind: 'assistant_message', role: 'assistant', turnId: `old-${n}`, content: prose.repeat(120) })
  }
  const sources = () => contextSourcesToHistory(readContinuitySources({ threadId: f.threadId }).sources)
  const measured = recordRequest(f, { messages: sources(), turnId: 'old-7', ratio, outputTokens: 300, reasoningTokens: 0 })
  appendEvent(f.threadId, { kind: 'assistant_message', role: 'assistant', turnId: 'old-7', content: prose.repeat(20) })
  appendEvent(f.threadId, { kind: 'user_message', role: 'user', turnId: 'current', content: 'Next request' })
  const run = options => compactHistoryForContextWindow(sources(), { ...summaryFixtureOptions, ...deepseek, threadId: f.threadId,
    activeTurnId: 'current', modelLimit: 1000000, summarizer: async (_p, _k, messages) => fixtureResponse(messages), ...options })
  return { ...f, measured, run }
}

test('a compaction reports an anchored before and keeps its gates on the estimate scale', async () => {
  const f = await compactionThread('compaction-before', 1.3)
  const result = await f.run({ force: true })
  assert.equal(result.compacted, true, result.reason)
  assert.equal(result.beforeCountSource, 'anchored')
  assert.equal(result.countAnchor.providerTokens, f.measured.providerTokens)
  assert.equal(result.estimatedBeforeTokens, result.countAnchor.providerTokens + result.countAnchor.replyTokens
    + result.countAnchor.changeEstimateTokens)
  assert.ok(result.estimatedBeforeTokens > result.estimateBeforeTokens * 1.2, 'the provider measured more than the estimate')
  assert.ok(result.estimateAfterTokens < result.estimateBeforeTokens)
  // The after request is counted on the before request's measured scale, and stays below before.
  assert.equal(result.afterCountSource, 'anchored')
  assert.equal(result.afterCountAnchor.match, 'compaction_scale')
  assert.equal(result.estimatedAfterTokens, Math.round(result.estimateAfterTokens * result.estimatedBeforeTokens / result.estimateBeforeTokens))
  assert.ok(result.estimatedAfterTokens < result.estimatedBeforeTokens, 'a compaction that drops history never reads as growth')
  assert.equal(result.checkpointPayload.beforeCountSource, 'anchored')
  assert.equal(result.checkpointPayload.estimatedBeforeTokens, result.estimatedBeforeTokens)
  assert.equal(result.checkpointPayload.tokens.before, result.estimateBeforeTokens, 'the stored progress stays on the estimate scale')
  assert.equal(result.checkpointPayload.tokens.input, result.estimateAfterTokens)
})

// On DeepSeek the provider measured less than the estimate (15,790 anchored before), the unanchored
// after estimate (17,769) read as growth while the provider's input fell.
test('a compaction on a route the estimate over-counts reports a smaller after than before', async () => {
  const f = await compactionThread('compaction-overcount', 0.86)
  const result = await f.run({ force: true })
  assert.equal(result.compacted, true, result.reason)
  assert.equal(result.beforeCountSource, 'anchored')
  assert.ok(result.estimatedBeforeTokens < result.estimateBeforeTokens, 'the provider measured less than the estimate')
  assert.equal(result.afterCountSource, 'anchored')
  assert.ok(result.estimatedAfterTokens < result.estimatedBeforeTokens, `${result.estimatedBeforeTokens} -> ${result.estimatedAfterTokens}`)
  assert.equal(result.checkpointPayload.afterCountSource, 'anchored', 'the notice shows the same after count')
  assert.equal(result.checkpointPayload.estimatedAfterTokens, result.estimatedAfterTokens)
})

test('the anchored count drives the automatic trigger', async () => {
  const f = await compactionThread('compaction-trigger', 1.4)
  const plain = await f.run({ countAnchor: null })
  const trigger = Math.ceil(plain.estimatedBeforeTokens * 1.2)
  const unanchored = await f.run({ countAnchor: null, compactionTriggerTokens: trigger })
  assert.equal(unanchored.compacted, false, 'the estimate alone stays under the trigger')
  const anchored = await f.run({ compactionTriggerTokens: trigger })
  assert.equal(anchored.beforeCountSource, 'anchored')
  assert.ok(anchored.estimatedBeforeTokens >= trigger)
  assert.equal(anchored.compacted, true, anchored.reason)
})

test('post-checkpoint restore does not compact early when anchored count fits under trigger and window', async () => {
  const { compactHistoryForContextWindow } = await import('../../src/main/chat/context-compaction.mjs')
  const { loadContextCheckpoint } = await import('../../src/main/chat/continuity/context-checkpoints.mjs')
  const { contextSourcesToHistory } = await import('../../src/main/chat/continuity/context-source-policy.mjs')
  const { readContinuitySources } = await import('../../src/main/chat/continuity/recorded-source-store.mjs')
  const { fixtureResponse, summaryFixtureOptions } = await import('./context-summary-fixture.mjs')
  const f = { threadId: registerProject(path.join(scratch, 'post-checkpoint-fits')).activeThread.id }
  for (let n = 0; n < 6; n++) {
    appendEvent(f.threadId, { kind: 'user_message', role: 'user', turnId: `t-${n}`, content: `Task ${n}` })
    appendEvent(f.threadId, { kind: 'assistant_message', role: 'assistant', turnId: `t-${n}`, content: prose.repeat(60) })
  }
  const initialSources = [{ role: 'system', content: 'Fixed host instruction.' },
    ...contextSourcesToHistory(readContinuitySources({ threadId: f.threadId }).sources)]
  const first = await compactHistoryForContextWindow(initialSources, { ...summaryFixtureOptions, ...deepseek, threadId: f.threadId,
    activeTurnId: 't-5', modelLimit: 100000, force: true, summarizer: async (_p, _k, messages) => fixtureResponse(messages) })
  assert.equal(first.checkpointCommitted, true, first.reason)
  const checkpoint = loadContextCheckpoint({ threadId: f.threadId })
  // Grow post-checkpoint tail so the 1.15-margin local estimate exceeds a tight window U,
  // while the provider measured it below both trigger and U.
  appendEvent(f.threadId, { kind: 'user_message', role: 'user', turnId: 't-6', content: prose.repeat(120) })
  const restoredWithTail = [...first.history, { role: 'user', content: prose.repeat(120),
    addomHistory: { turnId: 't-6', sourceEventId: Number(listTimeline(f.threadId).at(-1).eventId) } }]
  const measured = recordRequest(f, { messages: restoredWithTail, turnId: 't-6', ratio: 0.72, outputTokens: 100, reasoningTokens: 0 })
  const replyId = reply(f, 'assistant_final', 't-6', 'Short reply.')
  appendEvent(f.threadId, { kind: 'user_message', role: 'user', turnId: 't-7', content: 'Tiny follow-up.' })
  const currentLimit = Math.floor(measured.snapshot.inputTokens * 0.92)
  const trigger = Math.floor(currentLimit * 0.9)
  assert.ok(measured.providerTokens + 150 < trigger, 'provider count is safely under trigger')
  let summaryCalls = 0
  const next = await compactHistoryForContextWindow(first.history, { ...summaryFixtureOptions, ...deepseek, threadId: f.threadId,
    activeTurnId: 't-7', modelLimit: currentLimit, compactionTriggerTokens: trigger,
    contextBudget: { modelWindowTokens: currentLimit, inputCeilingTokens: currentLimit, outputReserveTokens: 0 },
    summarizer: async () => { summaryCalls++; throw new Error('must not compact when anchored count fits') } })
  assert.equal(next.status, 'restored', next.reason)
  assert.equal(next.checkpointId, checkpoint.id)
  assert.equal(next.beforeCountSource, 'anchored')
  assert.ok(next.estimatedBeforeTokens < trigger)
  assert.equal(summaryCalls, 0)
  assert.ok(next.history.some(row => row.addomHistory?.sourceEventId === replyId))
})
