import test from 'node:test'
import assert from 'node:assert/strict'
import {
  normalizeChatMode,
  describeModeToolCeiling,
  resolveModeCapability,
} from '../../src/main/chat/turn-mode.mjs'

test('chat mode normalization accepts thinking and defaults unknown to execute', () => {
  assert.equal(normalizeChatMode('execute'), 'execute')
  assert.equal(normalizeChatMode('plan'), 'plan')
  assert.equal(normalizeChatMode('thinking'), 'thinking')
  assert.equal(normalizeChatMode('unknown'), 'execute')
})

test('Thinking and Plan allow only their canonical capability ceilings', () => {
  const names = ['fetch_page', 'plan_document_write', 'plan_read', 'question_user', 'read_file', 'run_command', 'write_file']
  const allowed = mode => names.filter(name => resolveModeCapability(name, mode).allowed)
  assert.deepEqual(allowed('thinking'), ['fetch_page', 'plan_read', 'question_user', 'read_file'])
  assert.deepEqual(allowed('plan'), ['fetch_page', 'plan_document_write', 'plan_read', 'question_user', 'read_file'])
  // The plan workflow, plan state included, runs only in Plan; Execute records progress with task_list_write.
  assert.deepEqual(allowed('execute'), names.filter(name => !name.startsWith('plan_')))
})

test('canonical capability policy defaults unknown tools to denied outside Execute', () => {
  const cases = [
    ['thinking', 'read_file', true],
    ['thinking', 'webSearch', true],
    ['thinking', 'imageView', true],
    ['thinking', 'plan_direction_update', false],
    ['plan', 'plan_direction_update', true],
    ['plan', 'plan_document_write', true],
    ['plan', 'fileChange', false],
    ['plan', 'commandExecution', false],
    ['plan', 'unknown_dynamic_tool', false],
    ['thinking', 'mcp_read_only', true, { trustedReadOnly: true }],
    ['thinking', 'mcp_unknown', false],
    ['execute', 'unknown_dynamic_tool', true],
  ]
  for (const [mode, toolName, allowed, metadata] of cases) {
    const result = resolveModeCapability(toolName, mode, metadata)
    assert.equal(result.allowed, allowed, `${mode}:${toolName}`)
  }
})

test('the stated tool ceiling names only tools the mode allows', () => {
  assert.equal(describeModeToolCeiling('execute'), '')
  for (const mode of ['plan', 'thinking']) {
    const named = describeModeToolCeiling(mode).match(/\b[a-z]+(?:_[a-z]+)+\b/g)
    assert.ok(named.includes('list_background_commands'), mode)
    for (const toolName of named) assert.equal(resolveModeCapability(toolName, mode).allowed, true, `${mode}: ${toolName}`)
  }
  assert.match(describeModeToolCeiling('plan'), /plan_document_write/)
  assert.match(describeModeToolCeiling('plan'), /update_instructions/)
  assert.doesNotMatch(describeModeToolCeiling('thinking'), /plan_direction_update|plan_document_write|update_instructions/)
})
