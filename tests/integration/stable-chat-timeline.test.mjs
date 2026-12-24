import assert from 'node:assert/strict'
import test from 'node:test'
import { resolveTimelineMessageBlocks } from '../../src/renderer/components/chat/stable-timeline-message-blocks.mjs'

const message = {
  id: 'reply-one',
  role: 'assistant',
  status: 'streaming',
  content: 'A long reply',
  streamMeta: { turnId: 'turn-one' },
}
const runbook = { id: 'runbook-one', kind: 'runbook', turnId: 'turn-one' }

test('streaming, completed and subsequent-send replies share one timeline block identity', () => {
  const streaming = resolveTimelineMessageBlocks([runbook], message)
  const completed = resolveTimelineMessageBlocks(
    [
      runbook,
      { id: 'canonical-event', kind: 'entry', entry: { kind: 'message', message: { ...message, status: 'done' } } },
    ],
    null,
  )
  const nextSend = resolveTimelineMessageBlocks(completed, { ...message, id: 'reply-two', content: '' })
  assert.equal(streaming.at(-1).id, completed.at(-1).id)
  assert.equal(nextSend.find((block) => block.entry?.message?.id === message.id).id, streaming.at(-1).id)
  assert.equal(nextSend.filter((block) => block.entry?.message?.id === message.id).length, 1)
})

test('a pending reply updates its existing anchor and survives the settlement gap', () => {
  const anchor = { id: 'event-one', kind: 'entry', entry: { kind: 'message', message: { ...message, content: '' } } }
  const streaming = resolveTimelineMessageBlocks([anchor], message)
  assert.equal(streaming.length, 1)
  assert.equal(streaming[0].entry.message.content, message.content)
  const settling = resolveTimelineMessageBlocks([runbook], { ...message, status: 'done' })
  assert.equal(settling.at(-1).entry.message.status, 'done')
})
