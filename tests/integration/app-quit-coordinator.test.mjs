import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

import { createAppQuitCoordinator } from '../../src/main/app-quit-coordinator.mjs'
import { createChatRunRegistry } from '../../src/main/chat/chat-run-registry.mjs'

function deferred() {
  let resolve
  let reject
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, resolve, reject }
}

function flushTasks() {
  return new Promise((resolve) => setImmediate(resolve))
}

test('prevents the first quit, settles runs, closes resources, then quits once', async () => {
  const preparation = deferred()
  const calls = []
  const app = { quit: () => calls.push('quit') }
  const coordinator = createAppQuitCoordinator({
    app,
    prepareRuntime: async () => {
      calls.push('prepare')
      await preparation.promise
    },
    closeResources: async () => calls.push('close'),
    timeoutMs: 1000,
  })
  const event = { prevented: 0, preventDefault() { this.prevented += 1 } }

  coordinator.handleBeforeQuit(event)
  coordinator.handleBeforeQuit(event)
  await flushTasks()
  assert.equal(event.prevented, 2)
  assert.deepEqual(calls, ['prepare'])

  preparation.resolve()
  await coordinator.prepareForExit()
  await flushTasks()

  assert.deepEqual(calls, ['prepare', 'close', 'quit'])
  const finalEvent = { prevented: 0, preventDefault() { this.prevented += 1 } }
  coordinator.handleBeforeQuit(finalEvent)
  assert.equal(finalEvent.prevented, 0)
  assert.deepEqual(calls, ['prepare', 'close', 'quit'])
})

test('direct preparation is shared with profile reset and does not request quit', async () => {
  const calls = []
  const coordinator = createAppQuitCoordinator({
    app: { quit: () => calls.push('quit') },
    prepareRuntime: async () => calls.push('prepare'),
    closeResources: async () => calls.push('close'),
    timeoutMs: 1000,
  })

  await Promise.all([coordinator.prepareForExit(), coordinator.prepareForExit()])
  assert.deepEqual(calls, ['prepare', 'close'])
})

test('bounded preparation still closes resources and completes the quit sequence', async () => {
  const calls = []
  const coordinator = createAppQuitCoordinator({
    app: { quit: () => calls.push('quit') },
    prepareRuntime: () => new Promise(() => {}),
    closeResources: async () => calls.push('close'),
    timeoutMs: 5,
  })
  const event = { preventDefault() { calls.push('prevent') } }

  coordinator.handleBeforeQuit(event)
  await new Promise((resolve) => setTimeout(resolve, 20))

  assert.deepEqual(calls, ['prevent', 'close', 'quit'])
})

test('runtime preparation failure does not skip resource cleanup', async () => {
  const calls = []
  const coordinator = createAppQuitCoordinator({
    app: { quit: () => calls.push('quit') },
    prepareRuntime: async () => { throw new Error('settlement failed') },
    closeResources: async ({ preparationSettled }) => {
      assert.equal(preparationSettled, false)
      calls.push('close')
    },
    timeoutMs: 1000,
  })

  await assert.rejects(coordinator.prepareForExit(), /settlement failed/)
  assert.deepEqual(calls, ['close'])
})

test('cancelled editor consent leaves runtime and resources alive and allows another quit attempt', async () => {
  const calls = []; let allow = false
  const coordinator = createAppQuitCoordinator({ app: { quit: () => calls.push('quit') },
    authorizeExit: async () => allow, prepareRuntime: async () => calls.push('prepare'), closeResources: async () => calls.push('close'),
  })
  coordinator.handleBeforeQuit({ preventDefault() {} })
  await flushTasks()
  assert.deepEqual(calls, [])
  assert.equal(coordinator.isReadyToExit(), false)
  allow = true
  coordinator.handleBeforeQuit({ preventDefault() {} })
  await flushTasks()
  assert.deepEqual(calls, ['prepare', 'close', 'quit'])
})

test('a quit deadline leaves the database open for a writer that is still pending', async () => {
  const { default: Database } = await import('better-sqlite3')
  const db = new Database(':memory:')
  db.exec('CREATE TABLE final_result (text TEXT NOT NULL)')
  const gate = deferred()
  const persistence = gate.promise.then(() => db.prepare('INSERT INTO final_result VALUES (?)').run('completed result'))
  const settledFlags = []
  const coordinator = createAppQuitCoordinator({ app: { quit() {} }, timeoutMs: 5, prepareRuntime: () => persistence,
    // The app's closeRuntimeResources contract: close the database only once writers settled.
    closeResources: ({ preparationSettled }) => { settledFlags.push(preparationSettled); if (preparationSettled) db.close() } })
  try {
    assert.equal(await coordinator.prepareForExit(), true)
    assert.equal(coordinator.isReadyToExit(), true)
    assert.deepEqual(settledFlags, [false])
    gate.resolve(); await persistence
    assert.equal(db.prepare('SELECT text FROM final_result').get().text, 'completed result')
  } finally { gate.resolve(); if (db.open) db.close() }
})

test('a settled preparation tells closeResources it may close everything', async () => {
  const flags = []
  const coordinator = createAppQuitCoordinator({ app: { quit() {} }, prepareRuntime: async () => {},
    closeResources: async ({ preparationSettled }) => flags.push(preparationSettled) })
  await coordinator.prepareForExit()
  assert.deepEqual(flags, [true])
})

test('runtime owner timeouts and failures keep preparation unsettled', async () => {
  const modules = new Map([
    ['managed-agent-runtime-singleton.mjs', 'export async function shutdownManagedAgentRuntimeIfActive() {}'],
    ['command-tools-background.mjs', 'export async function persistBackgroundCommandsForShutdown() {}'],
  ])
  const hook = registerHooks({ resolve(specifier, context, next) {
    const fixture = modules.get(specifier.split('/').at(-1))
    return fixture ? { url: 'data:text/javascript,' + encodeURIComponent(fixture), shortCircuit: true } : next(specifier, context)
  } })
  try {
    const { prepareAppRuntimeShutdown } = await import('../../src/main/app-runtime-shutdown.mjs')
    const registry = createChatRunRegistry({ settleTimeoutMs: 5 })
    const run = registry.register({ loopKey: 'quit-timeout', abortController: new AbortController() })
    try {
      const flags = []
      const coordinator = createAppQuitCoordinator({ app: { quit() {} }, timeoutMs: 1000,
        prepareRuntime: () => prepareAppRuntimeShutdown(registry),
        closeResources: ({ preparationSettled }) => flags.push(preparationSettled) })
      await coordinator.prepareForExit()
      assert.equal(run.settled, false)
      assert.equal(run.abortController.signal.aborted, true)
      assert.deepEqual(flags, [false])
    } finally { registry.settle(run.loopKey, run) }

    for (const [result, expected] of [[{ ok: false }, false], [{ timedOut: 1 }, false], [{ ok: true, timedOut: 0 }, true]]) {
      const flags = []
      const coordinator = createAppQuitCoordinator({ app: { quit() {} },
        prepareRuntime: () => prepareAppRuntimeShutdown({ interruptAndWait: async () => result }),
        closeResources: ({ preparationSettled }) => flags.push(preparationSettled) })
      await coordinator.prepareForExit()
      assert.deepEqual(flags, [expected])
    }
    const flags = []
    const coordinator = createAppQuitCoordinator({ app: { quit() {} },
      prepareRuntime: () => prepareAppRuntimeShutdown({ interruptAndWait: async () => { throw new Error('owner failed') } }),
      closeResources: ({ preparationSettled }) => flags.push(preparationSettled) })
    await coordinator.prepareForExit()
    assert.deepEqual(flags, [false])
  } finally { hook.deregister() }
})
