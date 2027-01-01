import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { toAISDKTools } from '../../src/main/tools/tool-definitions.mjs'
import { validateToolInput } from '../../src/main/tools/tool-input-validator.mjs'
import { resolveProviderModelTransform } from '../../src/main/api-clients/provider-model-transform.mjs'
import { resolveModeCapability } from '../../src/main/chat/turn-mode.mjs'
import { buildAgentMessages, buildAgentTools } from '../../src/main/moa/agent-runtime-helpers.mjs'

function requireSource(relativePath) {
  return readFileSync(new URL(relativePath, import.meta.url), 'utf8')
}

test('toAISDKTools only exposes delegation tools when delegation is available', () => {
  const withoutDelegation = toAISDKTools('ask', false)
  const withDelegation = toAISDKTools('ask', true)

  assert.equal(Boolean(withoutDelegation.delegate_to_agents), false)
  assert.equal(Boolean(withoutDelegation.delegate_tasks), false)
  assert.equal(Boolean(withoutDelegation.agent_catalog), false)
  assert.equal(Boolean(withoutDelegation.apply_artifact_revision), false)
  assert.equal(Boolean(withDelegation.delegate_to_agents), false)
  assert.equal(Boolean(withDelegation.delegate_tasks), true)
  assert.equal(Boolean(withDelegation.agent_catalog), true)
  assert.equal(Boolean(withDelegation.apply_artifact_revision), true)
})

test('compact delegation requires at least one context path when paths provide the task context', () => {
  const schema = toAISDKTools('ask', true).delegate_tasks?.inputSchema?.jsonSchema
  const taskSchema = schema?.properties?.tasks?.items

  assert.equal(taskSchema?.properties?.paths?.minItems, 1)
  assert.equal(validateToolInput('delegate_tasks', { tasks: [{ instruction: 'Review.', paths: [] }] }).success, false)
  assert.equal(validateToolInput('delegate_tasks', { tasks: [{ instruction: 'Review.', paths: ['src/main'] }] }).success, true)
})

test('execute can delegate while Plan and Thinking stay within their read/research ceilings', () => {
  // One list in every mode; the mode ceiling refuses per call.
  const tools = toAISDKTools('ask', true)
  assert.equal(Boolean(tools.delegate_to_agents), false)
  assert.equal(Boolean(tools.delegate_tasks), true)
  assert.equal(Boolean(tools.agent_catalog), true)
  const allowed = (name, mode) => resolveModeCapability(name, mode).allowed
  for (const name of ['delegate_tasks', 'agent_catalog', 'read_file', 'write_file']) assert.equal(allowed(name, 'execute'), true, name)
  for (const name of ['read_file', 'fetch_page', 'plan_direction_update', 'plan_document_write']) assert.equal(allowed(name, 'plan'), true, name)
  for (const name of ['read_file', 'fetch_page', 'plan_read']) assert.equal(allowed(name, 'thinking'), true, name)
  for (const name of ['write_file', 'delegate_tasks', 'agent_catalog']) {
    assert.equal(allowed(name, 'plan'), false, name)
    assert.equal(allowed(name, 'thinking'), false, name)
  }
  for (const name of ['plan_direction_update', 'plan_document_write']) assert.equal(allowed(name, 'thinking'), false, name)
})

test('backend delegation availability is capability-derived and no longer preference-gated', () => {
  const chatHandlerSource = requireSource('../../src/main/ipc-handlers/chat-stream-handler.mjs')
  const policySource = requireSource('../../src/main/chat/delegation-turn-policy.mjs')
  const agentsHandlerSource = requireSource('../../src/main/ipc-handlers/agents.mjs')
  const settingsSource = requireSource('../../src/main/settings.mjs')
  const settingsHandlerSource = requireSource('../../src/main/ipc-handlers/settings.mjs')

  assert.match(chatHandlerSource, /resolveDelegationTurnPolicy/)
  assert.match(policySource, /runtime_tool_capability/)
  assert.doesNotMatch(policySource, /resolveModelDelegationCapability/)
  assert.match(chatHandlerSource, /resolveModelCapabilitiesWithTimeout/)
  assert.match(chatHandlerSource, /model_delegation_unsupported/)
  assert.doesNotMatch(chatHandlerSource, /payload\.moaEnabled|settings\.moaEnabled/)
  assert.doesNotMatch(agentsHandlerSource, /direct-agent-dispatch|runtime-role/)
  assert.match(agentsHandlerSource, /agents:list-role-templates/)
  assert.doesNotMatch(settingsSource, /\bmoaEnabled\b/)
  assert.doesNotMatch(settingsHandlerSource, /\bmoaEnabled\b/)
})

test('toAISDKTools keeps local workspace tools available in both permission modes', () => {
  const askTools = toAISDKTools('ask', false)
  const autonomyTools = toAISDKTools('autonomy', false)

  assert.equal(Boolean(askTools.read_file), true)
  assert.equal(Boolean(askTools.write_file), true)
  assert.equal(Boolean(autonomyTools.read_file), true)
  assert.equal(Boolean(autonomyTools.write_file), true)
  assert.equal(Boolean(autonomyTools.list_directory), true)
  assert.equal(Boolean(autonomyTools.search_code), true)
})

// A helper reads, recalls its own conversation and keeps its own task list; the managed plan stays
// with the root chat. Staged file tools follow the role's write capability.
test('buildAgentTools offers the read, recall and task-list tools, and file tools only to writing roles', () => {
  const readTools = ['read_file', 'file_outline', 'read_tool_result', 'read_source', 'search_conversation', 'grep_file',
    'find_files', 'git_status', 'git_diff', 'git_log', 'list_directory', 'search_code', 'task_list_write']
  assert.deepEqual(Object.keys(buildAgentTools(false)).sort(), [...readTools].sort())
  assert.deepEqual(Object.keys(buildAgentTools(true)).sort(),
    [...readTools, 'edit_file', 'write_file', 'apply_patch', 'create_directory'].sort())
  // The advanced.toml switch that turns the root chat's list off turns the helper's off too.
  assert.deepEqual(Object.keys(buildAgentTools(false, {}, { taskList: false })).sort(),
    readTools.filter(name => name !== 'task_list_write').sort())
})

test('agent tool schemas are strict object schemas for provider compatibility', () => {
  const tools = buildAgentTools(false)

  for (const toolName of ['read_file', 'list_directory', 'search_code', 'task_list_write']) {
    const schema = tools[toolName]?.inputSchema?.jsonSchema
    assert.equal(schema?.type, 'object')
    assert.equal(schema?.additionalProperties, false)
  }
})

test('agent tool schemas satisfy OpenAI strict required-array rules for optional fields', () => {
  const tools = resolveProviderModelTransform({ providerId: 'openai' }).normalizeTools({ tools: buildAgentTools(false) })
  const schema = tools.list_directory?.inputSchema?.jsonSchema

  assert.deepEqual(schema?.required, ['path', 'depth', 'offset', 'limit'])
  assert.deepEqual(schema?.properties?.path?.type, ['string', 'null'])
  assert.deepEqual(schema?.properties?.depth?.type, ['integer', 'null'])
})

test('delegate_tasks is the single sealed model-facing delegation schema', () => {
  const tools = toAISDKTools('ask', true)
  const schema = tools.delegate_tasks?.inputSchema?.jsonSchema
  const taskItem = schema?.properties?.tasks?.items

  assert.equal(Boolean(tools.delegate_to_agents), false)
  assert.equal(schema?.type, 'object')
  assert.equal(schema?.additionalProperties, false)
  assert.equal(taskItem?.type, 'object')
  assert.equal(taskItem?.additionalProperties, false)
  assert.equal(schema?.properties?.selection_mode, undefined)
  assert.equal(schema?.properties?.role_keys, undefined)
  assert.equal(schema?.properties?.count, undefined)
  assert.equal(schema?.properties?.allow_role_reuse, undefined)
  assert.equal(taskItem?.properties?.agent_role_key, undefined)
  assert.ok(taskItem?.required?.includes('instruction'))
})

test('delegate_tasks accepts task briefs while ADDOM owns the execution plan', () => {
  const tools = toAISDKTools('ask', true)
  const desc = String(tools.delegate_tasks?.description || '')

  assert.match(desc, /on your own model unless the user or project names another/)
  assert.match(desc, /User pins and counts win/i)
  assert.match(desc, /repeated routes are allowed/i)
})

test('agent_catalog exposes a read-only, provider-neutral catalog query', () => {
  const schema = toAISDKTools('ask', true).agent_catalog?.inputSchema?.jsonSchema

  assert.equal(schema?.type, 'object')
  assert.equal(schema?.additionalProperties, false)
  assert.deepEqual(schema?.properties?.include_unavailable?.type, ['boolean', 'null'])
})

test('buildAgentMessages reflects the resolved agent tool list', () => {
  const messages = buildAgentMessages(
    {
      instruction: 'Inspect files and search for failing tests.',
      injected_context: 'src/index.js',
      expected_output_format: 'Return a short summary.',
    },
    {
      name: 'Code Reviewer',
      systemPrompt: 'Be precise.',
    },
    {
      canWriteFiles: false,
      toolNames: ['read_file', 'search_code', 'shell'],
    },
  )

  assert.equal(Array.isArray(messages), true)
  assert.match(String(messages[0]?.content || ''), /You have tool access to: read_file, search_code, shell\./)
  assert.match(String(messages[0]?.content || ''), /If a shell tool is listed, keep commands tightly scoped/i)
  assert.doesNotMatch(String(messages[0]?.content || ''), /You do NOT run commands unless a listed tool explicitly allows it/i)
})
