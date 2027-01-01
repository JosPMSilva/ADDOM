import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

test('child turns render through the root TurnShell execution and answer surfaces', async () => {
  const mod = await ssrLoadRendererModule('/components/agents/AgentConversationView.jsx')
  const AgentConversationTurn = mod?.AgentConversationTurn
  assert.equal(typeof AgentConversationTurn, 'function')

  const html = renderToStaticMarkup(React.createElement(AgentConversationTurn, {
    group: {
      turn: { id: 'agent_turn_01', status: 'running' },
      executionItems: [
        { id: 'reasoning_01', nodeSequence: 1, kind: 'agent_reasoning_delta', content: 'The first ' },
        { id: 'reasoning_02', nodeSequence: 2, kind: 'agent_reasoning_delta', content: 'word stays separated.' },
      ],
      messages: [
        { id: 'user_01', role: 'user', content: 'Inspect this.', contentParts: [{ kind: 'markdown', text: 'Inspect this.' }] },
        { id: 'assistant_01', role: 'assistant', content: '## Result\n\nReady.', status: 'streaming' },
      ],
    },
  }))

  assert.match(html, /data-turn-shell="true"/)
  assert.match(html, /data-turn-shell-slot="execution"/)
  assert.match(html, /data-live-execution-stream-root="true"/)
  assert.match(html, /data-turn-shell-slot="answer"/)
  // The thought being written is one collapsed Thinking… row, as in the main chat.
  assert.match(html, /Thinking…/)
  assert.match(html, /data-thought-collapsed="true"/)
  assert.match(html, /<h2[^>]*>Result<\/h2>/)


})

test('agent turns render named collaboration counts and elapsed time from unordered events', async () => {
  const { AgentConversationTurn } = await ssrLoadRendererModule('/components/agents/AgentConversationView.jsx')
  const { initializeRendererI18n } = await ssrLoadRendererModule('/i18n/init.mjs')
  await initializeRendererI18n({ uiLocale: 'en' })
  const startedAt = Date.UTC(2026, 9, 9)
  const executionItems = ['spawn_agent', 'wait_agent', 'send_message', 'followup_agent', 'wait_agent'].flatMap((toolName, index) => [
    { id: `start-${index}`, toolCallId: `call-${index}`, nodeSequence: index * 2 + 1, kind: 'agent_tool_started', toolName, content: 'agent_internal_id', createdAt: startedAt + index * 2000 },
    { id: `end-${index}`, toolCallId: `call-${index}`, nodeSequence: index * 2 + 2, kind: 'agent_tool_completed', toolName, status: 'completed', createdAt: startedAt + index * 2000 + 1000 },
  ]).reverse()
  const html = renderToStaticMarkup(React.createElement(AgentConversationTurn, {
    group: { turn: { id: 'agent-collaboration-turn', status: 'completed' }, executionItems, messages: [] },
  }))
  // A follow-up is a message to an agent that already exists, not a new agent.
  assert.match(html, /Started an agent, sent 2 messages to agents/)
  assert.match(html, />Worked for 9s</)
  assert.doesNotMatch(html, /Ran tool|Ran agent|agent_internal_id/)
})

test('a task from the assistant or a parent agent reads as a labelled brief, never as the user typing', async () => {
  const { AgentConversationTurn } = await ssrLoadRendererModule('/components/agents/AgentConversationView.jsx')
  const render = (message, parentLabel = '', parentNodeId = '') => renderToStaticMarkup(React.createElement(AgentConversationTurn, {
    parentLabel, parentNodeId, group: { turn: { id: 'turn_01', status: 'completed' }, executionItems: [], messages: [{ id: 'm1', role: 'user', content: 'Inspect the parser.', ...message }] },
  }))
  const fromAssistant = render({ authorKind: 'orchestrator' })
  assert.match(fromAssistant, /data-ui="agent-authored-brief"/)
  assert.match(fromAssistant, /From the assistant/)
  assert.match(fromAssistant, /Inspect the parser\./)
  assert.doesNotMatch(fromAssistant, /bg-chat-user-surface/)
  assert.match(render({ authorKind: 'agent' }, 'Code reviewer'), /From Code reviewer/)
  assert.match(render({ authorKind: 'agent' }), /From its parent agent/)
  assert.match(render({ authorKind: 'system' }), /From ADDOM/)
  // An older record kept "orchestrator" for a helper's brief; its author is the helper parent.
  assert.match(render({ authorKind: 'orchestrator', authorId: 'node_helper' }, 'Code reviewer', 'node_helper'), /From Code reviewer/)
  assert.match(render({ authorKind: 'orchestrator', authorId: 'node_root' }, 'Code reviewer', 'node_helper'), /From the assistant/)
  // The user's own follow-up keeps the user bubble.
  const fromUser = render({ authorKind: 'user' })
  assert.match(fromUser, /bg-chat-user-surface/)
  assert.doesNotMatch(fromUser, /agent-authored-brief/)
})

test('without a composer the agent view names its route on one quiet line, usage behind the details trigger', async () => {
  const { default: View } = await ssrLoadRendererModule('/components/agents/AgentConversationView.jsx')
  const node = { id: 'node_1', status: 'completed', providerId: 'openai', modelId: 'gpt-test', roleLabel: 'Scout',
    exclusiveUsage: { totalTokens: 39929, inputTokens: 39070, outputTokens: 859, cachedInputTokens: 38144, costBasis: 'included_in_plan' } }
  const html = renderToStaticMarkup(React.createElement(View, { conversation: {
    missing: false, node, nodeId: 'node_1', ancestry: [], items: [], pending: false, error: '', close() {},
    durableConversation: { turns: [], messages: [] },
  } }))
  assert.match(html, /data-ui="agent-conversation-route"/)
  assert.match(html, /data-ui="agent-usage-details"/)
  assert.match(html, /aria-label="Usage"/)
  // The short form waits in the closed details panel: total and cache, and no cost line when the plan covers it.
  const details = html.split('<div hidden="">')[1]
  assert.match(details, /data-ui="agent-spend"[\s\S]*39\.9k[\s\S]*>96%</)
  assert.doesNotMatch(details, /<details/)
})

test('the composer line names the route once and holds what the agent used and may do with files', async () => {
  const { default: Composer } = await ssrLoadRendererModule('/components/agents/AgentConversationComposer.jsx')
  const { default: Details } = await ssrLoadRendererModule('/components/chat/TurnUsageDetails.jsx')
  const html = renderToStaticMarkup(React.createElement(Composer, {
    route: { providerId: 'openai', providerLabel: 'OpenAI', modelLabel: 'GPT-6 Luna', label: 'OpenAI · GPT-6 Luna' },
    usageDetails: React.createElement(Details, { note: 'Changes are kept as proposals.' }),
  }))
  assert.match(html.split('agent-conversation-composer-status-line')[1], /GPT-6 Luna.*aria-label="Usage".*Changes are kept as proposals\./)
})

test("an agent turn's header names the files it read, not only the reply it sent", async () => {
  const { AgentConversationTurn } = await ssrLoadRendererModule('/components/agents/AgentConversationView.jsx')
  const { initializeRendererI18n } = await ssrLoadRendererModule('/i18n/init.mjs')
  await initializeRendererI18n({ uiLocale: 'en' })
  const startedAt = Date.UTC(2026, 9, 17)
  const steps = [['read_file', { path: 'package.json' }], ['send_message', null]]
  const executionItems = steps.flatMap(([toolName, toolInput], index) => [
    { id: `start-${index}`, toolCallId: `account:task:1:${toolName}`, nodeSequence: index * 2 + 1, kind: 'agent_tool_started',
      toolName, toolClass: 'read', ...(toolInput ? { toolInput } : {}), createdAt: startedAt + index * 2000 },
    { id: `end-${index}`, toolCallId: `account:task:1:${toolName}`, nodeSequence: index * 2 + 2, kind: 'agent_tool_completed',
      status: 'completed', createdAt: startedAt + index * 2000 + 1000 },
  ])
  const html = renderToStaticMarkup(React.createElement(AgentConversationTurn, {
    group: { turn: { id: 'agent-read-turn', status: 'completed' }, executionItems, messages: [] },
  }))
  // Inline group names the read file and the message in the order the actions ran.
  assert.match(html, /Read package\.json, sent a message to an agent/)
})

test("a failed agent's own view says why, as the chat's status row does", async () => {
  const { default: View, AgentConversationTurn } = await ssrLoadRendererModule('/components/agents/AgentConversationView.jsx')
  const { initializeRendererI18n } = await ssrLoadRendererModule('/i18n/init.mjs')
  await initializeRendererI18n({ uiLocale: 'en' })
  const reason = "'system messages are only supported at the beginning of the conversation' functionality not supported."
  const node = { id: 'node_failed', status: 'failed', providerId: 'gemini', modelId: 'gemini-test', roleLabel: 'Explorer', errorSummary: reason }
  const brief = { id: 'brief_1', role: 'user', authorKind: 'orchestrator', content: 'Inspect the docs.', turnId: 'turn_failed' }
  const html = renderToStaticMarkup(React.createElement(View, { conversation: {
    missing: false, node, nodeId: node.id, ancestry: [], items: [], pending: false, error: '', close() {},
    durableConversation: { turns: [{ id: 'turn_failed', status: 'failed' }], messages: [brief] },
  } }))
  assert.match(html, /This agent could not finish its task\. Check the details\./)
  assert.match(html, /data-ui="turn-error-details"[^>]*>[^<]*system messages are only supported/)
  // A turn that answered, or one that did not fail, shows no failure bubble.
  const answered = renderToStaticMarkup(React.createElement(AgentConversationTurn, { failureText: reason, group: {
    turn: { id: 'turn_ok', status: 'failed' }, executionItems: [],
    messages: [{ id: 'a1', role: 'assistant', content: 'Partial answer.', status: 'completed' }],
  } }))
  assert.doesNotMatch(answered, /could not finish its task/)
  const running = renderToStaticMarkup(React.createElement(AgentConversationTurn, { failureText: reason, group: {
    turn: { id: 'turn_run', status: 'running' }, executionItems: [], messages: [],
  } }))
  assert.doesNotMatch(running, /could not finish its task/)
})

test('an agent turn surfaces live running compaction and settled compacted context notice in its execution stream', async () => {
  const { AgentConversationTurn } = await ssrLoadRendererModule('/components/agents/AgentConversationView.jsx')
  const { initializeRendererI18n } = await ssrLoadRendererModule('/i18n/init.mjs')
  await initializeRendererI18n({ uiLocale: 'en' })
  const startedAt = Date.UTC(2026, 9, 18)

  const runningHtml = renderToStaticMarkup(React.createElement(AgentConversationTurn, {
    threadId: 'thread_1',
    group: {
      turn: { id: 'agent-compact-live', status: 'running' },
      messages: [],
      executionItems: [
        { id: 'c1', nodeSequence: 1, kind: 'agent_context_compaction', phase: 'running', compactionId: 'compaction_1', createdAt: startedAt },
      ],
    },
  }))
  assert.equal(runningHtml.match(/>Compacting context</g)?.length, 1)

  const settledHtml = renderToStaticMarkup(React.createElement(AgentConversationTurn, {
    threadId: 'thread_1',
    group: {
      turn: { id: 'agent-compact-done', status: 'completed' },
      messages: [],
      executionItems: [
        { id: 'c1', nodeSequence: 1, kind: 'agent_context_compaction', phase: 'running', compactionId: 'compaction_1', createdAt: startedAt },
        {
          id: 'c2',
          nodeSequence: 2,
          kind: 'agent_context_compaction',
          phase: 'applied',
          compactionId: 'compaction_1',
          result: {
            status: 'compacted',
            trigger: 'automatic',
            mode: 'local',
            checkpointId: 'ckpt_1',
            summarizedSteps: 42,
            estimatedBeforeTokens: 101254,
            estimatedAfterTokens: 21572,
            summaryText: 'Retained workspace findings.',
          },
          createdAt: startedAt + 8000,
        },
      ],
    },
  }))
  assert.match(settledHtml, /data-ui="compaction-notice"/)
  assert.match(settledHtml, /Context compacted/)
  assert.doesNotMatch(settledHtml, />Compacting context</)
})

test('inter-agent received messages render as non-expandable tool rows in child and parent execution streams', async () => {
  const { AgentConversationTurn } = await ssrLoadRendererModule('/components/agents/AgentConversationView.jsx')
  const { default: useAgentRunStore } = await ssrLoadRendererModule('/store/useAgentRunStore.js')
  const { initializeRendererI18n } = await ssrLoadRendererModule('/i18n/init.mjs')
  const { buildOpenAIProviderToolStatusActivity } = await ssrLoadRendererModule('/components/chat/chat-event-bridge-openai.mjs')
  const { mapActivityToCanonicalExecutionEvents } = await ssrLoadRendererModule('/store/chat/live-execution-store-activity.mjs')
  const { reduceCanonicalExecutionEvent } = await ssrLoadRendererModule('/store/chat/live-execution-canonical-reducer.mjs')
  const { reducePersistedTimelineRecords } = await ssrLoadRendererModule('/store/chat/timeline-execution-event-adapter.mjs')
  const { buildExecutionStreamItems } = await ssrLoadRendererModule('/components/chat/live-execution-stream-items.mjs')
  await initializeRendererI18n({ uiLocale: 'en' })

  const startedAt = Date.UTC(2026, 9, 19)
  const previousState = useAgentRunStore.getState()
  const initialState = useAgentRunStore.getInitialState()
  const previousInitialRuns = initialState.runsById
  const previousInitialNodes = initialState.nodesById
  const nextRuns = {
    ...previousState.runsById,
    run_msg_01: { id: 'run_msg_01', rootNodeId: 'node_root' },
  }
  const nextNodes = {
    ...previousState.nodesById,
    node_root: { id: 'node_root', runId: 'run_msg_01', parentNodeId: null, depth: 0, roleLabel: 'Primary agent' },
    node_luna: { id: 'node_luna', runId: 'run_msg_01', parentNodeId: 'node_root', depth: 1, roleLabel: 'Luna workspace review' },
  }
  initialState.runsById = nextRuns
  initialState.nodesById = nextNodes
  useAgentRunStore.setState({ runsById: nextRuns, nodesById: nextNodes })

  try {
    const childHtml = renderToStaticMarkup(React.createElement(AgentConversationTurn, {
      threadId: 'thread_1',
      group: {
        turn: { id: 'agent-msg-turn', status: 'running' },
        messages: [],
        executionItems: [
          {
            id: 'ev_recv_parent',
            runId: 'run_msg_01',
            nodeId: 'node_luna',
            nodeSequence: 1,
            kind: 'agent_message_received',
            messageId: 'msg_from_parent',
            peerNodeId: 'node_root',
            content: 'SECRET_PARENT_BODY_SHOULD_NOT_SHOW',
            createdAt: startedAt,
          },
          {
            id: 'ev_recv_peer',
            runId: 'run_msg_01',
            nodeId: 'node_sub',
            nodeSequence: 2,
            kind: 'agent_message_received',
            messageId: 'msg_from_peer',
            peerNodeId: 'node_luna',
            content: 'SECRET_PEER_BODY_SHOULD_NOT_SHOW',
            createdAt: startedAt + 1000,
          },
          {
            id: 'ev_sent_echo',
            runId: 'run_msg_01',
            nodeId: 'node_luna',
            nodeSequence: 3,
            kind: 'agent_message_sent',
            messageId: 'msg_sent_out',
            peerNodeId: 'node_root',
            content: 'SECRET_SENT_ECHO_SHOULD_NOT_SHOW',
            createdAt: startedAt + 2000,
          },
        ],
      },
    }))
    assert.match(childHtml, /Received a message from Assistant/)
    assert.match(childHtml, /Received a message from Luna workspace review/)
    assert.doesNotMatch(childHtml, /SECRET_PARENT_BODY_SHOULD_NOT_SHOW/)
    assert.doesNotMatch(childHtml, /SECRET_PEER_BODY_SHOULD_NOT_SHOW/)
    assert.doesNotMatch(childHtml, /SECRET_SENT_ECHO_SHOULD_NOT_SHOW/)
    assert.doesNotMatch(childHtml, /data-ui="execution-evidence-row"[^>]*><button/)
  } finally {
    initialState.runsById = previousInitialRuns
    initialState.nodesById = previousInitialNodes
    useAgentRunStore.setState(previousState)
  }

  // Main chat (parent) live and persisted reload hydration path.
  const payload = {
    threadId: 'thread_1',
    turnId: 'turn_parent_1',
    round: 2,
    toolCallId: 'agent_msg_recv:notice_1',
    toolName: 'agent_message_received',
    type: 'completed',
    status: 'completed',
    agentName: 'Luna workspace review',
    emittedAt: startedAt + 5000,
    durable: true,
  }
  const liveActivity = buildOpenAIProviderToolStatusActivity(payload)
  let liveState = { turnsById: {}, turnOrder: [] }
  for (const event of mapActivityToCanonicalExecutionEvents(liveActivity)) {
    liveState = reduceCanonicalExecutionEvent(liveState, event)
  }
  const liveItems = buildExecutionStreamItems(liveState.turnsById.turn_parent_1)
  assert.equal(liveItems.length, 1)
  assert.equal(liveItems[0].label, 'Received a message from Luna workspace review')
  assert.equal(liveItems[0].statusMark, '✓')
  assert.equal(liveItems[0].expandable, false)
  assert.deepEqual(liveItems[0].evidenceSections, [])

  const persistedState = reducePersistedTimelineRecords([{
    eventId: 77,
    kind: 'provider_tool_status',
    turnId: 'turn_parent_1',
    content: 'Received a message from Luna workspace review',
    createdAt: startedAt + 5000,
    meta: payload,
  }])
  const persistedItems = buildExecutionStreamItems(persistedState.turnsById.turn_parent_1)
  assert.equal(persistedItems.length, 1)
  assert.equal(persistedItems[0].label, 'Received a message from Luna workspace review')
  assert.equal(persistedItems[0].statusMark, '✓')
  assert.equal(persistedItems[0].expandable, false)
  assert.deepEqual(persistedItems[0].evidenceSections, [])
})

test('companion document pending change count uses ICU singular and plural forms', async () => {
  const { initializeRendererI18n } = await ssrLoadRendererModule('/i18n/init.mjs')
  const i18n = await initializeRendererI18n({ uiLocale: 'en' })
  assert.equal(i18n.t('core:companionDock.document.changeCount', { count: 1 }), '1 change')
  assert.equal(i18n.t('core:companionDock.document.changeCount', { count: 2 }), '2 changes')
})

test.after(closeViteSsrLoader)

test('a finished agent turn folds its work like the chat and keeps messages the user sent meanwhile', async () => {
  const { AgentConversationTurn } = await ssrLoadRendererModule('/components/agents/AgentConversationView.jsx')
  const { initializeRendererI18n } = await ssrLoadRendererModule('/i18n/init.mjs')
  await initializeRendererI18n({ uiLocale: 'en' })
  const startedAt = Date.UTC(2026, 9, 17)
  const html = renderToStaticMarkup(React.createElement(AgentConversationTurn, { group: {
    turn: { id: 'agent-folded-turn', status: 'completed' },
    executionItems: [
      { id: 's1', toolCallId: 'c1', nodeSequence: 1, kind: 'agent_tool_started', toolName: 'read_file', toolInput: { path: 'package.json' }, createdAt: startedAt },
      { id: 'e1', toolCallId: 'c1', nodeSequence: 2, kind: 'agent_tool_completed', toolName: 'read_file', status: 'completed', createdAt: startedAt + 1000 },
      { id: 'm1', clientMessageId: 'mid-1', nodeSequence: 3, kind: 'agent_user_turn_message', content: 'Check the lockfile too.', createdAt: startedAt + 9000 },
    ],
    messages: [{ id: 'a1', role: 'assistant', kind: 'final', content: 'Both are fine.', status: 'complete' }],
  } }))
  assert.match(html, /data-ui="settled-work-toggle"/)
  assert.match(html, /Worked for 9s/)
  assert.match(html, /Check the lockfile too\./)
  assert.match(html, /Both are fine\./)
  assert.doesNotMatch(html, />Completed</)
})
