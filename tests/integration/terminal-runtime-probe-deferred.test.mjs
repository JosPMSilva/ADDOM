import test from 'node:test'
import assert from 'node:assert/strict'
import useTerminalStore from '../../src/renderer/store/useTerminalStore.js'

const previousWindow = global.window
test.after(() => { global.window = previousWindow })

test('with no shell running, hydration skips the runtime probe until Terminal is used', async () => {
  let probes = 0
  global.window = { addom: { terminal: {
    getRuntimeHealth: async () => { probes += 1; return { status: 'supported', platform: process.platform } },
    listSessions: async () => ({ ok: true, sessions: [] }),
    listArchivedSessions: async () => ({ ok: true, archives: [] }),
  } } }
  await useTerminalStore.getState().hydratePanel({ projectFolder: process.cwd(), permissionMode: 'ask' })
  assert.equal(probes, 0)
  assert.equal(useTerminalStore.getState().runtimeHealth.status, 'deferred')
  assert.equal(await useTerminalStore.getState().whenPanelHydrated(), true)

  assert.equal(await useTerminalStore.getState().ensureRuntimeProbed(), true)
  assert.equal(probes, 1)
  assert.equal(useTerminalStore.getState().runtimeHealth.status, 'supported')
  await useTerminalStore.getState().ensureRuntimeProbed()
  assert.equal(probes, 1)
})

test('a running shell still probes at hydration, so it is offered again after a reload', async () => {
  let probes = 0
  const session = { id: 'term_live_1', threadId: 'thread-1', cwd: process.cwd(), status: 'running', projectFolder: process.cwd() }
  global.window = { addom: { terminal: {
    getRuntimeHealth: async () => { probes += 1; return { status: 'supported', platform: process.platform } },
    listSessions: async () => ({ ok: true, sessions: [session] }),
    listArchivedSessions: async () => ({ ok: true, archives: [] }),
    subscribe: async () => () => {},
    attachSession: async () => ({ ok: true, session }),
  } } }
  await useTerminalStore.getState().hydratePanel({ projectFolder: process.cwd(), permissionMode: 'plan' })
  assert.equal(probes, 1)
  assert.equal(useTerminalStore.getState().runtimeHealth.status, 'supported')
})

test('a hydration that replaces one waiting for the probe still ends with an answer', async () => {
  global.window = { addom: { terminal: {
    getRuntimeHealth: async () => {
      await new Promise((resolve) => setTimeout(resolve, 50))
      return { status: 'supported', platform: process.platform }
    },
    listSessions: async () => ({ ok: true, sessions: [] }),
    listArchivedSessions: async () => ({ ok: true, archives: [] }),
  } } }
  const store = useTerminalStore.getState()
  store.resetState()
  await store.hydratePanel({ projectFolder: process.cwd(), permissionMode: 'ask' })
  const probed = store.ensureRuntimeProbed()
  await new Promise((resolve) => setTimeout(resolve, 10))
  await store.hydratePanel({ projectFolder: process.cwd(), permissionMode: 'autonomy' })
  await probed
  assert.equal(useTerminalStore.getState().runtimeHealth.status, 'supported')
})
