import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

test('chat store helpers use common model-registry logic instead of importing main-process modules', () => {
  const source = fs.readFileSync(
    path.resolve('src/renderer/store/chat/use-chat-store-helpers.mjs'),
    'utf8',
  )
  assert.match(source, /common\/api-clients\/model-registry\.mjs/)
  assert.doesNotMatch(source, /main\/api-clients\/model-registry\.mjs/)
})
