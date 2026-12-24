import test from 'node:test'
import assert from 'node:assert/strict'
import { validateToolInput } from '../../src/main/tools/tool-input-validator.mjs'
import { recordInvalidProviderToolCallStep } from '../../src/main/chat/chat-stream-rounds-tool-batch-helpers.mjs'
import { resolveToolFailureDiagnostics } from '../../src/main/chat/tool-failure-classifier.mjs'

test('invalid optional enum and non-string null sentinels are omitted, meaningful strings stay intact', () => {
  const result = validateToolInput('browser_action', { action: 'find_elements', query: 'null', mode: 'null', direction: '', limit: 'null', include_hidden: '', text: '', label: 'null' })
  assert.equal(result.success, true)
  assert.deepEqual(result.value, { action: 'find_elements', query: 'null', text: '', label: 'null' })
  assert.equal(validateToolInput('browser_action', { action: 'null' }).success, false)
  assert.equal(validateToolInput('browser_action', { action: 'inspect', mode: 'typo' }).success, false)
  assert.equal(validateToolInput('browser_action', { action: 'inspect', unknown: null }).success, false)
})

test('schema enum errors include allowed values for model correction', () => {
  const result = validateToolInput('browser_action', { action: 'triple_click' })
  assert.equal(result.success, false)
  assert.match(result.error.message, /Allowed values:.*click.*upload_file/)
})

function record(tc) {
  let recorded
  let workflow
  recordInvalidProviderToolCallStep({ tc, recordToolStepOutcome: (value) => { recorded = value }, recordToolWorkflowOutcome: (_diagnostics, value) => { workflow = value } })
  return { recorded, workflow }
}

test('valid JSON rejected by the schema is recorded as schema rejection with concrete feedback', () => {
  const { recorded, workflow } = record({ name: 'browser_action', invalid: true, input: '{"action":"triple_click"}', error: new Error('Tool input rejected. Error message: action must be equal to one of the allowed values') })
  assert.doesNotMatch(recorded.result, /malformed/)
  assert.match(recorded.result, /schema/)
  assert.match(recorded.result, /Allowed values:.*click/)
  assert.equal(recorded.inputValidationError.code, 'invalid_tool_input')
  assert.equal(workflow.failureStage, 'input_validation')
  assert.equal(workflow.failureReasonCode, 'schema_rejected')
  assert.equal(resolveToolFailureDiagnostics(recorded).failureStage, 'input_validation')
})

test('broken JSON remains a parse failure and preserves the provider reason without requiring a marker', () => {
  const { recorded, workflow } = record({ name: 'browser_action', invalid: true, input: '{"action":', error: new Error('Unexpected end of JSON input') })
  assert.match(recorded.result, /malformed/)
  assert.match(recorded.result, /Unexpected end of JSON input/)
  assert.equal(workflow.failureStage, 'argument_parse')
})

test('the SDK accepts optional null sentinels through the canonical browser schema', async () => {
  const { streamText } = await import('ai')
  const { MockLanguageModelV3, simulateReadableStream } = await import('ai/test')
  const { toAISDKTools } = await import('../../src/main/tools/tool-definitions.mjs')
  const model = new MockLanguageModelV3({ doStream: async () => ({ stream: simulateReadableStream({ chunks: [
    { type: 'stream-start', warnings: [] },
    { type: 'tool-call', toolCallId: 'call_browser', toolName: 'browser_action', input: '{"action":"inspect","mode":"null","level":"","limit":"null"}' },
    { type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool_use' }, usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } } },
  ] }) }) })
  const result = streamText({ model, messages: [{ role: 'user', content: 'inspect the page' }], tools: { browser_action: toAISDKTools('ask', true).browser_action }, onError() {} })
  const [call] = await result.toolCalls
  assert.notEqual(call.invalid, true)
  assert.deepEqual(call.input, { action: 'inspect' })
})
