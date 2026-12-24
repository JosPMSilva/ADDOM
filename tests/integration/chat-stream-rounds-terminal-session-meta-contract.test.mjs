import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const ROUNDS_SOURCE = fs.readFileSync(new URL('../../src/main/chat/chat-stream-rounds.mjs', import.meta.url), 'utf8')

// The renderer opens the terminal dock from the `terminalSession` details on a
// tool result. Every tool loop has to pass them on, or a terminal the model
// opened keeps running where the user cannot see it.
test('the standard tool loop forwards terminal session details with the tool result', () => {
  assert.match(
    ROUNDS_SOURCE,
    /terminalSessionActivityMeta = executionOutcome\.terminalSessionActivityMeta \|\| null/,
  )
  const outcomeCall = ROUNDS_SOURCE.slice(ROUNDS_SOURCE.lastIndexOf('recordToolStepOutcome({'))
  assert.match(outcomeCall.slice(0, outcomeCall.indexOf('})')), /\r?\n\s+terminalSessionActivityMeta,\r?\n/)
})
