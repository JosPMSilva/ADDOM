import test from 'node:test'
import assert from 'node:assert/strict'

import { BASE_TOOLS } from '../../src/main/tools/tool-definitions-base.mjs'
import { TERMINAL_SESSION_TOOLS } from '../../src/main/tools/tool-definitions-terminal.mjs'
import { toAISDKTools } from '../../src/main/tools/tool-definitions.mjs'
import { validateToolInput } from '../../src/main/tools/tool-input-validator.mjs'
import { createTerminalOutputMatcher } from '../../src/main/tools/terminal-session-output-text.mjs'
import { resolveRuntimeToolSurface } from '../../src/main/chat/runtime-tool-surface.mjs'
import { resolveProviderModelAdapter } from '../../src/common/api-clients/provider-model-adapters.mjs'
import { resolveProviderModelTransform } from '../../src/main/api-clients/provider-model-transform.mjs'
import { buildAgentTools } from '../../src/main/moa/agent-runtime-helpers.mjs'
import { buildAgentCollaborationTools } from '../../src/main/agents/tools/agent-collaboration-tools.mjs'
import {
  SUPPORTED_TERMINAL_HEALTH,
  roughTokens,
  schemaBudgetClass,
  schemaBudgetFailures,
  wireShape,
} from './tool-schema-budget-helpers.mjs'

const PROVIDER_ROWS = [
  ['openai', 'gpt-5.4'],
  ['anthropic', 'claude-sonnet-4-6'],
  ['gemini', 'gemini-4-carbon'],
  ['ollama', 'qwen2.5-coder:latest'],
  ['openrouter', 'openai/gpt-5.1-codex-max'],
]

// Source alternatives that reach models only through the field descriptions. Each one is
// enforced by ADDOM when the call arrives; the tests below prove it for every entry.
const ALLOWED_SOURCE_ALTERNATIVES = [
  'delegate_tasks $.tasks.items anyOf: context | paths | helper_id',
  'terminal_session_wait_for_output $ anyOf: pattern | text',
]

async function sentTools(providerId, modelId, addomTools) {
  const surface = await resolveRuntimeToolSurface({
    providerId,
    modelId,
    mode: 'execute',
    userMessage: 'Inspect this codebase.',
    addomTools,
    adapterProfile: resolveProviderModelAdapter(providerId, modelId),
    // Terminal sessions listed, as Windows ships.
    terminalSessionRuntimeHealth: SUPPORTED_TERMINAL_HEALTH,
  })
  return resolveProviderModelTransform({ providerId, modelId }).normalizeTools({ tools: surface.resolvedToolSurface.tools })
}

function normalizedForProvider(tools, providerId, modelId) {
  return resolveProviderModelTransform({ providerId, modelId }).normalizeTools({ tools })
}

function walkSchema(schema, at, visit) {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) return
  visit(schema, at)
  for (const [key, value] of Object.entries(schema.properties || {})) walkSchema(value, `${at}.${key}`, visit)
  const items = Array.isArray(schema.items) ? schema.items : [schema.items].filter(Boolean)
  for (const value of [...items, ...(schema.prefixItems || [])]) walkSchema(value, `${at}.items`, visit)
  for (const keyword of ['anyOf', 'oneOf', 'allOf']) {
    for (const [index, value] of (schema[keyword] || []).entries()) walkSchema(value, `${at}.${keyword}[${index}]`, visit)
  }
  if (schema.not) walkSchema(schema.not, `${at}.not`, visit)
  if (schema.additionalProperties && typeof schema.additionalProperties === 'object') {
    walkSchema(schema.additionalProperties, `${at}.additionalProperties`, visit)
  }
}

// A value-or-null pair is the only combinator a model-facing schema may carry.
function nonNullableCombinators(entries = []) {
  const offenders = []
  for (const [toolName, schema] of entries) {
    walkSchema(schema, '$', (node, at) => {
      for (const keyword of ['anyOf', 'oneOf', 'allOf']) {
        if (!Array.isArray(node[keyword])) continue
        const branches = node[keyword]
        const nullablePair = keyword === 'anyOf' && branches.length === 2
          && Object.keys(branches[1] || {}).length === 1 && branches[1].type === 'null'
        if (!nullablePair) offenders.push(`${toolName} ${at} ${keyword}`)
      }
    })
  }
  return offenders
}

const schemaEntries = (tools = {}) => Object.entries(tools).map(([name, definition]) => [name, definition?.inputSchema?.jsonSchema])

// The account catalog is the same in every chat mode.
function helperTools() {
  return buildAgentTools(true, buildAgentCollaborationTools({
    capabilitySnapshot: { addressableChildren: true, recursiveAgents: true, childMessaging: true, childCancellation: true },
  }))
}

test('every provider receives its tool list inside its route budget and recorded size', async () => {
  const addomTools = toAISDKTools('ask', true)
  const measurements = []
  for (const [providerId, modelId] of PROVIDER_ROWS) {
    const tokens = roughTokens(wireShape(await sentTools(providerId, modelId, addomTools)))
    measurements.push({ route: `${providerId}/${modelId}`, tokens, budgetClass: schemaBudgetClass(providerId, modelId) })
  }
  assert.deepEqual(schemaBudgetFailures(measurements), [])
})

test('model-facing schemas carry no alternatives beyond value-or-null pairs on any route', async () => {
  const addomTools = toAISDKTools('ask', true)
  const fullCatalog = toAISDKTools('ask', true, { includeTerminalSessionTools: true })
  const helpers = helperTools()
  for (const [providerId, modelId] of PROVIDER_ROWS) {
    const label = `${providerId}/${modelId}`
    assert.deepEqual(nonNullableCombinators(schemaEntries(await sentTools(providerId, modelId, addomTools))), [], `${label} budgeted list`)
    assert.deepEqual(nonNullableCombinators(schemaEntries(normalizedForProvider(fullCatalog, providerId, modelId))), [], `${label} full catalog`)
    assert.deepEqual(nonNullableCombinators(schemaEntries(normalizedForProvider(helpers, providerId, modelId))), [], `${label} helper agents`)
  }
})

test('source alternatives are limited to the allowlist, each made only of required fields', () => {
  const found = []
  for (const definition of [...BASE_TOOLS, ...TERMINAL_SESSION_TOOLS]) {
    walkSchema(definition.parameters, '$', (node, at) => {
      for (const keyword of ['anyOf', 'oneOf', 'allOf']) {
        if (!Array.isArray(node[keyword])) continue
        const fields = node[keyword].map((branch) => (Object.keys(branch).length === 1 && Array.isArray(branch.required)
          ? branch.required.join(' + ')
          : `other(${Object.keys(branch).join(',')})`))
        found.push(`${definition.name} ${at} ${keyword}: ${fields.join(' | ')}`)
      }
    })
  }
  assert.deepEqual(found, ALLOWED_SOURCE_ALTERNATIVES,
    'A new alternative must be required-only, described in its fields, and refused by ADDOM when missing (add tests here).')
})

test('ADDOM refuses a delegated task without context or paths, and an empty path list', () => {
  const refused = validateToolInput('delegate_tasks', { tasks: [{ instruction: 'Review the parser.', context: null, paths: null }] })
  assert.equal(refused.success, false)
  assert.match(refused.error.message, /tasks\.0 needs context, paths or helper_id/)
  const emptyPaths = validateToolInput('delegate_tasks', { tasks: [{ instruction: 'Review the parser.', paths: [] }] })
  assert.equal(emptyPaths.success, false)
  // An empty list means no paths, so the task still needs its context.
  assert.match(emptyPaths.error.message, /tasks\.0 needs context, paths or helper_id/)
  assert.equal(validateToolInput('delegate_tasks', { tasks: [{ instruction: 'Review the parser.', context: 'In src.', paths: [] }] }).success, true)
  for (const task of [{ context: 'The parser is in src/parser.mjs.' }, { paths: ['src/parser.mjs'] }]) {
    assert.equal(validateToolInput('delegate_tasks', { tasks: [{ instruction: 'Review the parser.', ...task }] }).success, true)
  }
})

test('a stored output read takes its handle, a source read its scoped source_id, a conversation search its query text', () => {
  for (const input of [{}, { query: 'kestrel-12' }, { source_id: '42' }, { handle: 'spill_short' }]) assert.equal(validateToolInput('read_tool_result', input).success, false)
  assert.equal(validateToolInput('read_tool_result', { handle: 'spill_' + 'a'.repeat(24), offset: 0, max_chars: 200 }).success, true)
  for (const input of [{}, { result_id: 'call-1' }, { handle: 'spill_' + 'a'.repeat(24) }, { source_id: 'invalid' }, { source_id: 'attachment:../foreign' }]) assert.equal(validateToolInput('read_source', input).success, false)
  for (const source_id of ['42', 'chat_event:42', 'attachment:att_example_123']) assert.equal(validateToolInput('read_source', { source_id }).success, true)
  assert.equal(validateToolInput('read_source', { source_id: '42', result_id: 'call-1', offset: 0, max_chars: 200 }).success, true)
  assert.equal(validateToolInput('search_conversation', { query: 'kestrel-12' }).success, true)
  for (const before of ['chat_event:42', '42']) assert.equal(validateToolInput('search_conversation', { query: 'kestrel-12', before }).success, true)
  for (const input of [{}, { query: '' }, { query: 'kestrel-12', before: 'ABC-3' }]) assert.equal(validateToolInput('search_conversation', input).success, false)
})

test('the model-facing delegation validator explains a misplaced grant and accepts its corrected retry', async () => {
  const schema = toAISDKTools('ask', true).delegate_tasks.inputSchema
  const task = { instruction: 'Read package.json.', paths: ['package.json'], subagent_step: 'plus_4' }
  const refused = await schema.validate({ tasks: [task] })
  assert.equal(refused.success, false)
  assert.match(refused.error.message, /subagent_step belongs at delegate_tasks\.subagent_step, next to tasks, not at tasks\.0/)
  const { subagent_step, ...correctedTask } = task
  const corrected = { tasks: [correctedTask], subagent_step }
  assert.deepEqual(await schema.validate(corrected), { success: true, value: corrected })
})

test('ADDOM refuses a terminal wait without pattern or text, and with both', () => {
  const refused = validateToolInput('terminal_session_wait_for_output', { sessionId: 'term_fixture', pattern: null, text: null })
  assert.equal(refused.success, false)
  assert.match(refused.error.message, /input needs pattern or text/)
  assert.throws(() => createTerminalOutputMatcher({ pattern: 'READY', text: 'READY' }), /not both/)
  assert.equal(validateToolInput('terminal_session_wait_for_output', { sessionId: 'term_fixture', text: 'READY' }).success, true)
})


test('stored-text reads put query before the page numbers, so strict output ends on a number', async () => {
  const { WORKSPACE_TOOLS } = await import('../../src/main/tools/tool-definitions-workspace.mjs')
  for (const name of ['read_tool_result', 'read_source']) {
    const keys = Object.keys(WORKSPACE_TOOLS.find(tool => tool.name === name).parameters.properties)
    assert.deepEqual(keys.slice(-3), ['query', 'offset', 'max_chars'], name)
  }
})
