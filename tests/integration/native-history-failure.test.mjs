import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { registerHooks } from 'node:module'
import { ssrLoadRendererModule, closeViteSsrLoader } from '../helpers/vite-ssr-loader.mjs'
import { nativeHistoryError } from '../../src/main/chat/native-tool-capture.mjs'
import { emitStreamFailure } from '../../src/main/chat/chat-stream-error-output.mjs'
import { createChatRunRegistry } from '../../src/main/chat/chat-run-registry.mjs'
import { runChatStreamWithFailureBoundary } from '../../src/main/ipc-handlers/chat-stream-entrypoint.mjs'
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-native-failure-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { closeDb, getDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, appendEvent, listTimeline } = await import('../../src/main/workspace/workspace-store.mjs')
const { createCanonicalRootEventWriter } = await import('../../src/main/chat/canonical-root-event-writer.mjs')
test.after(async () => { await closeViteSsrLoader(); closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })

test('native history failure with no source id persists through canonical delivery and renders its actionable error', async () => {
  const threadId = registerProject(path.join(scratch, 'typed')).activeThread.id, turnId = 'typed'
  const sent = []
  const writer = createCanonicalRootEventWriter({ threadId, turnId, send: (channel, payload) => sent.push({ channel, payload }) })
  const outerErr = nativeHistoryError('native_tool_reasoning_missing', { sourceEventId: undefined })
  emitStreamFailure({ outerErr, providerId: 'deepseek', model: 'deepseek-flash', commitFailureTurn: writer.commitFailureTurn })
  const payload = sent.find(row => row.channel === 'chat:error')?.payload
  assert.equal(payload.nativeToolHistory.retryable, false)
  assert.deepEqual(payload.contextCompaction.actions, ['switch_model', 'new_thread_handoff'])
  assert.equal(Object.hasOwn(payload.nativeToolHistory, 'sourceEventId'), false)
  closeDb()
  const events = listTimeline(threadId, { limit: 50 })
  assert.deepEqual(events.map(row => row.kind), ['chat_error', 'turn_completed'])
  assert.deepEqual(events[0].meta.nativeToolHistory, payload.nativeToolHistory)
  const { mapTimelineFromPersistedEvents } = await import('../../src/renderer/store/chat/timeline-hydration.mjs')
  const message = mapTimelineFromPersistedEvents(events).messages.find(row => row.status === 'error')
  const { MessageBubble } = await ssrLoadRendererModule('/components/chat/MessageBubble.jsx')
  const html = renderToStaticMarkup(React.createElement(MessageBubble, { message }))
  assert.match(html, /Switch to another provider/)
  assert.doesNotMatch(html, /ADDOM could not start this turn/)
})

for (const fail of [false, true]) test(`outer stream boundary owns settlement after ${fail ? 'setup failure' : 'successful handler cleanup'}`, async () => {
  const threadId = registerProject(path.join(scratch, `boundary-${fail}`)).activeThread.id, turnId = 'boundary'
  const registry = createChatRunRegistry({ appendEvent })
  const run = { loopKey: `boundary-${fail}`, threadId, turnId }
  const writer = createCanonicalRootEventWriter({ threadId, turnId })
  await runChatStreamWithFailureBoundary({ payload: { threadId, turnId }, runRegistry: registry,
    handleStream: async () => {
      registry.register(run)
      if (fail) throw new Error('setup/teardown fixture failure')
      writer.commitFinalTurn({ donePayload: { full: 'Finished.' } })
    }, createDelivery: () => writer })
  closeDb()
  const events = listTimeline(threadId, { limit: 50 })
  assert.deepEqual(events.filter(row => ['turn_completed', 'turn_interrupted', 'turn_cancelled'].includes(row.kind))
    .map(row => [row.kind, row.meta.status]), [['turn_completed', fail ? 'error' : 'ok']])
  assert.equal(registry.list().length, 0)
  assert.equal(run.settled, true)
})

test('real stream handler setup and error-delivery failure still produce only one durable terminal', async () => {
  // Only Electron IPC is replaced. The handler, its inner catch/finally,
  // outer failure boundary, registry and durable writers are production code.
  const electron = 'data:text/javascript,' + encodeURIComponent('export const ipcMain = {}; export default { ipcMain };')
  const hooks = registerHooks({ resolve(specifier, context, next) {
    return specifier === 'electron' ? { url: electron, shortCircuit: true } : next(specifier, context)
  } })
  let handleChatStream
  try { ({ handleChatStream } = await import('../../src/main/ipc-handlers/chat-stream-handler.mjs')) }
  finally { hooks.deregister() }
  const { activeThread, project } = registerProject(path.join(scratch, 'real-handler'))
  const threadId = activeThread.id, turnId = 'real-handler'
  const registry = createChatRunRegistry({ appendEvent }), sent = []
  getDb().exec(`CREATE TEMP TRIGGER reject_inner_error BEFORE INSERT ON chat_events
    WHEN NEW.semantic_kind='turn_failure' AND json_extract(NEW.payload_json,'$.timeline.meta.failureStage') IS NULL
    BEGIN SELECT RAISE(ABORT,'fixture canonical error write failed'); END`)
  const sender = { id: 77, isDestroyed: () => false, send(channel, payload) {
    if (channel !== 'v1:chat:error' && !(channel === 'v1:chat:turn-state' && payload.state === 'completed')) {
      throw new Error('fixture setup delivery failed')
    }
    sent.push({ channel, payload })
  } }
  await runChatStreamWithFailureBoundary({ event: { sender }, runRegistry: registry, handleStream: handleChatStream,
    payload: { threadId, projectId: project.id, turnId, providerId: 'ollama', model: 'qwen3:8b',
      messages: [{ role: 'user', content: 'Fixture request' }], currentUserMessage: 'Fixture request' } })
  getDb().exec('DROP TRIGGER reject_inner_error')
  closeDb()
  const events = listTimeline(threadId, { limit: 100 })
  assert.ok(sent.some(row => row.channel === 'v1:chat:error' && row.payload.failureStage === 'stream_setup'), JSON.stringify(sent))
  assert.deepEqual(events.filter(row => ['turn_completed', 'turn_interrupted', 'turn_cancelled'].includes(row.kind))
    .map(row => [row.kind, row.meta.status]), [['turn_completed', 'error']])
  assert.equal(registry.list().length, 0)
})
