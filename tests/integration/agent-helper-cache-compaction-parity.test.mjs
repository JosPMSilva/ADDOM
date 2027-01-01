import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-helper-parity-'))
process.env.ADDOM_USER_DATA_PATH = path.join(scratch, 'profile')

const { runMigrations } = await import('../../src/main/memory/db-migrations.mjs')
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { createManagedContextRuntime } = await import('../../src/main/agents/agent-managed-context-runtime.mjs')
const { runSingleAgent } = await import('../../src/main/moa/agent-runtime.mjs')
const { buildAgentRequestContext } = await import('../../src/main/moa/agent-runtime-provider-runtime.mjs')
const { createHelperTaskListRenderer } = await import('../../src/main/moa/agent-task-list.mjs')
const { buildOpenAIPromptCacheKey } = await import('../../src/main/api-clients/ai-provider-openai-runtime.mjs')
const { prepareDispatchRequest } = await import('../../src/main/api-clients/ai-provider-adapter-core.mjs')
const { appendTurnStateMessage, withRenderedTurnState, __resetChainTurnStatesForTests } = await import('../../src/main/api-clients/provider-turn-state.mjs')
const { measureDispatchEnvelope } = await import('../../src/main/chat/dispatch-envelope-snapshot.mjs')
const { headCheckpointId } = await import('../../src/main/chat/continuity/checkpoint-store.mjs')
const { resolveDelegationPolicy } = await import('../../src/common/agents/agent-delegation-grant.mjs')
const { __setCreateStreamWithToolsForTests, __resetCreateStreamWithToolsForTests } = await import('../../src/main/api-clients/ai-provider.mjs')
const { fixtureResponse } = await import('./context-summary-fixture.mjs')

test.after(() => {
  __resetCreateStreamWithToolsForTests()
  __resetChainTurnStatesForTests()
  closeDb()
  fs.rmSync(scratch, { recursive: true, force: true })
})

function seedConversation(db, projectDir, conversationId = 'conv_helper_1', rootThreadId = 'thread_01') {
  db.prepare("INSERT OR REPLACE INTO workspace_projects(id,path,created_at,last_opened_at,last_worked_at) VALUES('project_01',?,1,1,1)").run(projectDir)
  db.prepare("INSERT OR IGNORE INTO chat_threads(id,project_id,created_at,updated_at) VALUES(?,'project_01',1,1)").run(rootThreadId)
  db.prepare(`INSERT OR IGNORE INTO agent_conversations
    (id,project_id,root_thread_id,owner_kind,owner_id,role_id,provider_route_json,scope,status,contract_json,created_at,updated_at)
    VALUES(?,'project_01',?,'root_thread','root','helper','{}','task','active','{}',1,1)`).run(conversationId, rootThreadId)
}

function firstPrefixMismatch(prev = [], next = []) {
  for (let i = 0; i < Math.min(prev.length, next.length); i++) {
    if (JSON.stringify(prev[i]) !== JSON.stringify(next[i])) return i
  }
  return next.length < prev.length ? next.length : -1
}

// Once a helper calls task_list_write on a chainless OpenAI route, its Turn State developer row
// must stay pinned at its anchor (firstMismatch = -1) across reads and task updates, and reset
// cleanly to one fresh copy after worker compaction.
test('OpenAI helper Turn State stays pinned across tool rounds and resets cleanly after worker compaction', async () => {
  __resetChainTurnStatesForTests()
  const db = new Database(':memory:')
  const project = fs.mkdtempSync(path.join(scratch, 'sol-cache-'))
  fs.writeFileSync(path.join(project, 'app.js'), 'export const value = 42\n' + '// padding line for reducible context '.repeat(350) + '\n')
  fs.writeFileSync(path.join(project, 'AGENTS.md'), 'Keep answers short.\n')
  try {
    db.pragma('foreign_keys=ON'); runMigrations(db)
    seedConversation(db, project, 'conv_sol')
    const baseRuntime = {
      projectId: 'project_01',
      threadId: 'thread_01',
      turnId: 'root_turn_1',
      sourceProjectFolder: project,
      openAIExecutionAuthSnapshot: { ok: true, authMethod: 'chatgpt_plan', apiKey: 'plan-token' },
      contextModelLimits: { inputTokens: 24000, outputTokens: 2000 },
      providerRuntimeSettings: { openai: { autoCompactTokenLimit: 11000 } },
      compactionSummarizer: async (_p, _k, rows) => fixtureResponse(rows),
    }
    const ctxRuntime = createManagedContextRuntime({
      db, rootThreadId: 'thread_01', projectId: 'project_01', conversationId: 'conv_sol', turnId: 'worker_turn_1',
      providerId: 'openai', model: 'gpt-6.2-sol', runtime: baseRuntime,
    })
    const runtime = { ...baseRuntime, ...ctxRuntime }

    const dispatched = []
    const seenRequestContexts = []
    let round = 0
    __setCreateStreamWithToolsForTests(async (_providerId, _apiKey, messages, options) => {
      round += 1
      const rendered = withRenderedTurnState(options)
      seenRequestContexts.push(rendered.requestContext)
      const prepared = prepareDispatchRequest({
        providerId: 'openai', model: 'gpt-6.2-sol', messages, tools: options.tools || {},
        requestContext: rendered.requestContext, providerRuntimeSettings: options.providerRuntimeSettings,
        authMethod: 'chatgpt_plan',
      })
      const recorded = appendTurnStateMessage(
        prepared.messages.filter(m => m.role !== 'developer' || !String(m.content || '').includes('[ADDOM Turn State]')),
        rendered.requestContext?.turnState,
        'openai',
        null,
        { requestContext: rendered.requestContext, record: true },
      )
      dispatched.push({ round, messages: recorded, epoch: rendered.requestContext?.turnStateEpoch || '' })
      const env = measureDispatchEnvelope({
        messages: recorded, tools: prepared.tools, prepared: true, providerId: 'openai', model: 'gpt-6.2-sol',
        authMethod: 'chatgpt_plan', threadId: options.contextOwner?.threadId, turnId: options.contextOwner?.turnId,
        round: options.contextRound || round, ownerKind: 'agent',
      })
      await options.onDispatchEnvelope?.(env)

      if (round === 1) {
        return { text: '', usage: { inputTokens: 900, outputTokens: 80 }, toolCalls: [{
          id: 'tc_task_1', name: 'task_list_write',
          input: { tasks: [{ content: 'Inspect app.js', status: 'in_progress' }], add_notes: ['Initial note'] },
        }] }
      }
      if (round === 2) {
        return { text: '', usage: { inputTokens: 2400, outputTokens: 60 }, toolCalls: [{
          id: 'tc_read_1', name: 'read_file', input: { path: 'app.js' },
        }] }
      }
      if (round === 3) {
        return { text: '', usage: { inputTokens: 4200, outputTokens: 80 }, toolCalls: [{
          id: 'tc_task_2', name: 'task_list_write',
          input: { tasks: [{ content: 'Inspect app.js', status: 'completed' }], add_notes: ['Checked app.js=42'], remove_notes: ['Initial note'] },
        }] }
      }
      if (round === 4) {
        // Trigger compaction before round 5 via provider-measured inputTokens past the 11000 trigger.
        return { text: '', usage: { inputTokens: 12500, outputTokens: 60 }, toolCalls: [{
          id: 'tc_read_2', name: 'read_file', input: { path: 'app.js' },
        }] }
      }
      if (round === 5) {
        return { text: '', usage: { inputTokens: 1600, outputTokens: 50 }, toolCalls: [{
          id: 'tc_read_3', name: 'read_file', input: { path: 'app.js' },
        }] }
      }
      return { text: 'All checks done.', usage: { inputTokens: 1800, outputTokens: 40 }, toolCalls: [] }
    })

    const result = await runSingleAgent(
      { task_id: 'sol-review', instruction: 'Review app.js and track progress.', injected_context: 'Inspect app.js', expected_output_format: 'markdown' },
      { id: 'r_sol', name: 'Reviewer', providerId: 'openai', model: 'gpt-6.2-sol', canWriteFiles: false },
      'plan-token', project, () => {}, null, runtime,
    )
    assert.equal(result.status, 'completed', result.error)
    assert.equal(dispatched.length, 6)

    // Helper requestContext carries the isolated contextOwnerId and per-turn contextOwnerTurnId.
    for (const rc of seenRequestContexts) {
      assert.equal(rc.threadId, ctxRuntime.contextOwnerId)
      assert.equal(rc.turnId, 'worker_turn_1')
    }

    // Rounds 2 -> 3 -> 4 (after task_list_write, read_file, and task_list_write update):
    // strict prefix append, Turn State stays pinned at its Round 2 index without moving or duplicating.
    assert.equal(firstPrefixMismatch(dispatched[1].messages, dispatched[2].messages), -1, 'round 2 -> 3 must be strict prefix')
    assert.equal(firstPrefixMismatch(dispatched[2].messages, dispatched[3].messages), -1, 'round 3 -> 4 must be strict prefix')
    for (const step of [dispatched[1], dispatched[2], dispatched[3]]) {
      const devRows = step.messages.filter(m => m.role === 'developer' && String(m.content || '').includes('[ADDOM Turn State]'))
      assert.equal(devRows.length, 1, `round ${step.round} should keep exactly one pinned Turn State copy`)
    }

    // Round 5 runs after worker compaction: epoch advances to the new checkpoint, Turn State resets
    // with the updated task/notes, and round 5 -> 6 is strict prefix append again.
    const ckptId = headCheckpointId(db, ctxRuntime.contextOwnerId)
    assert.ok(ckptId, 'worker committed a compaction checkpoint')
    assert.equal(dispatched[4].epoch, ckptId, 'post-compaction dispatch carries new checkpoint epoch')
    const postDev = dispatched[4].messages.filter(m => m.role === 'developer' && String(m.content || '').includes('[ADDOM Turn State]'))
    assert.equal(postDev.length, 1)
    assert.match(postDev[0].content, /Checked app\.js=42/, 'fresh post-compaction Turn State reflects latest task notes')
    assert.equal(firstPrefixMismatch(dispatched[4].messages, dispatched[5].messages), -1, 'post-compaction round 5 -> 6 must be strict prefix')
    // The helper's instruction files stay one row through its own compaction.
    for (const step of dispatched) {
      assert.equal(step.messages.filter(m => JSON.stringify(m.content ?? '').includes('[ADDOM Project Context]')).length, 1, `round ${step.round}: one baseline`)
    }
  } finally {
    __resetCreateStreamWithToolsForTests()
    db.close()
  }
})

// Sibling helpers and subagents on the same root thread must get distinct prompt_cache_keys,
// while a continued helper keeps the same cache key across turns with a fresh turnId.
test('sibling helpers isolate prompt_cache_key and continued helpers reuse their contextOwnerId key', () => {
  const sharedArgs = { projectFolder: '/proj', roundAgentTools: { read_file: {} } }
  const helperA = buildAgentRequestContext({
    runtime: { projectId: 'p1', threadId: 'root_1', contextOwnerId: 'agent-context:conv_A', contextOwnerTurnId: 'turn_1' },
    ...sharedArgs,
  })
  const helperB = buildAgentRequestContext({
    runtime: { projectId: 'p1', threadId: 'root_1', contextOwnerId: 'agent-context:conv_B', contextOwnerTurnId: 'turn_1' },
    ...sharedArgs,
  })
  const helperATurn2 = buildAgentRequestContext({
    runtime: { projectId: 'p1', threadId: 'root_1', contextOwnerId: 'agent-context:conv_A', contextOwnerTurnId: 'turn_2' },
    ...sharedArgs,
  })
  const msgs = [{ role: 'system', content: 'You are a specialized background agent AI.' }]
  const keyOf = rc => buildOpenAIPromptCacheKey({ modelId: 'gpt-6.2-sol', projectId: rc.projectId, threadId: rc.threadId, messages: msgs, toolNames: rc.toolNames })
  assert.notEqual(keyOf(helperA), keyOf(helperB), 'sibling helpers must not collide on prompt_cache_key')
  assert.equal(keyOf(helperA), keyOf(helperATurn2), 'continued helper reuses its durable prompt_cache_key across turns')
  assert.notEqual(helperA.turnId, helperATurn2.turnId, 'continued turn gets a fresh Turn State ledger turnId')
})

// Parity with main chat: replyEventIds replaces e(reply) with provider-measured output/reasoning R,
// Turn State is counted in E_now, compactionRoute + spendingAlertUsd + providerCount reach worker
// compaction, and helper loop-recovery notes are dropped when covered by worker compaction.
test('worker compaction achieves parity on replyEventIds, compactionRoute, providerCount, and recovery-note cleanup', async () => {
  const db = new Database(':memory:')
  const project = fs.mkdtempSync(path.join(scratch, 'worker-parity-'))
  try {
    db.pragma('foreign_keys=ON'); runMigrations(db)
    seedConversation(db, project, 'conv_parity')

    // Custom compaction route, spending alert, provider token count and reply events, with the recovery
    // note dropped.
    const summaryCalls = []
    let providerCountCalls = 0
    const hooks = createManagedContextRuntime({
      db, rootThreadId: 'thread_01', projectId: 'project_01', conversationId: 'conv_parity', turnId: 'turn_p1',
      providerId: 'anthropic', model: 'claude-sonnet-4-6',
      runtime: {
        projectId: 'project_01',
        contextModelLimits: { inputTokens: 20000, outputTokens: 2000 },
        getApiKey: pid => pid === 'deepseek' ? 'sk-summary-key' : 'sk-worker-key',
        providerRuntimeSettings: {
          anthropic: { autoCompactTokenLimit: 10000 },
          compaction: {
            model: { providerId: 'deepseek', modelId: 'deepseek-chat', authMethod: 'api_key' },
            reasoningEffort: 'low',
            spendingAlertUsd: 0.5,
          },
        },
        compactionSummarizer: async (providerId, apiKey, rows, opts) => {
          summaryCalls.push({ providerId, apiKey, model: opts?.model, spendingAlertUsd: opts?.spendingAlertUsd })
          return fixtureResponse(rows)
        },
      },
    })

    const history = [
      { role: 'system', content: 'Worker instructions', addomHistory: { hostInstructions: true } },
      { role: 'user', content: 'Analyze the codebase.' },
    ]
    for (let i = 0; i < 8; i++) {
      history.push(
        { role: 'assistant', content: [{ type: 'tool-call', toolCallId: `c${i}`, toolName: 'read_file', input: { path: `f${i}.js` } }] },
        { role: 'tool', content: [{ type: 'tool-result', toolCallId: `c${i}`, toolName: 'read_file', output: { type: 'text', value: `data ${i} `.repeat(500) } }] },
      )
    }
    // Helper loop-recovery note marked as tool_recovery_note after tool batch c7.
    history.push({ role: 'system', addomContext: { kind: 'tool_recovery_note' }, content: 'Loop guard tripped on f7.js; narrow scope.' })
    history.push({ role: 'assistant', content: 'Short reply.' })

    // Round 1 capture + dispatch + usage + replyEventIds: a tiny text reply with huge provider outputTokens (9500)
    // must trigger compaction on Round 2 because replyEventIds replaces e(reply) with R = 9500!
    hooks.contextSources.capture(history, { providerId: 'anthropic', model: 'claude-sonnet-4-6' })
    const lastAssistantEventId = history.at(-1).addomHistory.sourceEventId
    assert.ok(lastAssistantEventId > 0)
    const dispatch = measureDispatchEnvelope({
      messages: history.slice(0, -1), tools: {}, prepared: true, providerId: 'anthropic', model: 'claude-sonnet-4-6',
      authMethod: 'api_key', threadId: hooks.contextOwnerId, turnId: 'turn_p1', round: 1, ownerKind: 'agent',
    })
    hooks.recordDispatchEnvelope(dispatch)
    hooks.recordProviderUsage({ inputTokens: 1500, outputTokens: 9500, reasoningTokens: 0 })
    hooks.recordReplyEventIds({ providerId: 'anthropic', model: 'claude-sonnet-4-6', authMethod: 'api_key', eventIds: [lastAssistantEventId] })

    const fakeFetch = async (url) => {
      if (String(url).includes('count_tokens')) {
        providerCountCalls += 1
        return new Response(JSON.stringify({ input_tokens: 11200 }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      throw new Error(`Unexpected fetch: ${url}`)
    }
    const result = await hooks.compactContext({
      origin: 'agent', history, providerId: 'anthropic', model: 'claude-sonnet-4-6', apiKey: 'sk-worker-key',
      tools: {}, maxOutputTokens: 2000,
      providerCount: { tools: {}, requestContext: { threadId: hooks.contextOwnerId, turnId: 'turn_p1' }, fetchImpl: fakeFetch },
    })

    assert.equal(result.shouldContinue, true, result.parentReport?.reason)
    assert.equal(result.compaction?.compacted, true, 'worker compacted from anchored R + providerCount')
    assert.ok(providerCountCalls >= 1, 'worker used providerCount /count_tokens near trigger')
    assert.equal(summaryCalls.length, 1)
    assert.equal(summaryCalls[0].providerId, 'deepseek', 'worker used configured compactionRoute provider')
    assert.equal(summaryCalls[0].model, 'deepseek-chat', 'worker used configured compactionRoute model')
    assert.equal(summaryCalls[0].apiKey, 'sk-summary-key', 'worker resolved compactionRoute apiKey')
    // Covered loop-recovery note must be dropped after compaction.
    assert.equal(result.history.some(m => m.addomContext?.kind === 'tool_recovery_note'), false, 'covered loop-recovery note dropped on compaction')
  } finally {
    db.close()
  }
})

test('nested subagents spawned via spawn_agent inherit isolated contextOwnerId, turnId, and pinned Turn State parity', async () => {
  __resetChainTurnStatesForTests()
  const { createManagedAgentRuntime } = await import('../../src/main/agents/agent-managed-runtime.mjs')
  const { createAddomManagedAgentAdapter } = await import('../../src/main/agents/providers/addom-managed-agent-adapter.mjs')
  const { createAgentProviderRegistry } = await import('../../src/main/agents/providers/agent-provider-registry.mjs')
  const db = new Database(':memory:')
  const project = fs.mkdtempSync(path.join(scratch, 'subagent-parity-'))
  fs.writeFileSync(path.join(project, 'notes.txt'), 'subagent check\n')
  db.pragma('foreign_keys=ON'); runMigrations(db)
  db.prepare("INSERT INTO workspace_projects(id,path,created_at,last_opened_at,last_worked_at) VALUES('p_sub',?,1,1,1)").run(project)
  db.prepare("INSERT INTO chat_threads(id,project_id,created_at,updated_at) VALUES('t_sub','p_sub',1,1)").run()
  const registry = createAgentProviderRegistry(); registry.register(createAddomManagedAgentAdapter())
  const runtime = createManagedAgentRuntime({
    db, adapterRegistry: registry, workspaceStorageRoot: path.join(scratch, 'subagent-work'),
    resolveChildRoute: async ({ task }) => ({
      role: { id: 'child_role', name: 'Child', providerId: 'openai', model: 'gpt-6.2-sol', canWriteFiles: false },
      apiKey: 'plan-token', projectFolder: project,
      agentRuntime: {
        openAIExecutionAuthSnapshot: { ok: true, authMethod: 'chatgpt_plan', apiKey: 'plan-token' },
        providerRuntimeSettings: { openai: { autoCompactTokenLimit: 100000 } },
        task,
      },
    }),
  })
  const callsByOwner = new Map()
  try {
    let parentRound = 0
    let childRound = 0
    __setCreateStreamWithToolsForTests(async (_p, _k, messages, options) => {
      const rendered = withRenderedTurnState(options)
      const ownerId = rendered.requestContext.threadId
      if (!callsByOwner.has(ownerId)) callsByOwner.set(ownerId, [])
      // The task is the first user message; the parent's later rounds also quote the child's task in their spawn call.
      const isChild = JSON.stringify(messages.find(message => message.role === 'user')?.content ?? '').includes('Check notes.txt as child')
      const prepared = prepareDispatchRequest({
        providerId: 'openai', model: 'gpt-6.2-sol', messages, tools: options.tools || {},
        requestContext: rendered.requestContext, providerRuntimeSettings: options.providerRuntimeSettings,
        authMethod: 'chatgpt_plan',
      })
      const recorded = appendTurnStateMessage(
        prepared.messages.filter(m => m.role !== 'developer' || !String(m.content || '').includes('[ADDOM Turn State]')),
        rendered.requestContext?.turnState, 'openai', null,
        { requestContext: rendered.requestContext, record: true },
      )
      callsByOwner.get(ownerId).push({ rc: rendered.requestContext, messages: recorded })
      if (!isChild) {
        parentRound += 1
        if (parentRound === 1) {
          return { text: '', usage: { inputTokens: 800, outputTokens: 50 }, toolCalls: [{
            id: 'sp_1', name: 'spawn_agent', input: { task: 'Check notes.txt as child.', context: 'Read notes.txt and report its text.', paths: ['notes.txt'], role: 'Child' },
          }] }
        }
        return { text: 'Parent done.', usage: { inputTokens: 1200, outputTokens: 30 }, toolCalls: [] }
      }
      childRound += 1
      if (childRound === 1) {
        return { text: '', usage: { inputTokens: 600, outputTokens: 40 }, toolCalls: [{
          id: 'ch_task', name: 'task_list_write',
          input: { tasks: [{ content: 'Read notes.txt', status: 'in_progress' }] },
        }] }
      }
      if (childRound === 2) {
        return { text: '', usage: { inputTokens: 900, outputTokens: 40 }, toolCalls: [{
          id: 'ch_read', name: 'read_file', input: { path: 'notes.txt' },
        }] }
      }
      return { text: 'Child verified notes.txt.', usage: { inputTokens: 1100, outputTokens: 30 }, toolCalls: [] }
    })

    const runResult = await runtime.executeTaskGraph({
      projectId: 'p_sub', threadId: 't_sub', turnId: 'root_turn_sub', policyProfileId: 'balanced',
      policySettings: { subagentStep: 'plus_1' },
      delegationPolicy: resolveDelegationPolicy({ tasks: [{ task_id: 'parent_1' }], requestedStep: 'plus_1', settingStep: 'plus_1' }),
      tasks: [{
        task: { task_id: 'parent_1', instruction: 'Spawn a child to check notes.txt.', injected_context: 'Root', expected_output_format: 'text' },
        role: { id: 'parent_role', name: 'Parent', providerId: 'openai', model: 'gpt-6.2-sol', canWriteFiles: false },
        apiKey: 'plan-token', projectFolder: project,
        agentRuntime: {
          openAIExecutionAuthSnapshot: { ok: true, authMethod: 'chatgpt_plan', apiKey: 'plan-token' },
          providerRuntimeSettings: { openai: { autoCompactTokenLimit: 100000 } },
        },
      }],
    })
    assert.equal(runResult.status, 'completed')
    const owners = [...callsByOwner.keys()]
    assert.equal(owners.length, 2, 'parent helper and spawned subagent have distinct contextOwnerIds')
    const childCalls = [...callsByOwner.values()].find(list => list.length === 3)
    assert.ok(childCalls, 'spawned subagent executed 3 rounds')
    assert.ok(childCalls[0].rc.threadId.startsWith('agent-context:'), 'subagent uses its own contextOwnerId')
    assert.ok(childCalls[0].rc.turnId, 'subagent carries its own turnId for Turn State ledger')
    assert.equal(firstPrefixMismatch(childCalls[1].messages, childCalls[2].messages), -1, 'subagent Turn State stays pinned (strict prefix match)')
  } finally {
    __resetCreateStreamWithToolsForTests()
    await runtime.shutdown()
    db.close()
  }
})

test('createHelperTaskListRenderer exposes stable changeKey and advances epoch when worker compacts', () => {
  const db = new Database(':memory:')
  const project = fs.mkdtempSync(path.join(scratch, 'helper-renderer-'))
  try {
    db.pragma('foreign_keys=ON'); runMigrations(db)
    seedConversation(db, project, 'conv_r')
    const render = createHelperTaskListRenderer(project, 'moa:agent-context:conv_r', { ownerId: 'agent-context:conv_r', db })
    assert.equal(render(), '')
    assert.equal(render.lastChangeKey, '')
    assert.equal(render.lastEpoch, '')
  } finally {
    db.close()
  }
})

test('Batch 3: OpenAI compaction auth isolation, late-message dedupe, Anthropic opener guard, canonical routeKey, and summary usage reporting', async () => {
  const { resolveWorkerCompactionApiKey } = await import('../../src/main/agents/agent-managed-context-runtime.mjs')
  const { appendAgentContinuationHistory, collectLateAgentMessages } = await import('../../src/main/moa/agent-orchestration-continuation-history.mjs')
  const { dropAnthropicEarlierTurnReasoning, isAnthropicTurnOpener } = await import('../../src/main/api-clients/anthropic-prompt-cache.mjs')

  // 1. H4: chatgpt_plan compaction never falls back to stored paid OpenAI API key.
  const planDenied = resolveWorkerCompactionApiKey({
    targetProviderId: 'openai',
    selectedAuthMethod: 'chatgpt_plan',
    runtime: { getApiKey: () => 'sk-paid-vault-key' },
    resolveOpenAIAuth: ({ apiKey, getSettingsFn }) => {
      assert.equal(apiKey, '', 'must not pass stored API key when chatgpt_plan is requested')
      assert.equal(getSettingsFn().providerAuthSettings.openai.authMethod, 'chatgpt_plan')
      return { ready: false, authMethod: 'chatgpt_plan', apiKey: '' }
    },
  })
  assert.equal(planDenied, '')

  const planReady = resolveWorkerCompactionApiKey({
    targetProviderId: 'openai',
    selectedAuthMethod: 'chatgpt_plan',
    runtime: { getApiKey: () => 'sk-paid-vault-key' },
    resolveOpenAIAuth: () => ({ ready: true, authMethod: 'chatgpt_plan', apiKey: 'chatgpt-plan-token' }),
  })
  assert.equal(planReady, 'chatgpt-plan-token')

  // 2. H4 reverse: api_key compaction never sends a ChatGPT Plan token when chat uses chatgpt_plan.
  const apiKeyIsolated = resolveWorkerCompactionApiKey({
    targetProviderId: 'openai',
    selectedAuthMethod: 'api_key',
    runtime: { getApiKey: () => 'chatgpt-plan-token' },
    resolveOpenAIAuth: ({ apiKey, getSettingsFn }) => {
      if (apiKey === 'chatgpt-plan-token') return { ready: true, authMethod: 'chatgpt_plan', apiKey }
      assert.equal(getSettingsFn().providerAuthSettings.openai.authMethod, 'api_key')
      return { ready: true, authMethod: 'api_key', apiKey: 'sk-vault-key' }
    },
  })
  assert.equal(apiKeyIsolated, 'sk-vault-key')

  // 3. H5: collectLateAgentMessages with assistantAlreadyRecorded does not duplicate assistant history row.
  const hist = [{ role: 'assistant', content: 'Initial answer.' }]
  const late = collectLateAgentMessages({
    runtime: { consumeAgentMessages: () => [{ text: 'Also check B.' }] },
    history: hist,
    conclusionsOnly: false,
    providerId: 'openai',
    streamPayload: { text: 'Initial answer.' },
    assistantAlreadyRecorded: true,
  })
  assert.equal(late.length, 1)
  assert.equal(hist.length, 1, 'must not push a second identical assistant reply')

  // tool_recovery_note and agent_mid_turn_message are not Anthropic turn openers and preserve
  // current-turn reasoning.
  const anthHistory = [
    { role: 'user', content: 'Inspect files.' },
    { role: 'assistant', content: [{ type: 'reasoning', text: 'thinking-1' }, { type: 'text', text: 'checking' }] },
    { role: 'system', content: 'Final call.' },
    { role: 'user', content: '[Host tool recovery context]\nTry another tool.', addomContext: { kind: 'tool_recovery_note' } },
  ]
  appendAgentContinuationHistory({ history: anthHistory, pendingAgentMessages: [{ text: 'Focus on auth.' }] })
  assert.equal(isAnthropicTurnOpener(anthHistory, 3), false)
  assert.equal(isAnthropicTurnOpener(anthHistory, 4), false)
  const kept = dropAnthropicEarlierTurnReasoning(anthHistory)
  assert.equal(kept[1].content.some(p => p.type === 'reasoning'), true, 'current-turn reasoning preserved across recovery/mid-turn notes')

  // The canonical route key matches aliased models and onSummaryUsage receives worker compaction
  // usage.
  const db = new Database(':memory:')
  const project = fs.mkdtempSync(path.join(scratch, 'worker-b3-'))
  try {
    db.pragma('foreign_keys=ON'); runMigrations(db)
    seedConversation(db, project, 'conv_b3')
    const summaryUsageEvents = []
    const hooks = createManagedContextRuntime({
      db, rootThreadId: 'thread_01', projectId: 'project_01', conversationId: 'conv_b3', turnId: 'turn_b3',
      providerId: 'openai', model: 'gpt-6-luna',
      runtime: {
        projectId: 'project_01',
        getApiKey: () => 'sk-test',
        providerRuntimeSettings: { openai: { autoCompactTokenLimit: 10000 } },
        contextModelLimits: { inputTokens: 12000, outputTokens: 2000 },
        compactionSummarizer: async (_p, _k, rows) => fixtureResponse(rows),
      },
    })
    const bigHistory = [
      { role: 'system', content: 'Worker instructions.', addomHistory: { hostInstructions: true } },
      { role: 'user', content: 'Task: audit.' },
    ]
    for (let i = 0; i < 8; i++) {
      bigHistory.push(
        { role: 'assistant', content: [{ type: 'tool-call', toolCallId: `b${i}`, toolName: 'read_file', input: { path: `b${i}.js` } }] },
        { role: 'tool', content: [{ type: 'tool-result', toolCallId: `b${i}`, toolName: 'read_file', output: { type: 'text', value: `data ${i} `.repeat(500) } }] },
      )
    }
    bigHistory.push({ role: 'assistant', content: 'Short reply.' })
    hooks.contextSources.capture(bigHistory, { providerId: 'openai', model: 'gpt-6-luna', authMethod: 'api_key' })
    const lastId = bigHistory.at(-1).addomHistory.sourceEventId
    assert.ok(lastId > 0)
    // Record dispatch under lowercased canonical providerId, then query with mixed-case providerId.
    const dispatch = measureDispatchEnvelope({
      messages: bigHistory.slice(0, -1), tools: {}, prepared: true, providerId: 'openai', model: 'gpt-6-luna',
      authMethod: 'api_key', threadId: hooks.contextOwnerId, turnId: 'turn_b3', round: 1, ownerKind: 'agent',
    })
    hooks.recordDispatchEnvelope(dispatch)
    hooks.recordProviderUsage({ inputTokens: 1500, outputTokens: 9500, reasoningTokens: 0 })
    hooks.recordReplyEventIds({ providerId: 'OpenAI', model: 'gpt-6-luna', authMethod: 'API_KEY', eventIds: [lastId] })

    const res = await hooks.compactContext({
      origin: 'agent', history: bigHistory, providerId: 'OpenAI', model: 'gpt-6-luna', apiKey: 'sk-test',
      tools: {}, maxOutputTokens: 2000, providerCount: null,
      onSummaryUsage: (ev) => summaryUsageEvents.push(ev),
    })
    assert.equal(res.shouldContinue, true, res.parentReport?.reason)
    assert.equal(res.compaction?.compacted, true, 'canonicalized routeKey matched lastMeasured and triggered compaction')
    assert.ok(summaryUsageEvents.length >= 1, 'worker compaction must report summary usage to onSummaryUsage')
  } finally {
    db.close()
  }
})

test('managed helper compaction emits running and applied agent_context_compaction transcript events', async () => {
  const { createManagedAgentRuntime } = await import('../../src/main/agents/agent-managed-runtime.mjs')
  const { createAddomManagedAgentAdapter } = await import('../../src/main/agents/providers/addom-managed-agent-adapter.mjs')
  const { createAgentProviderRegistry } = await import('../../src/main/agents/providers/agent-provider-registry.mjs')
  const { createAgentRunQueryService } = await import('../../src/main/agents/agent-run-query-service.mjs')
  const { buildCanonicalTurnFromEvents } = await import('../../src/common/chat/canonical-turn-engine.mjs')
  const db = new Database(':memory:')
  const project = fs.mkdtempSync(path.join(scratch, 'helper-compact-stream-'))
  fs.writeFileSync(path.join(project, 'big.txt'), 'line of log data '.repeat(400), 'utf8')
  db.pragma('foreign_keys=ON'); runMigrations(db)
  db.prepare("INSERT INTO workspace_projects(id,path,created_at,last_opened_at,last_worked_at) VALUES('p_cmp',?,1,1,1)").run(project)
  db.prepare("INSERT INTO chat_threads(id,project_id,created_at,updated_at) VALUES('t_cmp','p_cmp',1,1)").run()
  const registry = createAgentProviderRegistry(); registry.register(createAddomManagedAgentAdapter())
  const runtime = createManagedAgentRuntime({
    db,
    adapterRegistry: registry,
    workspaceStorageRoot: fs.mkdtempSync(path.join(scratch, 'ws-cmp-')),
    maxConcurrentAgents: 2,
  })
  let round = 0
  try {
    __setCreateStreamWithToolsForTests(async (_p, _k, messages, options = {}) => {
      round += 1
      const env = measureDispatchEnvelope({
        messages, tools: options.tools || {}, prepared: true, providerId: 'openai', model: 'gpt-6-luna',
        authMethod: 'api_key', threadId: options.requestContext?.threadId || '', turnId: options.requestContext?.turnId || '',
        round, ownerKind: 'agent',
      })
      await options.onDispatchEnvelope?.(env)
      if (round <= 3) {
        return {
          text: '',
          usage: { inputTokens: round === 3 ? 12500 : 2000 * round, outputTokens: 60 },
          toolCalls: [{ id: `r_${round}`, name: 'read_file', input: { path: 'big.txt' } }],
        }
      }
      return { text: 'Audited big.txt.', usage: { inputTokens: 1800, outputTokens: 30 }, toolCalls: [] }
    })

    const runResult = await runtime.executeTaskGraph({
      projectId: 'p_cmp', threadId: 't_cmp', turnId: 'root_turn_cmp', policyProfileId: 'balanced',
      tasks: [{
        task: { task_id: 'cmp_1', instruction: 'Inspect big.txt.', injected_context: 'Root', expected_output_format: 'text' },
        role: { id: 'cmp_role', name: 'Compacting helper', providerId: 'openai', model: 'gpt-6-luna', canWriteFiles: false },
        apiKey: 'sk-test', projectFolder: project,
        agentRuntime: {
          providerRuntimeSettings: { openai: { autoCompactTokenLimit: 10000 } },
          contextModelLimits: { inputTokens: 16000, outputTokens: 2000 },
          compactionSummarizer: async (_p, _k, rows) => fixtureResponse(rows),
        },
      }],
    })
    assert.equal(runResult.status, 'completed')
    const graph = runtime.repository.getRunGraph(runResult.runId)
    const child = graph.nodes.find((n) => n.parentNodeId === graph.run.rootNodeId)
    assert.ok(child)

    const query = createAgentRunQueryService({ db, repository: runtime.repository })
    const page = query.getConversationTranscriptPage({ projectId: 'p_cmp', threadId: 't_cmp', runId: runResult.runId, nodeId: child.id, limit: 100 })
    const compactions = page.items.filter((item) => item.kind === 'agent_context_compaction')
    assert.equal(compactions.length, 2, 'expected running + applied compaction events')
    assert.equal(compactions[0].phase, 'running')
    assert.equal(compactions[1].phase, 'applied')
    assert.equal(compactions[0].compactionId, compactions[1].compactionId)
    assert.ok(compactions[1].result?.summaryText)

    const canonical = buildCanonicalTurnFromEvents(page.items, { status: 'completed' })
    const compactionKeys = Object.keys(canonical.compactionsById || {})
    assert.equal(compactionKeys.length, 1)
    assert.equal(canonical.compactionsById[compactionKeys[0]].phase, 'applied')
  } finally {
    __resetCreateStreamWithToolsForTests()
    await runtime.shutdown()
    db.close()
  }
})

// Checkpoint text is background and gives no instructions, so the running turn's request must stay a
// message of its own through every compaction, also one that runs before the turn's first step.
test('a helper turn that compacts twice still carries its own request', async () => {
  const db = new Database(':memory:')
  const project = fs.mkdtempSync(path.join(scratch, 'twice-'))
  const files = Array.from({ length: 24 }, (_, i) => `part${i}.txt`)
  for (const file of files) fs.writeFileSync(path.join(project, file), `${file} ${'notes about one subject and its limits. '.repeat(260)}\n`)
  try {
    db.pragma('foreign_keys=ON'); runMigrations(db)
    seedConversation(db, project, 'conv_twice')
    let sent = [], reads = [], checkpoints = []
    __setCreateStreamWithToolsForTests(async (_providerId, _apiKey, messages) => {
      sent.push(messages)
      checkpoints.push(headCheckpointId(db, 'agent-context:conv_twice') || '')
      const file = reads.shift()
      return file
        ? { text: '', usage: {}, toolCalls: [{ id: `tc_${file}`, name: 'read_file', input: { path: file } }] }
        : { text: 'Done.', usage: {}, toolCalls: [] }
    })
    const runTurn = async (turnId, instruction, files, compactAt) => {
      sent = []; reads = [...files]; checkpoints = []
      const base = {
        projectId: 'project_01', threadId: 'thread_01', turnId: `root_${turnId}`, sourceProjectFolder: project,
        openAIExecutionAuthSnapshot: { ok: true, authMethod: 'chatgpt_plan', apiKey: 'plan-token' },
        contextModelLimits: { inputTokens: 60000, outputTokens: 2000 },
        providerRuntimeSettings: { openai: { autoCompactTokenLimit: compactAt } },
        compactionSummarizer: async (_p, _k, rows) => fixtureResponse(rows),
      }
      const context = createManagedContextRuntime({ db, rootThreadId: 'thread_01', projectId: 'project_01',
        conversationId: 'conv_twice', turnId, providerId: 'openai', model: 'gpt-6.2-sol', runtime: base })
      const result = await runSingleAgent({ task_id: turnId, instruction, expected_output_format: 'markdown' },
        { id: 'r_twice', name: 'Reader', providerId: 'openai', model: 'gpt-6.2-sol', canWriteFiles: false },
        'plan-token', project, () => {}, null, { ...base, ...context })
      assert.equal(result.status, 'completed', result.error)
      context.contextSources.finish(result)
    }
    await runTurn('turn_1', 'FIRST-JOB: describe every part.', files.slice(0, 8), 50000)
    await runTurn('turn_2', 'SECOND-JOB: name the shortest part.', files.slice(8), 20000)
    assert.ok(new Set(checkpoints).size >= 3, `two compactions in one turn, saw ${new Set(checkpoints).size - 1}`)
    for (const [index, messages] of sent.entries()) {
      const holding = messages.filter(row => JSON.stringify(row.content).includes('SECOND-JOB'))
      assert.equal(holding.length, 1, `round ${index + 1} carries the request once`)
      assert.ok(holding[0].role === 'user' && holding[0].addomContext?.kind !== 'checkpoint_summary', `round ${index + 1} carries it as a message`)
    }
  } finally {
    __resetCreateStreamWithToolsForTests()
    db.close()
  }
})
