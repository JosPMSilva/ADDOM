import test from 'node:test'
import assert from 'node:assert/strict'
import * as helpers from '../../src/renderer/components/chat/chat-panel-helpers.mjs'

test('an idle composer sends without a replacement decision', async () => {
  assert.equal(typeof helpers.confirmComposerTurnReplacement, 'function')
  let prompts = 0
  assert.equal(await helpers.confirmComposerTurnReplacement({ isStreaming: false, requestConfirm: async () => { prompts += 1; return false } }), true)
  assert.equal(prompts, 0)
})

test('sending while streaming requires an explicit affirmative decision', async () => {
  assert.equal(typeof helpers.confirmComposerTurnReplacement, 'function')
  for (const decision of [true, false]) {
    let request
    const allowed = await helpers.confirmComposerTurnReplacement({
      isStreaming: true, activeThreadId: 'thread-example', getActiveThreadId: () => 'thread-example',
      requestConfirm: async (value) => { request = value; return decision },
    })
    assert.equal(allowed, decision)
    assert.equal(request.confirmLabel, 'Stop and send')
    assert.equal(request.cancelLabel, 'Keep running')
  }
})

test('a decision for the previous thread cannot send in a newly selected thread', async () => {
  assert.equal(typeof helpers.confirmComposerTurnReplacement, 'function')
  assert.equal(await helpers.confirmComposerTurnReplacement({
    isStreaming: true, activeThreadId: 'thread-before', getActiveThreadId: () => 'thread-after', requestConfirm: async () => true,
  }), false)
})
