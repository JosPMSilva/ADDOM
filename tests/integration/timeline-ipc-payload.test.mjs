import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { toRendererTimelineEvent } from '../../src/main/workspace/workspace-store-utils.mjs'
import { omitRedundantCommentaryFallbacks } from '../../src/renderer/store/chat/commentary-snapshot-ownership.mjs'

const bulkyCanonical = {
  threadId: 'thread_ipc', progressiveKey: 'execution_commentary:turn_ipc:1', lifecycle: 'completed',
  semanticKind: 'execution_commentary_chunk', phase: 'commentary',
  payload: { timeline: { content: 'x'.repeat(20_000), meta: { big: 'y'.repeat(20_000) } }, delivery: { payload: { full: 'z'.repeat(20_000) } } },
}

test('the timeline IPC sends only the canonical fields the renderer reads', () => {
  const event = { eventId: 7, threadId: 'thread_ipc', turnId: 'turn_ipc', kind: 'execution_commentary_chunk', content: 'Snapshot.', meta: { round: 1 }, canonical: bulkyCanonical }
  const sent = toRendererTimelineEvent(event)
  assert.deepEqual(sent.canonical, { threadId: 'thread_ipc', progressiveKey: 'execution_commentary:turn_ipc:1', lifecycle: 'completed' })
  assert.equal(sent.content, 'Snapshot.')
  assert.ok(JSON.stringify(sent).length < 1_000)
  assert.equal(toRendererTimelineEvent({ eventId: 8, canonical: null }).canonical, null)
})

test('commentary snapshot ownership works on the stripped canonical fields', () => {
  const snapshot = toRendererTimelineEvent({ kind: 'execution_commentary_chunk', turnId: 'turn_ipc', meta: { round: 1 }, canonical: bulkyCanonical })
  const fallback = { kind: 'execution_commentary_chunk', turnId: 'turn_ipc', meta: { threadId: 'thread_ipc', round: 1 } }
  assert.deepEqual(omitRedundantCommentaryFallbacks([snapshot, fallback]), [snapshot])
})

test('the list-timeline handler maps rows through the renderer projection', () => {
  const source = fs.readFileSync(new URL('../../src/main/ipc-handlers/workspace.mjs', import.meta.url), 'utf8')
  assert.match(source, /listTimeline\(threadId, \{ limit, afterEventId \}\)\.map\(toRendererTimelineEvent\)/)
})
