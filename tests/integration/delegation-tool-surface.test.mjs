import test from 'node:test'
import assert from 'node:assert/strict'

import {
  hasVisibleDelegationTool,
  hasVisibleRawDelegationTool,
  isDelegationToolName,
} from '../../src/main/chat/delegation-tool-surface.mjs'

test('delegate_tasks is model-facing while the canonical executor name remains recognizable internally', () => {
  assert.equal(isDelegationToolName('delegate_tasks'), true)
  assert.equal(isDelegationToolName('delegate_to_agents'), true)
  assert.equal(hasVisibleDelegationTool({ delegate_tasks: {} }), true)
  assert.equal(hasVisibleRawDelegationTool({ delegate_tasks: {} }), false)
})
