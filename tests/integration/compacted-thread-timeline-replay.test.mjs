import test from 'node:test'
import assert from 'node:assert/strict'
import { compactedThreadEvents } from '../helpers/compacted-thread-events.mjs'
import { mapTimelineFromPersistedEvents } from '../../src/renderer/store/chat/timeline-hydration.mjs'
import { buildTimelineBlocks } from '../../src/renderer/components/chat/chat-panel-helpers.mjs'

test('205 compacted-thread events retain every message and a failed turn in canonical order', () => {
  const events = compactedThreadEvents()
  assert.equal(events.length, 205)
  const mapped = mapTimelineFromPersistedEvents(events)
  const messages = buildTimelineBlocks(mapped.timeline).filter((block) => block.entry?.kind === 'message').map((block) => block.entry.message)
  assert.equal(messages.length, 82)
  assert.deepEqual(messages.map((message) => message.content), events.filter((event) => ['user_message', 'assistant_message', 'chat_error'].includes(event.kind)).map((event) => event.content))
  assert.equal(messages.find((message) => message.content === 'Cannot connect to API').status, 'error')
  assert.deepEqual(messages.slice(-2).map((message) => message.content), ['Vanish probe 7, say hi.', 'MOCKREPLY latest turn'])
  assert.equal(new Set(messages.map((message) => message.id)).size, messages.length)
})
