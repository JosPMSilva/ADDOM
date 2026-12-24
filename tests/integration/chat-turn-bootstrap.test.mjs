import test from 'node:test'
import assert from 'node:assert/strict'

import { bootstrapTurnHistory } from '../../src/main/chat/chat-turn-bootstrap.mjs'
import { sanitizeHistoryMessageForModel } from '../../src/renderer/components/chat/chat-panel-attachment-utils.mjs'
import { estimateDispatchedPromptOccupancy } from '../../src/main/chat/context-occupancy-estimator.mjs'

test('bootstrap cost telemetry includes the enabled tools with the completed system prompt', async () => {
  const sent = []
  const activeToolDefinitions = { read_file: { description: 'Read a project file. '.repeat(200), inputSchema: { type: 'object' } } }
  const history = await bootstrapTurnHistory({ history: [{ role: 'user', content: 'Read the file.' }],
    providerId: 'deepseek', model: 'deepseek-chat', modeSystemPrompt: 'Follow the project instructions.',
    runtimeContextBlock: '[ADDOM Runtime Context]', activeToolDefinitions,
    send: (channel, payload) => sent.push({ channel, payload }) })
  const estimate = sent.find((event) => event.channel === 'chat:cost-estimate').payload
  assert.equal(estimate.estimatedInputTokens, estimateDispatchedPromptOccupancy({ history, activeToolDefinitions,
    providerId: 'deepseek', model: 'deepseek-chat' }).tokenEstimate)
})

test('a stopped reply keeps its partial text without moving the base prompt into the conversation', async () => {
  const stopped = sanitizeHistoryMessageForModel({
    role: 'assistant', status: 'cancelled',
    content: 'Build output so far\n\n[Stop requested. Stopping after current action.]',
  })
  const history = await bootstrapTurnHistory({
    history: [{ role: 'user', content: 'Run the build' }, stopped, { role: 'user', content: 'What is 2+2?' }],
    modeSystemPrompt: 'You are ADDOM, base prompt.', delegationAvailable: true,
  })
  assert.equal(history[0].role, 'system')
  assert.match(history[0].content, /^You are ADDOM/)
  assert.equal(history.slice(1).some(message => message.role === 'system'), false)
  assert.equal(history[2].role, 'assistant')
  assert.match(history[2].content, /Build output so far/)
  assert.equal(history[2].content, 'Build output so far\n\n[Stop requested. Stopping after current action.]')
  assert.doesNotMatch(history[2].content, /ADDOM prior-turn context/)
  assert.match(history[2].addomHistory.contextNotes[0], /Recorded tool results determine.*Do not resume/)
})

test('bootstrap only refreshes a leading system prompt, never a later context prelude', async () => {
  const history = await bootstrapTurnHistory({
    history: [{ role: 'user', content: 'Earlier request' }, { role: 'system', content: 'Current context prelude' }],
    modeSystemPrompt: 'You are ADDOM, base prompt.', delegationAvailable: true,
  })
  assert.equal(history[0].role, 'system')
  assert.equal(history[2].content, 'Current context prelude')
})

test('bootstrapTurnHistory emits prompt-composition telemetry', async () => {
  const sent = []
  const persisted = []
  const history = await bootstrapTurnHistory({
    history: [{ role: 'system', content: 'You are ADDOM.' }],
    mode: 'execute',
    modeSystemPrompt: 'You are ADDOM.',
    runtimeContextBlock: '[ADDOM Runtime Context]\nOS: Windows',
    providerId: 'openai',
    model: 'gpt-5.3-codex',
    userMessage: 'Investigate the bug',
    projectFolder: '',
    activeThreadId: 'thread-1',
    activeTurnId: 'turn-1',
    delegationAvailable: true,
    executionBriefPrompt: '[ADDOM EXECUTION BRIEF]\nEnabled tools: agent_catalog, delegate_tasks\n[ADDOM EXECUTION BRIEF END]',
    emitPromptComposition: true,
    send: (channel, payload) => sent.push({ channel, payload }),
    persistTimelineEvent: (kind, payload) => persisted.push({ kind, payload }),
  })

  assert.equal(history.length, 1)
  const promptTelemetry = sent.find((entry) => entry.channel === 'chat:prompt-composition')
  assert.ok(promptTelemetry)
  assert.equal(promptTelemetry.payload.threadId, 'thread-1')
  assert.equal(promptTelemetry.payload.turnId, 'turn-1')
  assert.equal(promptTelemetry.payload.delegationAvailable, true)
  assert.ok(promptTelemetry.payload.systemPromptTokens > 0)
  const persistedTelemetry = persisted.find((entry) => entry.kind === 'prompt_composition')
  assert.ok(persistedTelemetry)
})

test('bootstrapTurnHistory does not emit prompt-composition telemetry when developer diagnostics are disabled', async () => {
  const sent = []
  const persisted = []

  await bootstrapTurnHistory({
    history: [{ role: 'system', content: 'You are ADDOM.' }],
    mode: 'execute',
    modeSystemPrompt: 'You are ADDOM.',
    runtimeContextBlock: '[ADDOM Runtime Context]\nOS: Windows',
    providerId: 'openai',
    model: 'gpt-5.3-codex',
    userMessage: 'Hey',
    projectFolder: '',
    activeThreadId: 'thread-2',
    activeTurnId: 'turn-2',
    delegationAvailable: false,
    executionBriefPrompt: '[ADDOM EXECUTION BRIEF]\nEnabled tools: read_file\n[ADDOM EXECUTION BRIEF END]',
    emitPromptComposition: false,
    send: (channel, payload) => sent.push({ channel, payload }),
    persistTimelineEvent: (kind, payload) => persisted.push({ kind, payload }),
  })

  assert.equal(sent.some((entry) => entry.channel === 'chat:prompt-composition'), false)
  assert.equal(persisted.some((entry) => entry.kind === 'prompt_composition'), false)
})

test('bootstrapTurnHistory refreshes generated ADDOM system instructions for each turn', async () => {
  const history = await bootstrapTurnHistory({
    history: [{
      role: 'system',
      content: 'You are ADDOM.\n\n[ADDOM Internal Plan Direction Synthesis]\nSynthesis request ID: stale-request',
    }],
    mode: 'plan',
    modeSystemPrompt: 'You are ADDOM.\n\n[ADDOM Modes]\nPlan safely.\n\n[ADDOM Internal Plan Direction Synthesis]\nSynthesis request ID: current-request',
    runtimeContextBlock: '[ADDOM Runtime Context]\nOS: Windows',
    modeRulesPrompt: '[ADDOM Modes]\nPlan safely.',
    providerId: 'openai',
    model: 'gpt-5.6-codex',
    userMessage: '',
    projectFolder: '',
    activeThreadId: 'thread-plan',
    activeTurnId: 'turn-plan',
    delegationAvailable: false,
    executionBriefPrompt: '[ADDOM EXECUTION BRIEF]\nEnabled tools: plan_direction_finalize\n[ADDOM EXECUTION BRIEF END]',
  })

  assert.match(history[0].content, /Synthesis request ID: current-request/)
  assert.doesNotMatch(history[0].content, /Synthesis request ID: stale-request/)
  assert.equal(history[0].content.split('[ADDOM Modes]').length, 2)
})
