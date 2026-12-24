import test from 'node:test'
import assert from 'node:assert/strict'

import { BASE_TOOLS } from '../../src/main/tools/tool-definitions-base.mjs'
import { TERMINAL_SESSION_TOOLS } from '../../src/main/tools/tool-definitions-terminal.mjs'
import { __testToolInputValidator, validateToolInput } from '../../src/main/tools/tool-input-validator.mjs'

const DEFINITIONS = new Map([...BASE_TOOLS, ...TERMINAL_SESSION_TOOLS].map((definition) => [definition.name, definition]))

test('every clamped page-size field exists and has a finite range', () => {
  for (const [toolName, fields] of __testToolInputValidator.CLAMPED_FIELDS_BY_TOOL) {
    for (const field of fields) {
      const schema = DEFINITIONS.get(toolName)?.parameters?.properties?.[field]
      assert.ok(schema, `${toolName}.${field} is defined`)
      assert.ok(Number.isFinite(schema.minimum) && Number.isFinite(schema.maximum), `${toolName}.${field} has a range`)
    }
  }
})

test('a page size outside its range is clamped to the limit instead of rejected', () => {
  // The account route shows maxSessions as `number | null`, so models ask for 100.
  assert.deepEqual(validateToolInput('terminal_session_list', { maxSessions: 100 }), { success: true, value: { maxSessions: 12 } })
  assert.deepEqual(validateToolInput('terminal_session_list', { maxSessions: 0 }).value, { maxSessions: 1 })
  assert.deepEqual(validateToolInput('git_log', { max_count: 500 }).value, { max_count: 50 })
  assert.equal(validateToolInput('terminal_session_read_snapshot', { sessionId: 'term_1', maxChars: 50_000 }).value.maxChars, 12_000)
})

test('clamping keeps type checks: a fractional page size is still rejected', () => {
  const result = validateToolInput('terminal_session_list', { maxSessions: 4.5 })
  assert.equal(result.success, false)
  assert.match(result.error.message, /maxSessions must be integer; got 4\.5/)

  // Out of range too: the type error wins over clamping, as it does in range.
  const outOfRange = validateToolInput('terminal_session_list', { maxSessions: 100.5 })
  assert.equal(outOfRange.success, false)
  assert.match(outOfRange.error.message, /maxSessions must be integer; got 100\.5/)
})

test('a rejected value names the allowed range and the value received', () => {
  const outOfRange = validateToolInput('terminal_session_open', { cols: 1000 })
  assert.equal(outOfRange.success, false)
  assert.match(outOfRange.error.message, /cols must be from 20 to 400; got 1000\.$/)

  const wrongType = validateToolInput('browser_action', { action: 'network_errors', status: 'error' })
  assert.equal(wrongType.success, false)
  assert.match(wrongType.error.message, /status must be integer; got "error"\.$/)
})

test('the stored tool event keeps the list size and the wait target the model asked for', async () => {
  const { toToolEventInput } = await import('../../src/main/chat/tool-event-mapper.mjs')
  assert.deepEqual(toToolEventInput('terminal_session_list', { maxSessions: 100 }), { maxSessions: 100 })
  assert.deepEqual(toToolEventInput('terminal_session_list', {}), {})
  assert.deepEqual(toToolEventInput('terminal_session_wait_for_output', { sessionId: 'term_1', text: 'READY', sinceSequence: 4 }), {
    sessionId: 'term_1',
    text: 'READY',
    sinceSequence: 4,
  })
})
