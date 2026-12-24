import test from 'node:test'
import assert from 'node:assert/strict'
import { appendLiveExecutionToolOutput, createEmptyLiveExecutionState } from '../../src/renderer/store/chat/live-execution-store.mjs'

test('sequence-less chunks at the same time remain distinct after output truncation', () => {
  let state = createEmptyLiveExecutionState()
  const base = { turnId: 'turn-collision', stepId: 'step-collision', toolName: 'run_command', emittedAt: 1000 }
  for (const chunk of ['A'.repeat(14_000), 'B'.repeat(20), 'C'.repeat(20), 'D'.repeat(20)]) {
    state = appendLiveExecutionToolOutput(state, { ...base, chunk })
  }
  const session = state.turnsById['turn-collision'].sessionsById['session:turn-collision:step-collision']
  const output = session.outputs.map(item => item.detail).join('')
  assert.match(output, /B{20}C{20}D{20}$/)
})