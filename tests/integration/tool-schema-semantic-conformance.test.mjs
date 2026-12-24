import test from 'node:test'
import assert from 'node:assert/strict'

import Ajv from 'ajv'

import '../../src/main/api-clients/ai-provider-adapter-core.mjs'
import anthropicProviderAdapter from '../../src/main/api-clients/ai-provider-anthropic.mjs'
import { normalizeGeminiToolSchemas } from '../../src/main/api-clients/gemini-tool-schema-normalization.mjs'
import { toAISDKTools } from '../../src/main/tools/tool-definitions.mjs'
import { normalizeOpenAIToolSchemas } from '../../src/main/api-clients/openai-tool-schema-normalization.mjs'

function validateSchema(schema, value) {
  const ajv = new Ajv({ allErrors: true, strict: false })
  const validate = ajv.compile(schema)
  return {
    valid: validate(value) === true,
    errors: validate.errors || [],
  }
}

function buildTerminalWaitInput({ pattern = 'READY', text = null } = {}) {
  return {
    sessionId: 'term_fixture',
    pattern,
    text,
    sinceSequence: null,
    timeoutMs: null,
    maxChars: null,
    mode: null,
  }
}

function buildDelegationInput({ context = 'Inspect the named module.', paths = null, count = null } = {}) {
  return {
    tasks: [{
      task_id: null,
      helper_id: null,
      count,
      role_key: null, agent_instructions: null, agent_label: null,
      provider_id: null, model_id: null, reasoning_effort: null,
      subagent_count: null,
      read_only: null,
      goal: null,
      instruction: 'Review the implementation for correctness.',
      context,
      paths,
      constraints: null,
      expected_output_format: null,
    }],
    subagent_step: null,
    response_language: null,
  }
}

for (const [label, buildTools] of [
  ['default', () => toAISDKTools('ask', true)],
  ['OpenAI-strict', () => normalizeOpenAIToolSchemas(toAISDKTools('ask', true))],
  ['Gemini-normalized', () => normalizeGeminiToolSchemas(toAISDKTools('ask', true))],
]) {
  test(`${label} terminal wait schema accepts either valid pattern or text input`, () => {
    const schema = buildTools().terminal_session_wait_for_output.inputSchema.jsonSchema
    const byPattern = validateSchema(schema, buildTerminalWaitInput())
    const byText = validateSchema(schema, buildTerminalWaitInput({ pattern: null, text: 'READY' }))

    assert.equal(byPattern.valid, true, JSON.stringify(byPattern.errors, null, 2))
    assert.equal(byText.valid, true, JSON.stringify(byText.errors, null, 2))
  })

  test(`${label} terminal wait input check rejects missing useful wait criteria`, async () => {
    const { jsonSchema: schema, validate } = buildTools().terminal_session_wait_for_output.inputSchema
    const input = buildTerminalWaitInput({ pattern: null, text: null })
    // The model-facing schema leaves the choice to the description; ADDOM's input check refuses it.
    assert.equal(validateSchema(schema, input).valid, true)
    const result = await validate(input)

    assert.equal(result.success, false)
    assert.match(result.error.message, /needs pattern or text/)
  })

  test(`${label} terminal wait schema accepts a timeout above the cap so it can be clamped`, () => {
    const schema = buildTools().terminal_session_wait_for_output.inputSchema.jsonSchema
    const result = validateSchema(schema, { ...buildTerminalWaitInput(), timeoutMs: 60_000 })

    assert.equal(result.valid, true, JSON.stringify(result.errors, null, 2))
  })

  test(`${label} delegation schema accepts either context or paths`, () => {
    const schema = buildTools().delegate_tasks.inputSchema.jsonSchema
    const byContext = validateSchema(schema, buildDelegationInput())
    const byPaths = validateSchema(schema, buildDelegationInput({ context: null, paths: ['src/main'] }))

    assert.equal(byContext.valid, true, JSON.stringify(byContext.errors, null, 2))
    assert.equal(byPaths.valid, true, JSON.stringify(byPaths.errors, null, 2))
    const counted = validateSchema(schema, buildDelegationInput({ count: 2 }))
    assert.equal(counted.valid, true, JSON.stringify(counted.errors, null, 2))
    for (const count of [0, -1, 1.5, '2', true]) {
      assert.equal(validateSchema(schema, buildDelegationInput({ count })).valid, false, String(count))
    }
  })

  test(`${label} delegation input check rejects missing useful task context`, async () => {
    const { jsonSchema: schema, validate } = buildTools().delegate_tasks.inputSchema
    const input = buildDelegationInput({ context: null, paths: null })
    // The model-facing schema leaves the choice to the description; ADDOM's input check refuses it.
    assert.equal(validateSchema(schema, input).valid, true)
    const result = await validate(input)

    assert.equal(result.success, false)
    assert.match(result.error.message, /needs context, paths or helper_id/)
  })
}

test('Anthropic tool schemas have no top-level combinator, which the API rejects', () => {
  const source = toAISDKTools('ask', true)
  const tools = anthropicProviderAdapter.normalizeTools({ tools: source })
  const combinators = ['anyOf', 'oneOf', 'allOf']
  const offenders = Object.entries(tools)
    .filter(([, definition]) => combinators.some((keyword) => keyword in (definition?.inputSchema?.jsonSchema || {})))
    .map(([name]) => name)

  assert.deepEqual(offenders, [])
  assert.deepEqual(Object.keys(tools), Object.keys(source))
  const wait = tools.terminal_session_wait_for_output.inputSchema.jsonSchema
  assert.equal(wait.type, 'object')
  assert.ok(wait.properties.pattern && wait.properties.text)
  assert.equal(validateSchema(wait, buildTerminalWaitInput()).valid, true)
})

test('Anthropic requests ask for validated tool arguments instead of eager input streaming', () => {
  const haiku = anthropicProviderAdapter.buildProviderOptions({ modelId: 'claude-haiku-5-5' })
  assert.equal(haiku.anthropic.toolStreaming, false)

  const sonnet = anthropicProviderAdapter.buildProviderOptions({ modelId: 'claude-sonnet-5' })
  assert.equal(sonnet.anthropic.toolStreaming, false)
})
