import test from 'node:test'
import assert from 'node:assert/strict'
import Ajv from 'ajv'
import { ToolInputValidationError, validateToolInput } from '../../src/main/tools/tool-input-validator.mjs'

test('a misplaced delegation argument names its schema location without moving or accepting it', () => {
  for (const field of ['subagent_step', 'response_language']) {
    const input = { tasks: [{ instruction: 'Read package.json.', paths: ['package.json'], [field]: 'off' }] }
    const original = structuredClone(input)
    const checked = validateToolInput('delegate_tasks', input)
    assert.equal(checked.success, false)
    assert.equal(checked.error.code, 'invalid_tool_input')
    assert.match(checked.error.message, new RegExp(`${field} belongs at delegate_tasks\\.${field}, next to tasks, not at tasks\\.0`))
    assert.deepEqual(input, original)
  }
  assert.equal(validateToolInput('delegate_tasks', {
    tasks: [{ instruction: 'Read package.json.', paths: ['package.json'] }], subagent_step: 'plus_4',
  }).success, true)
})

test('placement guidance uses the nearest schema ancestor, including objects inside arrays', () => {
  const schema = { type: 'object', properties: {
    mode: { type: 'string' }, options: { type: 'object', properties: {
      mode: { type: 'string' }, entries: { type: 'array', items: {
        type: 'object', properties: { name: { type: 'string' } }, additionalProperties: false,
      } },
    } },
  } }
  const validate = new Ajv({ strict: false }).compile(schema)
  const value = { options: { entries: [{ mode: 'fast' }] } }
  assert.equal(validate(value), false)
  const error = new ToolInputValidationError('fixture_tool', validate.errors, { schema, value })
  assert.match(error.message, /mode belongs at fixture_tool\.options\.mode, next to entries, not at options\.entries\.0/)
  assert.doesNotMatch(error.message, /belongs at fixture_tool\.mode/)
})

test('unknown fields keep the ordinary refusal, with no invented destination', () => {
  for (const input of [
    { tasks: [{ instruction: 'Read the file.', paths: ['package.json'], made_up: true }] },
    { tasks: [{ instruction: 'Read the file.', paths: ['package.json'] }], instruction: 'misplaced' },
  ]) {
    const checked = validateToolInput('delegate_tasks', input)
    assert.equal(checked.success, false)
    assert.match(checked.error.message, /must NOT have additional properties/)
    assert.doesNotMatch(checked.error.message, /belongs at/)
  }
})

test('a task without context or paths gets brief domain-neutral guidance', () => {
  for (const instruction of ['Read package.json.', 'Compare public documentation.']) {
    const checked = validateToolInput('delegate_tasks', { tasks: [{ instruction }] })
    assert.equal(checked.success, false)
    assert.match(checked.error.message, /tasks\.0 needs context, paths or helper_id/)
    assert.doesNotMatch(checked.error.message, /web research|query|known URLs/i)
  }
})
