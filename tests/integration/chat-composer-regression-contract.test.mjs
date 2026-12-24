import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

test('chat composer keeps repeated-dispatch compliance wiring', () => {
  const actionsSource = fs.readFileSync(
    path.resolve('src/renderer/components/chat/use-chat-panel-composer-actions.mjs'),
    'utf8',
  )

  assert.match(actionsSource, /requestAppConfirm/)
  assert.match(actionsSource, /COMPLIANCE_MODE_STRICT/)
  assert.match(actionsSource, /repetitive_dispatch_pattern/)
})
