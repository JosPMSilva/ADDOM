import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-fixed-tool-list-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const projectFolder = fs.mkdtempSync(path.join(scratch, 'project-'))
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { toAISDKTools } = await import('../../src/main/tools/tool-definitions.mjs')
const { resolveRuntimeToolSurface } = await import('../../src/main/chat/runtime-tool-surface.mjs')
const { buildPreCallContinuityIdentity } = await import('../../src/main/chat/chat-stream-precall-round-context.mjs')
const { buildExecutionBriefPrompt } = await import('../../src/main/chat/execution-brief-prompt.mjs')
const { MODE_RULES_PROMPT } = await import('../../src/main/chat/prompt-constants.mjs')
const { resolveDelegationTurnPolicy } = await import('../../src/main/chat/delegation-turn-policy.mjs')
const { recordModeRefusedToolCallStep } = await import('../../src/main/chat/chat-stream-rounds-tool-batch-helpers.mjs')
const { resolveProviderModelAdapter } = await import('../../src/common/api-clients/provider-model-adapters.mjs')
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })

const MODES = ['execute', 'plan', 'thinking']
// OpenAI API (response chain), Anthropic (prompt cache) and two stateless routes.
const ROUTES = [['openai', 'gpt-5.4'], ['anthropic', 'claude-sonnet-4-6'], ['ollama', 'qwen2.5-coder:latest'], ['openrouter', 'openai/gpt-5.1-codex-max']]

async function requestHead(providerId, modelId, mode, terminalSessionRuntimeHealth = { status: 'supported' }) {
  const delegation = resolveDelegationTurnPolicy({ mode })
  const addomTools = toAISDKTools('ask', delegation.exposeTools, { terminalSessionRuntimeHealth })
  const surface = await resolveRuntimeToolSurface({ providerId, modelId, mode, userMessage: 'Inspect this codebase.', addomTools,
    terminalSessionRuntimeHealth })
  const tools = surface.resolvedToolSurface.tools
  const brief = buildExecutionBriefPrompt({ mode, permissionMode: 'ask', toolSurfaceKind: surface.resolvedToolSurface.toolSurfaceKind,
    activeTools: tools, modelSupportsTools: true, delegationAvailable: delegation.exposeTools })
  const system = ['You are ADDOM.', MODE_RULES_PROMPT, brief].join('\n\n')
  const identity = buildPreCallContinuityIdentity({ history: [{ role: 'system', content: system }, { role: 'user', content: 'Hi' }],
    activeToolDefinitions: tools, providerId, model: modelId })
  return { toolNames: Object.keys(tools).sort(), system, toolsetHash: identity.toolsetHash, systemPromptHash: identity.systemPromptHash }
}

test('every route sends the same tools and system prompt in execute, plan and thinking', async () => {
  for (const [providerId, modelId] of ROUTES) {
    const [execute, ...others] = await Promise.all(MODES.map(mode => requestHead(providerId, modelId, mode)))
    assert.ok(execute.toolNames.includes('write_file') && execute.toolNames.includes('run_command'), `${providerId}: execute list`)
    for (const [index, other] of others.entries()) {
      const label = `${providerId}/${modelId} ${MODES[index + 1]}`
      assert.deepEqual(other.toolNames, execute.toolNames, label)
      assert.equal(other.system, execute.system, label)
      // These hashes are what resolveOpenAIThreadContinuation compares for toolset_changed / system_prompt_changed.
      assert.equal(other.toolsetHash, execute.toolsetHash, label)
      assert.equal(other.systemPromptHash, execute.systemPromptHash, label)
    }
  }
})

test('the terminal tools stay listed whatever the probe says, and leave only when terminals are disabled', async () => {
  const supported = await requestHead('anthropic', 'claude-sonnet-4-6', 'execute', { status: 'supported' })
  const failed = await requestHead('anthropic', 'claude-sonnet-4-6', 'plan', { status: 'failed', reason: 'pty_probe_failed' })
  const disabled = await requestHead('anthropic', 'claude-sonnet-4-6', 'execute', { status: 'disabled', reason: 'rollout_platform_not_enabled' })
  assert.deepEqual(failed.toolNames, supported.toolNames)
  assert.ok(supported.toolNames.includes('terminal_session_open'))
  assert.equal(disabled.toolNames.some(name => name.startsWith('terminal_session_')), false)
})

// Every write path the model can call: files, shell and background jobs, terminals, agents,
// MCP tools not marked read-only, the browser and skill installs.
const WRITE_PATHS = ['write_file', 'edit_file', 'apply_patch', 'delete_file', 'rename_file', 'create_directory', 'rollback_file',
  'git_commit', 'git_checkout_file', 'run_command', 'stop_background_command', 'terminal_session_open', 'terminal_session_write',
  'terminal_session_signal', 'delegate_tasks', 'agent_catalog', 'apply_artifact_revision', 'browser_action', 'install_curated_skill',
  'save_attachment', 'mcp__tracker__create_issue']

function refusalFor(toolName, mode) {
  const outcomes = []
  const workflows = []
  const refused = recordModeRefusedToolCallStep({ tc: { id: `call_${toolName}`, name: toolName }, mode, projectFolder,
    activeThreadId: 'thread_fixed_list', activeTurnId: 'turn_fixed_list',
    recordToolStepOutcome: outcome => outcomes.push(outcome), recordToolWorkflowOutcome: (_diagnostics, outcome) => workflows.push(outcome) })
  return { refused, outcomes, workflows }
}

test('plan and thinking refuse every write path per call, naming the mode and the next plan step', () => {
  for (const toolName of WRITE_PATHS) {
    const plan = refusalFor(toolName, 'plan')
    assert.equal(plan.refused, true, `plan: ${toolName}`)
    assert.equal(plan.outcomes[0].isError, true)
    assert.equal(plan.outcomes[0].toolExecutionPath, 'pre_execution')
    assert.match(plan.outcomes[0].result, new RegExp(`^Tool error: ${toolName} did not run\\. Plan mode: project files are read-only`))
    // The next step travels in the state line, which only the model's copy carries.
    assert.doesNotMatch(plan.outcomes[0].result, /Next step|ADDOM state/)
    assert.equal(plan.outcomes[0].stateLine, 'ADDOM state: Plan mode · no plan yet · next: plan_direction_update')
    assert.equal(plan.workflows[0].failureReasonCode, 'mode_not_allowed')

    const thinking = refusalFor(toolName, 'thinking')
    assert.equal(thinking.refused, true, `thinking: ${toolName}`)
    assert.match(thinking.outcomes[0].result, /Thinking mode is read-only/)
    assert.equal(refusalFor(toolName, 'execute').refused, false, `execute: ${toolName}`)
  }
  for (const toolName of ['read_file', 'search_code', 'git_status', 'fetch_page', 'list_background_commands', 'plan_read']) {
    assert.equal(refusalFor(toolName, 'plan').refused, false, `plan reads ${toolName}`)
    assert.equal(refusalFor(toolName, 'thinking').refused, false, `thinking reads ${toolName}`)
  }
})

test('the round loop refuses a mode-denied call before hidden-tool recovery, delegation and approval', () => {
  const source = fs.readFileSync(path.resolve('src/main/chat/chat-stream-rounds.mjs'), 'utf8')
  const gate = source.indexOf('if (recordModeRefusedToolCallStep({')
  assert.ok(gate > 0)
  for (const later of ['handleHiddenKnownToolRecoveryStep({', "tc.name === 'save_attachment'", 'requestToolApproval']) {
    const at = source.indexOf(later)
    if (at >= 0) assert.ok(at > gate, `${later} runs after the mode gate`)
  }
})

// The managed-plan workflow runs only in Plan; Execute records progress with task_list_write.
const PLAN_WORKFLOW = ['plan_read', 'plan_direction_update', 'plan_direction_finalize', 'plan_document_write', 'planning_skill_read']
const PLAN_MODE_ONLY = ['plan_read', 'plan_direction_update', 'plan_direction_finalize', 'plan_document_write', 'planning_skill_read']
const health = { status: 'supported' }
// One route per budgeted surface kind that carries the plan tools: ADDOM-native, OpenAI hosted, and the account thread.
const SURFACE_ROUTES = [
  { providerId: 'deepseek', modelId: 'deepseek-v4-flash', authMethod: 'api_key', kind: 'addom_native' },
  { providerId: 'openai', modelId: 'gpt-5.6-sol', authMethod: 'api_key', kind: 'openai_hosted',
    providerRuntimeSettings: { hostedToolsEnabled: true, enabledHostedTools: ['web_search', 'code_interpreter'] } },
]

async function surfaceToolNames({ providerId, modelId, authMethod, providerRuntimeSettings = null }, mode) {
  const delegation = resolveDelegationTurnPolicy({ mode })
  const surface = await resolveRuntimeToolSurface({ providerId, modelId, mode, userMessage: 'Plan the parser fix.',
    addomTools: toAISDKTools('ask', delegation.exposeTools, { includeTerminalSessionTools: true, terminalSessionRuntimeHealth: health }),
    terminalSessionRuntimeHealth: health, providerRuntimeSettings, vectorStoreIds: [],
    adapterProfile: resolveProviderModelAdapter(providerId, modelId, { authMethod }) })
  return { kind: surface.resolvedToolSurface.toolSurfaceKind, toolNames: Object.keys(surface.resolvedToolSurface.tools) }
}

test('the plan workflow tools stay on the fixed list in every mode, on native, hosted and account surfaces', async () => {
  for (const route of SURFACE_ROUTES) {
    for (const mode of MODES) {
      const { kind, toolNames } = await surfaceToolNames(route, mode)
      assert.equal(kind, route.kind, `${route.modelId} ${mode}`)
      for (const toolName of PLAN_WORKFLOW) assert.ok(toolNames.includes(toolName), `${route.modelId} ${mode}: ${toolName}`)
    }
  }
  // The account thread is given the whole catalog; the executor's allowed set has to cover it.
  const catalog = Object.keys(toAISDKTools('ask', true, { includeTerminalSessionTools: true, terminalSessionRuntimeHealth: health }))
  for (const toolName of PLAN_WORKFLOW) assert.ok(catalog.includes(toolName), `account catalog: ${toolName}`)
})

test('execute refuses the plan workflow tools per call; progress goes through task_list_write', () => {
  for (const toolName of PLAN_MODE_ONLY) {
    const execute = refusalFor(toolName, 'execute')
    assert.equal(execute.refused, true, `execute: ${toolName}`)
    assert.match(execute.outcomes[0].result, new RegExp(`^Tool error: ${toolName} did not run\\. The plan workflow .* runs only in Plan mode`))
    assert.match(execute.outcomes[0].result, /switching modes is the user's choice/)
    assert.equal(execute.workflows[0].failureReasonCode, 'mode_not_allowed')
    assert.equal(refusalFor(toolName, 'plan').refused, false, `plan: ${toolName}`)
  }
  assert.equal(refusalFor('task_list_write', 'execute').refused, false, 'execute: task_list_write')
})


// plan_direction_update above is in the thread's catalog but not on the pruned active list, so that test
// also covers a catalog-only name; "not available" stays for names the catalog lacks.
