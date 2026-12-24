import assert from 'node:assert/strict'
import test from 'node:test'
import { createStartupQueryResponder } from '../../src/main/tools/terminal-startup-query.mjs'

const QUERY = '\u001b[c'
const REPLY = '\u001b[?1;2c'

test('startup device queries are recognized across every chunk boundary', () => {
  for (let split = 1; split < QUERY.length; split += 1) {
    const writes = []
    const responder = createStartupQueryResponder({ now: () => 100, write: (text) => writes.push(text) })
    assert.equal(responder.handleOutput(`prefix${QUERY.slice(0, split)}`), false)
    assert.equal(responder.handleOutput(`${QUERY.slice(split)}suffix`), true)
    assert.deepEqual(writes, [REPLY])
  }
})

test('only one exact startup reply is suppressed; later program queries retain their replies', () => {
  const responder = createStartupQueryResponder({ now: () => 100, write() {} })
  responder.handleOutput(QUERY)
  assert.equal(responder.isDuplicateReply('\u001b[?64;1;2c'), false)
  assert.equal(responder.isDuplicateReply(REPLY), true)
  assert.equal(responder.isDuplicateReply(REPLY), false)

  const withProgram = createStartupQueryResponder({ now: () => 100, write() {} })
  withProgram.handleOutput(QUERY)
  withProgram.handleOutput(QUERY)
  assert.equal(withProgram.isDuplicateReply(REPLY), false, 'the new program query owns its reply')
  const explicitZero = createStartupQueryResponder({ now: () => 100, write() {} })
  explicitZero.handleOutput(QUERY)
  explicitZero.handleOutput('\u001b[0')
  explicitZero.handleOutput('c')
  assert.equal(explicitZero.isDuplicateReply(REPLY), false, 'DA1 with an explicit zero also belongs to the program')
})

test('startup response state works at clock zero and expires without consuming input', () => {
  let time = 0
  const writes = []
  const responder = createStartupQueryResponder({ now: () => time, write: (text) => writes.push(text) })
  responder.handleOutput(QUERY)
  assert.equal(responder.isDuplicateReply(REPLY), true)
  responder.handleOutput(QUERY)
  assert.deepEqual(writes, [REPLY])
  time = 5_001
  assert.equal(responder.isDuplicateReply(REPLY), false)
  const late = createStartupQueryResponder({ now: () => time, write: (text) => writes.push(text) })
  time += 5_001
  assert.equal(late.handleOutput(QUERY), false)
  assert.deepEqual(writes, [REPLY])

  time = 0
  const nearDeadline = createStartupQueryResponder({ now: () => time, write() {} })
  time = 4_999
  nearDeadline.handleOutput(QUERY)
  time = 5_001
  nearDeadline.handleOutput(QUERY)
  assert.equal(nearDeadline.isDuplicateReply(REPLY), false, 'a later program query cancels a pending duplicate after the startup window')
})

test('a failed startup reply can retry on a later query', () => {
  let attempts = 0
  const responder = createStartupQueryResponder({ now: () => 100, write() {
    attempts += 1
    if (attempts === 1) throw new Error('temporary write failure')
  } })
  assert.equal(responder.handleOutput(QUERY), false)
  assert.equal(responder.handleOutput(QUERY), true)
  assert.equal(attempts, 2)
})
