import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import path from 'node:path'
import { resolveBackgroundJobsQuitDecision } from '../../src/renderer/background-jobs-quit-decision.mjs'
import { createEditorQuitGuard, installSystemQuitGuard } from '../../src/main/editor-quit-guard.mjs'

const failing = async () => { throw new Error('monitor down') }
const hanging = () => new Promise(() => {})

test('a failed or hung job list warns instead of reading as "nothing running"', async () => {
  for (const listJobs of [failing, hanging, async () => undefined]) {
    for (const [answer, expected] of [[true, true], [false, false]]) {
      const logged = []
      let warned = 0, asked = 0
      const allow = await resolveBackgroundJobsQuitDecision({
        listJobs,
        choose: async () => { asked++; return 'leave' },
        stopJobs: async () => {},
        confirmUnchecked: async () => { warned++; return answer },
        logFailure: (stage) => logged.push(stage),
        timeoutMs: 20,
      })
      assert.equal(allow, expected)
      assert.equal(warned, 1)
      assert.equal(asked, 0)
      assert.deepEqual(logged, ['list'])
    }
  }
})

test('the default without a warning callback keeps ADDOM open', async () => {
  const allow = await resolveBackgroundJobsQuitDecision({ listJobs: failing, choose: async () => 'leave', stopJobs: async () => {} })
  assert.equal(allow, false)
})

test('an OS session end upgrades a pending ordinary quit without creating another request', async () => {
  const ipc = new EventEmitter(), sender = new EventEmitter(), sent = []
  sender.send = (_channel, payload) => sent.push(payload)
  const guard = createEditorQuitGuard({ ipcMain: ipc, getWindow: () => ({ webContents: sender }), timeoutMs: 1000 })
  const pending = guard.request()
  const id = sent[0].requestId
  guard.markSystemEnd()
  assert.equal(guard.request(), pending)
  assert.equal(sent.length, 2)
  assert.deepEqual(sent[1], { requestId: id, systemEnd: true })
  guard.markSystemEnd()
  assert.equal(sent.length, 2)
  ipc.emit('v1:app:quit-decision', { sender }, { requestId: id, allow: false })
  assert.equal(await pending, false, 'dirty-buffer cancellation must still work')
  const next = guard.request()
  assert.equal(sent.at(-1).systemEnd, false)
  ipc.emit('v1:app:quit-decision', { sender }, { requestId: sent.at(-1).requestId, allow: true })
  assert.equal(await next, true)
})

test('a pending job-list failure reads the current quit reason after the await', async () => {
  let rejectList, ending = false, warned = 0
  const decision = resolveBackgroundJobsQuitDecision({
    listJobs: () => new Promise((_resolve, reject) => { rejectList = reject }),
    isSystemEnd: () => ending,
    confirmUnchecked: async () => { warned++; return false },
  })
  await Promise.resolve()
  ending = true
  rejectList(new Error('monitor down'))
  assert.equal(await decision, true)
  assert.equal(warned, 0)
})

test('when the OS ends the session a failed list is logged and quit continues without a dialog', async () => {
  const logged = []
  let warned = 0
  const allow = await resolveBackgroundJobsQuitDecision({
    listJobs: failing,
    choose: async () => 'cancel',
    stopJobs: async () => {},
    confirmUnchecked: async () => { warned++; return false },
    logFailure: (stage) => logged.push(stage),
    systemEnd: true,
  })
  assert.equal(allow, true)
  assert.equal(warned, 0)
  assert.deepEqual(logged, ['list'])
})

test('a failed re-list after Stop all quits but reports that the stop is unconfirmed', async () => {
  const jobs = [{ id: 'bg-1' }]
  let calls = 0
  let unconfirmed = null, stillRunning = null
  const run = (systemEnd) => resolveBackgroundJobsQuitDecision({
    listJobs: async () => { calls++; if (calls % 2 === 0) throw new Error('monitor down'); return jobs },
    choose: async () => 'stop',
    stopJobs: async () => {},
    reportStillRunning: async (remaining) => { stillRunning = remaining },
    reportUnconfirmed: async (shown) => { unconfirmed = shown },
    systemEnd,
  })
  assert.equal(await run(false), true)
  assert.deepEqual(unconfirmed, jobs)
  assert.equal(stillRunning, null)
  unconfirmed = null
  assert.equal(await run(true), true)
  assert.equal(unconfirmed, null)
})

test('the quit guard tells the renderer when the OS started the quit, once', async () => {
  const ipc = new EventEmitter(), sender = new EventEmitter(), sent = []
  sender.send = (channel, payload) => sent.push(payload)
  const guard = createEditorQuitGuard({ ipcMain: ipc, getWindow: () => ({ webContents: sender }), timeoutMs: 1000 })
  const reply = () => ipc.emit('v1:app:quit-decision', { sender }, { requestId: sent.at(-1).requestId, allow: true })
  const target = new EventEmitter()
  installSystemQuitGuard(target, 'shutdown', { app: { quit: () => guard.request() }, isReadyToExit: () => false, markSystemEnd: () => guard.markSystemEnd() })
  target.emit('shutdown', { preventDefault: () => {} })
  assert.equal(sent.at(-1).systemEnd, true)
  reply()
  const next = guard.request()
  assert.equal(sent.at(-1).systemEnd, false)
  reply()
  assert.equal(await next, true)
})

test('the app wires the OS quit signal and the renderer passes it to the job check', () => {
  const read = (file) => fs.readFileSync(path.join(process.cwd(), file), 'utf8')
  assert.equal(read('src/main/index.mjs').match(/markSystemEnd: \(\) => editorQuitGuard\?\.markSystemEnd\(\)/g)?.length, 2)
  const hook = read('src/renderer/use-editor-quit-decision.mjs')
  assert.match(hook, /\{ requestId, systemEnd = false \}/)
  assert.match(hook, /resolveQuitBackgroundJobs\(requestId, t, \{ systemEnd: systemEnd === true, isSystemEnd: \(\) => request\.systemEnd \}\)/)
  assert.match(hook, /core:backgroundJobsQuit\.uncheckedTitle/)
  assert.match(hook, /core:backgroundJobsQuit\.unconfirmedTitle/)
})
