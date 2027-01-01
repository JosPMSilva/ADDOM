import test from 'node:test'
import assert from 'node:assert/strict'

import { resolveProviderModelAdapter } from '../../src/common/api-clients/provider-model-adapters.mjs'
import { resolveRuntimeToolSurface } from '../../src/main/chat/runtime-tool-surface.mjs'
import { toAISDKTools } from '../../src/main/tools/tool-definitions.mjs'
import { isDeferLoadingTool } from '../../src/main/api-clients/anthropic-tool-references.mjs'

const ANTHROPIC_EXECUTE_TOOLS = [
  'apply_artifact_revision', 'read_artifact_revision', 'browser_action', 'chart_guide', 'mockup_guide', 'create_directory', 'delete_file',
  'git_checkout_file', 'git_commit', 'git_diff', 'git_log',
  'list_background_commands', 'rename_file', 'rollback_file', 'stop_background_command',
  'agent_catalog',
  'automations',
  'delegate_tasks',
  'interrupt_agent',
  'send_message',
  'wait_agents',
  'edit_file',
  'fetch_page',
  'file_outline',
  'find_files',
  'git_status',
  'grep_file',
  'list_directory',
  // The plan workflow is on the one fixed list in every mode; Execute refuses the plan-only tools per call.
  'plan_direction_finalize',
  'plan_direction_update',
  'plan_document_write',
  'plan_drop',
  'plan_implement',
  'plan_read',
  'planning_skill_read',
  'question_user',
  'read_file',
  'read_source',
  'read_tool_result',
  'run_command',
  'save_attachment',
  'search_code',
  'search_conversation',
  'show_file',
  'task_list_write',
  'update_instructions',
  'write_file',
].sort()

function allAddomTools({ includeTerminalSessionTools = true } = {}) {
  return toAISDKTools('ask', true, { includeTerminalSessionTools })
}

const DEFERRED_LOADER_NAMES = ['call_tool', 'tool_search']

// Tools the model can call this turn: offered directly or loaded through tool_search.
// Native routes also send the deferred definitions (defer_loading), so names can appear twice.
function sortedToolNames(surface) {
  const { tools = {}, deferredTools = {} } = surface?.resolvedToolSurface || {}
  return [...new Set([...Object.keys(tools).filter((name) => !DEFERRED_LOADER_NAMES.includes(name)), ...Object.keys(deferredTools)])].sort()
}

function offers(surface, toolName) {
  const { tools = {}, deferredTools = {} } = surface?.resolvedToolSurface || {}
  return Boolean(tools[toolName] || deferredTools[toolName])
}

// Tools in the model's context from the start: native deferred definitions (defer_loading) are not.
function directToolNames(surface) {
  return Object.entries(surface.resolvedToolSurface.tools).filter(([, definition]) => !isDeferLoadingTool(definition)).map(([name]) => name)
}

function directToolCount(surface) {
  return directToolNames(surface).length
}

async function resolveAnthropicSurface({
  userMessage = 'Help with this task.',
  includeTerminalSessionTools = true,
  terminalSessionRuntimeHealth = null,
} = {}) {
  return resolveRuntimeToolSurface({
    providerId: 'anthropic',
    modelId: 'claude-sonnet-4-6',
    mode: 'execute',
    userMessage,
    addomTools: allAddomTools({ includeTerminalSessionTools }),
    adapterProfile: resolveProviderModelAdapter('anthropic', 'claude-sonnet-4-6'),
    terminalSessionRuntimeHealth,
  })
}

test('Anthropic default tool surface keeps stable Execute tools when terminal runtime is disabled', async () => {
  const surface = await resolveAnthropicSurface({
    includeTerminalSessionTools: false,
    terminalSessionRuntimeHealth: null,
  })

  assert.deepEqual(sortedToolNames(surface), ANTHROPIC_EXECUTE_TOOLS)
  assert.equal(surface.resolvedToolSurface.promptBudgetProfile.id, 'anthropic_strict')
  assert.equal(surface.resolvedToolSurface.toolSurfaceBudgetProfile, 'anthropic_strict')
  assert.equal(surface.resolvedToolSurface.toolSurfaceVisibleCount, directToolCount(surface))
  // Sonnet 4.6 has native tool search: one loader, deferred definitions sent with defer_loading.
  assert.equal(surface.resolvedToolSurface.deferredToolLoading, 'anthropic_native')
  assert.deepEqual(directToolNames(surface).slice(-1), ['tool_search'])
  for (const name of ['agent_catalog', 'send_message', 'interrupt_agent', 'rollback_file', 'list_background_commands', 'plan_drop']) {
    assert.equal(Boolean(surface.resolvedToolSurface.deferredTools[name]), true, name)
    assert.equal(isDeferLoadingTool(surface.resolvedToolSurface.tools[name]), true, name)
  }
  assert.equal(directToolNames(surface).includes('wait_agents'), true, 'wait_agents stays directly visible')
  assert.equal(surface.resolvedToolSurface.toolSurfaceHiddenFamilies.includes('terminal_session'), false)
  assert.equal(offers(surface, 'run_command'), true)
  assert.equal(offers(surface, 'browser_action'), true)
  assert.equal(offers(surface, 'git_status'), true)
  assert.equal(offers(surface, 'delegate_tasks'), true)
  assert.equal(offers(surface, 'list_curated_skills'), false)
})

test('Anthropic exposes terminal controls whenever the runtime supports them', async () => {
  const surface = await resolveAnthropicSurface({
    includeTerminalSessionTools: true,
    terminalSessionRuntimeHealth: { status: 'supported' },
  })

  assert.deepEqual(sortedToolNames(surface), [...ANTHROPIC_EXECUTE_TOOLS, ...Object.keys(allAddomTools()).filter(name => name.startsWith('terminal_session_'))].sort())
  assert.equal(surface.resolvedToolSurface.toolSurfaceVisibleCount, directToolCount(surface))
  assert.equal(directToolNames(surface).some((name) => name.startsWith('terminal_session_')), false)
  assert.equal(surface.resolvedToolSurface.toolSurfaceHiddenFamilies.includes('terminal_session'), false)
  assert.equal(offers(surface, 'terminal_session_open'), true)
  assert.equal(offers(surface, 'terminal_session_read_snapshot'), true)
  assert.equal(offers(surface, 'run_command'), true)
})

test('Anthropic keeps shell and terminal controls available for an interactive task', async () => {
  const surface = await resolveAnthropicSurface({
    userMessage: 'Open an interactive terminal session and run the TUI.',
    includeTerminalSessionTools: true,
    terminalSessionRuntimeHealth: { status: 'supported' },
  })

  assert.equal(offers(surface, 'run_command'), true)
  assert.equal(offers(surface, 'terminal_session_list'), true)
  assert.equal(offers(surface, 'terminal_session_open'), true)
  assert.equal(offers(surface, 'terminal_session_write'), true)
  assert.equal(offers(surface, 'terminal_session_read_snapshot'), true)
  assert.equal(offers(surface, 'terminal_session_wait_for_output'), true)
  assert.equal(surface.resolvedToolSurface.toolSurfaceHiddenFamilies.includes('terminal_session'), false)
})

test('Anthropic retry turns inherit prior command intent instead of dropping shell access', async () => {
  const surface = await resolveRuntimeToolSurface({
    providerId: 'anthropic',
    modelId: 'claude-haiku-5-5',
    mode: 'execute',
    userMessage: 'retry',
    history: [
      { role: 'user', content: 'Run npm start in the terminal and wait for the dev server output.' },
      { role: 'assistant', content: 'I will retry that now.' },
    ],
    addomTools: allAddomTools({ includeTerminalSessionTools: true }),
    adapterProfile: resolveProviderModelAdapter('anthropic', 'claude-haiku-5-5'),
    terminalSessionRuntimeHealth: { status: 'supported' },
  })

  assert.equal(surface.resolvedToolSurface.shadowIntent.intent, 'command_execution')
  assert.equal(offers(surface, 'run_command'), true)
  assert.equal(offers(surface, 'terminal_session_open'), true)
  assert.equal(offers(surface, 'terminal_session_write'), true)
  assert.equal(offers(surface, 'terminal_session_wait_for_output'), true)
})

test('Anthropic exposes browser and git tools for explicit matching intents', async () => {
  const surface = await resolveAnthropicSurface({
    userMessage: 'Open localhost:5173 in the browser, click login, then check git status.',
    includeTerminalSessionTools: true,
    terminalSessionRuntimeHealth: { status: 'supported' },
  })

  assert.equal(offers(surface, 'browser_action'), true)
  assert.equal(offers(surface, 'fetch_page'), true)
  assert.equal(offers(surface, 'git_status'), true)
  assert.equal(offers(surface, 'git_diff'), true)
  assert.equal(offers(surface, 'run_command'), true)
  assert.equal(offers(surface, 'terminal_session_open'), true)
})

test('Anthropic exposes delegation tools for MoA agent phrasing', async () => {
  const surface = await resolveAnthropicSurface({
    userMessage: "Ask an agent of MoA to check how's your work.",
    includeTerminalSessionTools: true,
    terminalSessionRuntimeHealth: { status: 'supported' },
  })

  assert.equal(surface.resolvedToolSurface.shadowIntent.intent, 'delegation')
  assert.equal(offers(surface, 'delegate_tasks'), true)
  assert.equal(surface.resolvedToolSurface.toolExecutionMap.delegate_tasks, 'delegate_to_agents')
})

test('Anthropic keeps skill installs behind catalog activation regardless of phrasing', async () => {
  const surface = await resolveAnthropicSurface({
    userMessage: 'Install a curated skill for this repo.',
    includeTerminalSessionTools: true,
    terminalSessionRuntimeHealth: { status: 'supported' },
  })

  assert.equal(offers(surface, 'list_curated_skills'), false)
  assert.equal(offers(surface, 'install_curated_skill'), false)
  assert.equal(offers(surface, 'run_command'), true)
})

test('OpenAI hosted local skill gating remains outside the Anthropic budget gate', async () => {
  const surface = await resolveRuntimeToolSurface({
    providerId: 'openai',
    modelId: 'gpt-5.4',
    mode: 'execute',
    userMessage: 'Help with this task.',
    addomTools: allAddomTools({ includeTerminalSessionTools: true }),
    includeOpenAILocalRuntimeTools: true,
    adapterProfile: resolveProviderModelAdapter('openai', 'gpt-5.4', { authMethod: 'api_key' }),
    terminalSessionRuntimeHealth: { status: 'supported' },
  })

  assert.equal(surface.resolvedToolSurface.toolSurfaceKind, 'addom_native')
  assert.equal(offers(surface, 'run_command'), true)
  assert.equal(offers(surface, 'browser_action'), true)
  assert.equal(offers(surface, 'git_status'), true)
  assert.equal(offers(surface, 'list_curated_skills'), false)
  assert.equal(Boolean(surface.resolvedToolSurface.toolSurfaceBudgetProfile), true)
  assert.equal(surface.resolvedToolSurface.promptBudgetProfile.id, 'openai_moderate')
})
