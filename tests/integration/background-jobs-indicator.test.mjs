import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

// Started before any test swaps the window globals: the loader's own start must not see them.
before(() => ssrLoadRendererModule('/components/chat/background-jobs-poller.js'))
after(closeViteSsrLoader)

test('every jobs view shares one poll, which waits while the window is hidden and stops with the last view', async () => {
  const previousWindow = globalThis.window
  const previousDocument = globalThis.document
  const originalInterval = globalThis.setInterval
  const originalClearInterval = globalThis.clearInterval
  const timers = []
  const visibility = new Set()
  let calls = 0
  let cleared = 0
  globalThis.window = { addom: { processes: { listBackground: async () => {
    calls += 1
    return { jobs: [{ id: `bg-${calls}`, status: 'running' }] }
  } } } }
  globalThis.document = {
    visibilityState: 'visible',
    addEventListener: (type, fn) => { if (type === 'visibilitychange') visibility.add(fn) },
    removeEventListener: (type, fn) => { if (type === 'visibilitychange') visibility.delete(fn) },
  }
  globalThis.setInterval = (callback, ms) => { timers.push({ callback, ms }); return 42 }
  globalThis.clearInterval = (id) => { if (id === 42) cleared += 1 }
  const settle = () => new Promise((resolve) => setImmediate(resolve))
  try {
    const { subscribeBackgroundJobs } = await ssrLoadRendererModule('/components/chat/background-jobs-poller.js')
    const header = []
    const panel = []
    const offHeader = subscribeBackgroundJobs((next) => header.push(next))
    const offPanel = subscribeBackgroundJobs((next) => panel.push(next))
    await settle()
    assert.equal(calls, 1, 'two views, one read')
    assert.equal(timers.length, 1)
    assert.equal(timers[0].ms, 3000)
    assert.equal(header.at(-1).jobs[0].id, 'bg-1')
    assert.equal(panel.at(-1).jobs[0].id, 'bg-1')

    globalThis.document.visibilityState = 'hidden'
    timers[0].callback()
    await settle()
    assert.equal(calls, 1, 'a hidden window is not polled')
    globalThis.document.visibilityState = 'visible'
    for (const fn of visibility) fn()
    await settle()
    assert.equal(calls, 2, 'showing the window again reads at once')
    assert.equal(panel.at(-1).jobs[0].id, 'bg-2')

    offHeader()
    assert.equal(cleared, 0, 'the panel still listens')
    offPanel()
    assert.equal(cleared, 1)
    assert.equal(visibility.size, 0)

    // A view mounted while the window is hidden reads nothing until the window shows.
    globalThis.document.visibilityState = 'hidden'
    const offLate = subscribeBackgroundJobs(() => {})
    await settle()
    assert.equal(calls, 2, 'a view opened in a hidden window does not poll')
    globalThis.document.visibilityState = 'visible'
    for (const fn of visibility) fn()
    await settle()
    assert.equal(calls, 3)
    offLate()
  } finally {
    globalThis.window = previousWindow
    globalThis.document = previousDocument
    globalThis.setInterval = originalInterval
    globalThis.clearInterval = originalClearInterval
  }
})

test('a bridge that throws at once leaves the poll free for the next read', async () => {
  const previousWindow = globalThis.window
  let calls = 0
  globalThis.window = { addom: { processes: { listBackground: () => {
    calls += 1
    if (calls === 1) throw new Error('bridge not ready')
    return Promise.resolve({ jobs: [{ id: 'bg-late', status: 'running' }] })
  } } } }
  try {
    const { refreshBackgroundJobList } = await ssrLoadRendererModule('/components/chat/background-jobs-poller.js')
    const failed = await refreshBackgroundJobList()
    assert.equal(failed.error, 'bridge not ready')
    const next = await refreshBackgroundJobList()
    assert.equal(calls, 2, 'the second read reaches the bridge')
    assert.equal(next.jobs[0].id, 'bg-late')
  } finally {
    globalThis.window = previousWindow
  }
})

test('a poll that reads the same jobs tells no view', async () => {
  const previousWindow = globalThis.window
  let jobs = [{ id: 'bg-same', status: 'running' }]
  globalThis.window = { addom: { processes: { listBackground: async () => ({ jobs: jobs.map((job) => ({ ...job })) }) } } }
  try {
    const { refreshBackgroundJobList, subscribeBackgroundJobs } = await ssrLoadRendererModule('/components/chat/background-jobs-poller.js')
    const seen = []
    const off = subscribeBackgroundJobs((next) => seen.push(next))
    await refreshBackgroundJobList()
    const afterFirst = seen.length
    await refreshBackgroundJobList()
    await refreshBackgroundJobList()
    assert.equal(seen.length, afterFirst, 'unchanged reads publish nothing')
    jobs = [{ id: 'bg-same', status: 'exited' }]
    await refreshBackgroundJobList()
    assert.equal(seen.length, afterFirst + 1)
    assert.equal(seen.at(-1).jobs[0].status, 'exited')
    off()
  } finally {
    globalThis.window = previousWindow
  }
})
