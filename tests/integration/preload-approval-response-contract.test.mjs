import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

test('preload approval respond accepts account approval channels and rejects malformed ones', () => {
  const { createToolApi } = require('../../src/preload/preload-workspace-api.cjs')
  const sent = []
  const api = createToolApi({ sendVersioned: (channel, payload) => sent.push({ channel, payload }), subVersioned: () => () => {} })
  const accountChannel = 'tool:approval-response:openai-account:exec-fixture:1:fixture'

  assert.equal(api.respond('openai-account:exec-1', 'approved', accountChannel), true)
  assert.equal(sent.at(-1).channel, accountChannel)
  assert.equal(api.respond('a', 'approved', 'tool:approval-response:wid-fixture-1-abc123'), true)

  const before = sent.length
  assert.equal(api.respond('x', 'denied'), false)
  for (const bad of ['tool:approval-response:', 'tool:approval-response:a/b', 'tool:approval-response:a b', 'other:channel:x', `tool:approval-response:${'a'.repeat(301)}`]) {
    assert.equal(api.respond('x', 'approved', bad), false, bad)
  }
  assert.equal(sent.length, before)
})
