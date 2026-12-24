import test from 'node:test'
import assert from 'node:assert/strict'
import { createForegroundLeftoverController } from '../../src/main/tools/foreground-leftover-job.mjs'
import { foregroundJobQueryResult } from '../../src/main/tools/windows-foreground-job-supervisor.mjs'

const MEMBER = { pid: 4242, processIdentity: '133700000000000000', program: 'node.exe' }

function leftoverHarness(queryResult) {
  const backgroundJobs = new Map()
  const calls = { release: [], finalize: [], persist: 0 }
  const controller = createForegroundLeftoverController({
    backgroundJobs,
    nextJobId: () => 'bg-test-1',
    recover: async () => {},
    persist: () => { calls.persist += 1 },
    finalize: (id, outcome) => { calls.finalize.push({ id, ...outcome }) },
    captureDisplay: async () => {},
    schedulePortRechecks: () => {},
    resolveProgram: (members, fallback) => members[0]?.program || fallback,
    trimRetention: () => {},
    supervisor: {
      queryForegroundJob: async () => queryResult,
      releaseForegroundJob: async (token, options) => { calls.release.push({ token, ...options }); return { ok: true } },
      terminateForegroundJob: async () => ({ ok: true, activeAfter: 0 }),
    },
  })
  backgroundJobs.set('bg-test-1', {
    id: 'bg-test-1', status: 'running', foregroundJobToken: 'fg-test', origin: 'foreground_leftover',
    pid: MEMBER.pid, processIdentity: MEMBER.processIdentity, processes: [{ pid: MEMBER.pid, processIdentity: MEMBER.processIdentity }],
  })
  return { backgroundJobs, calls, controller }
}

test('a supervisor query that got no answer is unknown, not a job with no processes', () => {
  assert.deepEqual(foregroundJobQueryResult(null), { exists: null, activeCount: 0, members: [], userMembers: [] })
  assert.equal(foregroundJobQueryResult({ exists: false }).exists, false)
  const answered = foregroundJobQueryResult({ exists: true, activeCount: 2, members: [MEMBER, { pid: 7, processIdentity: '9', program: 'conhost' }] })
  assert.equal(answered.exists, true)
  assert.deepEqual(answered.userMembers.map((row) => row.pid), [MEMBER.pid])
})

test('a left-running job keeps running and its processes live when the supervisor query has no answer', async () => {
  const { backgroundJobs, calls, controller } = leftoverHarness(foregroundJobQueryResult(null))
  await controller.refreshJobs()
  assert.deepEqual(calls.release, [])
  assert.deepEqual(calls.finalize, [])
  assert.equal(backgroundJobs.get('bg-test-1').status, 'running')
  assert.equal(backgroundJobs.get('bg-test-1').foregroundJobToken, 'fg-test')
})

test('quitting with Leave running never releases a job whose query had no answer', async () => {
  const { calls, controller } = leftoverHarness(foregroundJobQueryResult(null))
  await controller.syncForShutdown()
  assert.deepEqual(calls.release, [])
})

test('a left-running job whose processes all ended is released and finalized as exited', async () => {
  const { backgroundJobs, calls, controller } = leftoverHarness(foregroundJobQueryResult({ exists: true, activeCount: 0, members: [] }))
  await controller.refreshJobs()
  assert.deepEqual(calls.release, [{ token: 'fg-test', keepAlive: false }])
  assert.deepEqual(calls.finalize, [{ id: 'bg-test-1', status: 'exited', killReason: '' }])
  assert.equal(backgroundJobs.get('bg-test-1').foregroundJobToken, '')
})

test('after Leave running, a refresh while the app closes does not file the live job as exited', async () => {
  const answer = foregroundJobQueryResult({ exists: true, activeCount: 1, members: [MEMBER] })
  const { backgroundJobs, calls, controller } = leftoverHarness(answer)
  await controller.syncForShutdown()
  const job = backgroundJobs.get('bg-test-1')
  assert.equal(job.foregroundJobToken, '')
  assert.equal(job.status, 'running')
  // The supervisor has exited by now and answers "gone" to any token it is asked about.
  Object.assign(answer, foregroundJobQueryResult({ exists: false }))
  await controller.refreshJobs()
  assert.deepEqual(calls.finalize, [])
  assert.deepEqual(calls.release, [])
  assert.equal(job.status, 'running')
})

test('a stop that failed or got no answer keeps the job held for Leave running', async () => {
  const { foregroundJobTerminateResult } = await import('../../src/main/tools/windows-foreground-job-supervisor.mjs')
  assert.deepEqual(foregroundJobTerminateResult(null), { ok: false, activeAfter: 1, released: false })
  assert.deepEqual(foregroundJobTerminateResult({ ok: false, activeAfter: 2 }), { ok: false, activeAfter: 2, released: false })
  assert.equal(foregroundJobTerminateResult({ ok: true, activeAfter: 0 }).released, true)
  assert.equal(foregroundJobTerminateResult({ ok: false, activeAfter: 0 }).released, true)
})
