import test from 'node:test'
import assert from 'node:assert/strict'
import { createSharedStreamWithTools, __setSharedStreamTextForTests, __resetSharedStreamTextForTests } from '../../src/main/api-clients/ai-provider-adapter-core.mjs'
import { countContextEnvelope } from '../../src/main/chat/continuity/context-assembly.mjs'
import { createDispatchEnvelopeObserver } from '../../src/main/chat/dispatch-envelope-events.mjs'
import { measureDispatchEnvelope } from '../../src/main/chat/dispatch-envelope-snapshot.mjs'
import { createAgentDispatchObserver } from '../../src/main/moa/agent-context-dispatch.mjs'

test.afterEach(__resetSharedStreamTextForTests)
test('snapshot measures the actual normalized SDK attempt, tools and output reserve before a response', async () => {
  const order = [], observed = []
  const adapter = { buildModel: () => ({ id: 'synthetic' }),
    normalizeMessages: ({ messages }) => messages.map(m => ({ ...m, content: m.content + ' normalized' })),
    normalizeTools: () => ({}), prepareContinuationMessages: ({ messages }) => ({ messages }),
    prepareBackgroundTurn: () => ({ eligible: false }) }
  __setSharedStreamTextForTests(async args => {
    order.push('sdk')
    assert.equal(observed[0].requestInputTokens, countContextEnvelope(args.messages, args.tools || {}, { prepared: true }))
    assert.equal(observed[0].outputReserveTokens, args.maxOutputTokens)
    return { text: Promise.resolve('done'), toolCalls: Promise.resolve([]), finishReason: Promise.resolve('stop'),
      usage: Promise.resolve({ inputTokens: 8, outputTokens: 1 }), response: Promise.resolve(null) }
  })
  const result = await createSharedStreamWithTools({ adapter, providerId: 'deepseek', apiKey: 'synthetic',
    messages: [{ role: 'system', content: 'Fixed rule' },
      { role: 'assistant', content: 'Earlier summarized work.', addomContext: { kind: 'checkpoint_summary' } },
      { role: 'user', content: 'Fixture' }], options: { model: 'deepseek-chat', maxOutputTokens: 2000,
      requestContext: { threadId: 'chat', turnId: 'turn' }, onDispatchEnvelope: s => { order.push('snapshot'); observed.push(s) } } })
  assert.deepEqual(order, ['snapshot', 'sdk'])
  assert.equal(result.providerResponseMeta.dispatchEnvelope.envelopeHash, observed[0].envelopeHash)
  assert.ok(result.providerResponseMeta.dispatchEnvelope.breakdown.summaryTokens > 0)
  assert.equal(Object.values(observed[0].breakdown).reduce((sum, n) => sum + n, 0), observed[0].requestInputTokens)
})

test('a reduction is persisted and emitted before dispatch, including after observer reload', () => {
  const rows = [], sent = [], args = { threadId: 'chat', turnId: 'old', providerId: 'deepseek', model: 'synthetic' }
  const before = measureDispatchEnvelope({ ...args, messages: [{ role: 'user', content: 'old context '.repeat(500) }] })
  const observe = createDispatchEnvelopeObserver({ threadId: 'chat', loadPrevious: () => before,
    persistTimelineEvent: (kind, options) => rows.push({ kind, ...options }), send: (channel, payload) => sent.push({ channel, payload }) })
  const after = measureDispatchEnvelope({ ...args, turnId: 'new', messages: [{ role: 'user', content: 'New request' }] })
  observe(after)
  assert.equal(rows[0].meta.contextReduction.reason, 'turn_boundary_selection')
  assert.equal(rows[0].meta.contextDispatch.envelopeHash, after.envelopeHash)
  assert.equal(sent[0].channel, 'chat:runtime-diagnostics')
  assert.equal(sent[0].payload.contextDispatch.manifest, undefined)
  assert.deepEqual(sent[0].payload.contextDispatch.breakdown, after.breakdown)
  assert.equal(sent[0].payload.contextReduction.omittedMessages > 0, true)
  observe(after)
  assert.equal(rows[1].meta.contextReduction, undefined)
})

test('worker dispatches publish their own occupancy plane without root-chat usage mutation', async () => {
  const saved = [], sent = []
  const observe = createAgentDispatchObserver({ contextSources: { captureDispatch: s => { saved.push(s); return null } } },
    event => sent.push(event), 'agent-task')
  const snapshot = measureDispatchEnvelope({ messages: [{ role: 'user', content: 'Worker request' }], providerId: 'deepseek',
    model: 'synthetic', ownerKind: 'agent', threadId: 'agent-owner', turnId: 'worker-turn' })
  await observe(snapshot)
  assert.equal(saved[0].ownerId, 'agent-owner')
  assert.equal(sent[0].payload.contextDispatch.usagePlane, 'worker_context')
  assert.equal(sent[0].payload.taskId, 'agent-task')
  assert.equal(sent[0].payload.contextDispatch.manifest, undefined)
  assert.equal(sent.some(event => event.kind === 'chat_usage'), false)
})
