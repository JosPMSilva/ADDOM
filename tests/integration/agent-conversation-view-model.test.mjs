import assert from 'node:assert/strict'
import test from 'node:test'

import { buildCanonicalTurnFromEvents } from '../../src/common/chat/canonical-turn-engine.mjs'
import {
  agentConversationHasActiveTurn,
  agentConversationHasRunningTurn,
  buildAgentConversationTimeline,
  buildAgentConversationTurnGroups,
  buildAgentQueuedFollowups,
  resolveAgentConversationRoutePresentation,
  shouldCollapseAgentConversationReasoning,
} from '../../src/renderer/components/agents/agent-conversation-view-model.mjs'

test('saved structured agent reports display as Markdown without rewriting their durable content', () => {
  const raw = '{"summary":"Reviewed.","findings":[{"severity":"info","file":"path.mjs","issue":"Boundary.","evidence":"Example: " + "device.","suggestion":"Add a check."}]}'
  const message = { id: 'final', turnId: 'turn', kind: 'final', contentParts: [{ kind: 'markdown', text: raw }] }
  const timeline = buildAgentConversationTimeline([message], { threadId: 'thread' })
  assert.ok(timeline[0].content.startsWith('Reviewed.'))
  assert.match(timeline[0].finalDocument.text, /## Findings/)
  assert.equal(message.contentParts[0].text, raw)
  assert.equal(buildAgentConversationTimeline([{ ...message, kind: 'authored' }])[0].content, raw)
})

test('arbitrary JSON and unfinished report envelopes remain intact in agent conversations', () => {
  for (const raw of ['{"summary":"Measured result","rows":[{"metric":"latency","value":99}],"unit":"ms"}',
    '{"summary":{"metric":"latency","value":99},"findings":[]}',
    '{"message":42,"findings":[]}',
    '{\n "summary":"Partial review",\n "findings":[\n {\n "severity":"security",\n "issue":"Important warning",\n "evidence":"truncated',
    '{"summary":"Complete","findings":[{"issue":"Warning","confidence":0.5}]}']) {
    const message = { id: 'final', kind: 'final', contentParts: [{ kind: 'markdown', text: raw }] }
    assert.equal(buildAgentConversationTimeline([message])[0].content, raw)
  }
})

test('agent route presentation resolves configured provider and model labels with durable ID fallbacks', () => {
  assert.deepEqual(resolveAgentConversationRoutePresentation({
    node: { providerId: 'openai-account', modelId: 'gpt-5.6-sol' },
    providers: [{
      id: 'openai',
      name: 'OpenAI',
      models: [{ id: 'gpt-5.6-sol', label: 'GPT-5.6 Sol' }],
    }],
  }), {
    providerId: 'openai-account',
    modelId: 'gpt-5.6-sol',
    providerLabel: 'OpenAI',
    modelLabel: 'GPT-5.6 Sol',
    logoPath: 'provider-logos/openai.svg',
    label: 'OpenAI · GPT-5.6 Sol',
  })

  assert.deepEqual(resolveAgentConversationRoutePresentation({
    node: { providerId: 'future-provider', modelId: 'future/model' },
  }), {
    providerId: 'future-provider',
    modelId: 'future/model',
    providerLabel: 'future-provider',
    modelLabel: 'future/model',
    logoPath: '',
    label: 'future-provider · future/model',
  })
  assert.equal(resolveAgentConversationRoutePresentation({ node: {} }), null)
})

test("an agent's file scope is shown only from its recorded fact, in plain words, apart from the route", async () => {
  const { initializeRendererI18n } = await import('../../src/renderer/i18n/init.mjs')
  const { default: i18n } = await import('i18next')
  const node = (fileScope) => ({ providerId: 'openai', modelId: 'gpt-6-luna', fileScope, taskSummary: 'You may write files.' })
  const route = (fileScope, t) => resolveAgentConversationRoutePresentation({ node: node(fileScope), ...(t ? { t } : {}) })
  assert.equal(route('read_only').fileScopeLabel, 'Reads files only')
  assert.equal(route('staged_changes').fileScopeLabel, 'Can propose file changes')
  assert.equal(route('staged_changes').label, 'OpenAI · GPT-6 Luna', 'the route itself stays provider and model')
  // Older agents and the root thread have no record; the task text is never read for it.
  for (const missing of [null, undefined, '', 'read_write', 'all']) {
    const presentation = route(missing)
    assert.equal(Object.hasOwn(presentation, 'fileScope'), false)
    assert.equal(Object.hasOwn(presentation, 'fileScopeLabel'), false)
  }
  await initializeRendererI18n({ uiLocale: 'de' })
  try {
    assert.equal(route('read_only', i18n.t.bind(i18n)).fileScopeLabel, 'Liest nur Dateien')
  } finally {
    await initializeRendererI18n({ uiLocale: 'en' })
  }
})

test('durable agent messages preserve registered rich parts through the root message contract', () => {
  const timeline = buildAgentConversationTimeline([
    { id: 'message_user', turnId: 'turn_01', kind: 'authored', contentParts: [{ kind: 'markdown', text: 'Please check this.' }] },
    { id: 'message_final', turnId: 'turn_01', kind: 'final', contentParts: [
      { kind: 'markdown', text: 'Checked.' },
      { kind: 'link', label: 'Evidence', href: 'https://example.com/evidence' },
      { kind: 'file', id: 'file_01', label: 'report.md' },
    ] },
  ], { threadId: 'thread_01' })
  assert.equal(timeline[0].content, 'Please check this.')
  assert.equal(timeline[1].role, 'assistant')
  assert.match(timeline[1].finalDocument.text, /Checked\./)
  assert.match(timeline[1].finalDocument.text, /\[Evidence\]\(https:\/\/example\.com\/evidence\)/)
  assert.match(timeline[1].finalDocument.text, /report\.md/)
  assert.equal(timeline[1].finalDocument.parts.length, 3)
  assert.doesNotMatch(JSON.stringify(timeline), /\[object Object\]/)
})

test('durable messages and execution evidence group in canonical turn order', () => {
  const groups = buildAgentConversationTurnGroups({
    turns: [
      { id: 'turn_01', sequence: 1, status: 'completed' },
      { id: 'turn_02', sequence: 2, status: 'running' },
    ],
    messages: [
      { id: 'user_01', turnId: 'turn_01', kind: 'authored', contentParts: [{ kind: 'markdown', text: 'First' }] },
      { id: 'final_01', turnId: 'turn_01', kind: 'final', contentParts: [{ kind: 'markdown', text: 'First result' }] },
      { id: 'user_02', turnId: 'turn_02', kind: 'authored', contentParts: [{ kind: 'markdown', text: 'Second' }] },
    ],
    executionItems: [
      { id: 'event_02', turnId: 'turn_02', kind: 'agent_commentary_delta', content: 'Second work' },
      { id: 'event_01', turnId: 'turn_01', kind: 'agent_commentary_delta', content: 'First work' },
    ],
    threadId: 'thread_01',
  })

  assert.deepEqual(groups.map((group) => group.turn.id), ['turn_01', 'turn_02'])
  assert.deepEqual(groups[0].messages.map((message) => message.content), ['First', 'First result'])
  assert.deepEqual(groups[0].executionItems.map((item) => item.content), ['First work'])
  assert.deepEqual(groups[1].messages.map((message) => message.content), ['Second'])
  assert.deepEqual(groups[1].executionItems.map((item) => item.content), ['Second work'])
})

test('an answer being written stays in the live stream and gives way to the final message', () => {
  const executionItems = [
    { id: 'draft_1', turnId: 'turn_live', kind: 'agent_assistant_delta', content: 'The result ', presentation: 'user', transcriptSequence: 1 },
    { id: 'draft_2', turnId: 'turn_live', kind: 'agent_assistant_delta', content: 'is ready.', presentation: 'user', transcriptSequence: 2 },
    { id: 'transport_1', turnId: 'turn_live', kind: 'agent_assistant_delta', content: '{"summary":"internal"}', presentation: 'internal', transcriptSequence: 3 },
  ]
  const live = buildAgentConversationTurnGroups({
    turns: [{ id: 'turn_live', sequence: 1, status: 'running' }],
    messages: [{ id: 'user_live', turnId: 'turn_live', kind: 'authored', contentParts: [{ kind: 'markdown', text: 'Check this' }] }],
    executionItems,
    threadId: 'thread_01',
  })

  assert.deepEqual(live[0].messages.map((message) => message.content), ['Check this'])
  assert.deepEqual(live[0].executionItems.map((item) => [item.kind, item.content]), [
    ['agent_commentary_delta', 'The result '], ['agent_commentary_delta', 'is ready.'],
  ])

  // A turn that failed keeps what it had written as its answer.
  const failed = buildAgentConversationTurnGroups({
    turns: [{ id: 'turn_live', sequence: 1, status: 'failed' }], messages: [], executionItems, threadId: 'thread_01',
  })
  assert.deepEqual(failed[0].messages.map((message) => [message.role, message.status, message.content]), [
    ['assistant', 'complete', 'The result is ready.'],
  ])
  assert.equal(failed[0].executionItems.length, 0)

  const settled = buildAgentConversationTurnGroups({
    turns: [{ id: 'turn_live', sequence: 1, status: 'completed' }],
    messages: [
      { id: 'user_live', turnId: 'turn_live', kind: 'authored', contentParts: [{ kind: 'markdown', text: 'Check this' }] },
      { id: 'final_live', turnId: 'turn_live', kind: 'final', contentParts: [{ kind: 'markdown', text: 'Authoritative result.' }] },
    ],
    executionItems,
    threadId: 'thread_01',
  })
  assert.deepEqual(settled[0].messages.map((message) => message.content), ['Check this', 'Authoritative result.'])
  assert.equal(settled[0].executionItems.length, 0)
})

test('notes an agent writes between its steps stay between them, live and finished', () => {
  const step = (sequence, kind, extra) => ({ id: `event_${sequence}`, turnId: 'turn_notes', nodeSequence: sequence, transcriptSequence: sequence, kind, ...extra })
  const note = (sequence, content) => step(sequence, 'agent_assistant_delta', { content, presentation: 'user' })
  const tool = (sequence, toolCallId) => [
    step(sequence, 'agent_tool_started', { toolCallId, toolName: 'read_file' }),
    step(sequence + 1, 'agent_tool_completed', { toolCallId, toolName: 'read_file' }),
  ]
  const executionItems = [
    note(1, 'Reading the '), note(2, 'first file.'), ...tool(3, 'call_1'),
    note(5, 'Reading the second.'), ...tool(6, 'call_2'),
    note(8, 'Both are fine.'),
  ]
  const order = (status, messages = []) => {
    const [group] = buildAgentConversationTurnGroups({
      turns: [{ id: 'turn_notes', sequence: 1, status }], messages, executionItems, threadId: 'thread_01',
    })
    const turn = buildCanonicalTurnFromEvents(group.executionItems, { status })
    return turn.itemOrder.map((key) => (key.startsWith('reasoning:') ? turn.reasoningById[key.slice('reasoning:'.length)].detail : 'step'))
  }
  assert.deepEqual(order('running'), ['Reading the first file.', 'step', 'Reading the second.', 'step', 'Both are fine.'])
  const final = { id: 'final_notes', turnId: 'turn_notes', kind: 'final', contentParts: [{ kind: 'markdown', text: 'Both are fine.' }] }
  assert.deepEqual(order('completed', [final]), ['Reading the first file.', 'step', 'Reading the second.', 'step'])
})

test('active durable turns keep the agent composer in queued state', () => {
  assert.equal(agentConversationHasActiveTurn([{ status: 'completed' }, { status: 'queued' }]), true)
  assert.equal(agentConversationHasActiveTurn([{ status: 'completed' }]), false)
})

test('agent reasoning follows the root lifecycle: expanded live and collapsed only after settlement', () => {
  for (const status of ['pending', 'queued', 'running', 'waiting']) {
    assert.equal(shouldCollapseAgentConversationReasoning(status), false, status)
  }
  for (const status of ['completed', 'failed', 'cancelled']) {
    assert.equal(shouldCollapseAgentConversationReasoning(status), true, status)
  }
})

test('unstarted pending and cancelled queued follow-ups stay in the composer queue instead of landing in the chat transcript', () => {
  const turns = [
    { id: 'turn_01', sequence: 1, status: 'running', startedAt: 100, executionAttemptId: 'att_1' },
    { id: 'turn_02', sequence: 2, status: 'pending', startedAt: null },
    { id: 'turn_03', sequence: 3, status: 'cancelled', startedAt: null, executionAttemptId: null, finalMessageId: null },
  ]
  const messages = [
    { id: 'msg_1', turnId: 'turn_01', kind: 'authored', contentParts: [{ kind: 'markdown', text: 'Initial task' }] },
    { id: 'msg_2', turnId: 'turn_02', kind: 'authored', contentParts: [{ kind: 'markdown', text: 'Queued next turn' }] },
    { id: 'msg_3', turnId: 'turn_03', kind: 'authored', contentParts: [{ kind: 'markdown', text: 'Removed from queue' }] },
  ]
  const mailbox = [
    { id: 'mb_2', messageId: 'msg_2', targetTurnId: 'turn_02', enqueueSequence: 1, deliveryState: 'queued', createdAt: 200 },
    { id: 'mb_3', messageId: 'msg_3', targetTurnId: 'turn_03', enqueueSequence: 2, deliveryState: 'cancelled', createdAt: 210 },
  ]

  const groups = buildAgentConversationTurnGroups({ turns, messages, executionItems: [], threadId: 'thread_01' })
  assert.deepEqual(groups.map((g) => g.turn.id), ['turn_01'])
  assert.equal(agentConversationHasRunningTurn(turns), true)
  assert.equal(agentConversationHasRunningTurn([{ id: 't', status: 'pending' }]), false)

  const queued = buildAgentQueuedFollowups({ turns, messages, mailbox })
  assert.equal(queued.length, 1)
  assert.equal(queued[0].id, 'turn_02')
  assert.equal(queued[0].text, 'Queued next turn')
})

test('agent route presentation gives the bare effort for rows and names it for the tooltip', () => {
  const route = resolveAgentConversationRoutePresentation({
    node: { providerId: 'openai', modelId: 'gpt-6-luna', metadata: { agentDefinition: { reasoningEffort: 'high' } } },
  })
  assert.equal(route.effortLabel, 'High')
  assert.equal(route.reasoningLabel, 'Reasoning effort: High')
  assert.match(route.label, /Reasoning effort: High$/)
})
