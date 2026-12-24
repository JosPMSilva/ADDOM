import assert from 'node:assert/strict'
import test from 'node:test'

import { createRecoveredJobInputs } from '../../src/main/ipc-handlers/recovered-job-inputs.mjs'

const job = (id) => ({ id, recovered: true, threadId: 'thread-1', toolCallId: `call-${id}`, command: '', commandPreview: '', reason: '' })

test('recovered job inputs are read once, capped, and the least recently listed job leaves first', () => {
  const reads = []
  const inputs = createRecoveredJobInputs({
    limit: 2,
    readInput: ({ toolCallId }) => { reads.push(toolCallId); return { command: `run ${toolCallId}`, reason: 'build' } },
  })

  assert.equal(inputs.withRecordedInput(job('a')).command, 'run call-a')
  inputs.withRecordedInput(job('b'))
  inputs.withRecordedInput(job('a'))
  inputs.withRecordedInput(job('c'))
  assert.equal(inputs.size(), 2)
  assert.deepEqual(reads, ['call-a', 'call-b', 'call-c'])

  inputs.withRecordedInput(job('a'))
  inputs.withRecordedInput(job('b'))
  assert.deepEqual(reads, ['call-a', 'call-b', 'call-c', 'call-b'])
  assert.equal(inputs.size(), 2)
})

test('a live job or an unreadable tool call passes through unchanged', () => {
  const inputs = createRecoveredJobInputs({ readInput: () => { throw new Error('gone') } })
  const live = { ...job('x'), recovered: false }
  assert.equal(inputs.withRecordedInput(live), live)
  const lost = job('y')
  assert.equal(inputs.withRecordedInput(lost), lost)
})
