import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-job-row-'))
process.env.ADDOM_USER_DATA_PATH = path.join(fixture, 'profile')
const { registerProject, createThread, listTimeline } = await import('../../src/main/workspace/workspace-store.mjs')
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerBackgroundJob, markBackgroundJobStarted, appendBackgroundJobOutput } = await import('../../src/main/tools/command-tools-background.mjs')
const { registerBackgroundJobTimeline } = await import('../../src/main/chat/background-job-timeline.mjs')
const { drainBackgroundJobNoticesIntoHistory } = await import('../../src/main/chat/background-job-notices.mjs')
after(async () => { await closeViteSsrLoader(); closeDb(); fs.rmSync(fixture, { recursive: true, force: true }) })

test('an idle job end commits before delivery, stays out of the chat and reaches later model history once', async () => {
  const { project } = registerProject(path.join(fixture, 'project'))
  const { thread } = createThread(project.id, 'Job example')
  const deliveries = []
  const errors = []
  const unsubscribe = registerBackgroundJobTimeline({ onError: error => errors.push(error), send(channel, payload) {
    assert.equal(listTimeline(thread.id).filter(row => row.kind === 'background_job_ended').length, 1)
    deliveries.push({ channel, payload })
  } })
  const child = new EventEmitter()
  child.pid = 0
  child.exitCode = null
  const job = registerBackgroundJob({ child, projectRoot: project.path, threadId: thread.id, command: 'npm test', shell: 'auto' })
  markBackgroundJobStarted(job.id)
  appendBackgroundJobOutput(job.id, 'stderr', 'FAIL: one assertion\n')
  child.exitCode = 3
  child.emit('close', 3, null)
  unsubscribe()
  assert.deepEqual(errors.map(error => error.message), [])
  assert.equal(deliveries.length, 1)
  assert.equal(deliveries[0].channel, 'chat:background-job-ended')
  const persisted = listTimeline(thread.id)
  assert.match(persisted[0].content, /untrusted process output/)
  const { mapTimelineFromPersistedEvents } = await ssrLoadRendererModule('/store/chat/timeline-hydration.mjs')
  const { sanitizeHistoryMessageForModel } = await ssrLoadRendererModule('/components/chat/chat-panel-attachment-utils.mjs')
  const mapped = mapTimelineFromPersistedEvents(persisted)
  assert.equal(mapped.messages.length, 1)
  const message = mapped.messages[0]
  assert.equal(message.role, 'system') // No fabricated user request or assistant answer.
  assert.equal(message.id, `background-job-ended:${job.id}`)
  assert.equal(message.content, persisted[0].content)
  const history = [sanitizeHistoryMessageForModel(message), { role: 'user', content: 'What happened?' }]
  assert.equal(history[0].addomHistory.kind, 'application_notice')
  assert.match(history[0].content, /FAIL: one assertion/)
  assert.deepEqual(drainBackgroundJobNoticesIntoHistory(history, { threadId: thread.id, turnStart: true }), [])
  assert.equal(history.length, 2)
  const { default: store } = await ssrLoadRendererModule('/store/useChatStore.js')
  store.getState().hydrateFromTimeline(persisted, { threadId: thread.id })
  store.getState().recordBackgroundJobEnd(deliveries[0].payload)
  assert.equal(store.getState().threadStateById[thread.id].messages.length, 1) // A reload/delivery race is idempotent, even off-screen.
  assert.equal(mapped.timeline.length, 0) // The result is in the Commands panel.
  assert.equal(store.getState().threadStateById[thread.id].timeline.length, 0)
})

