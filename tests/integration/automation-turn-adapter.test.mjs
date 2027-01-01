import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'

const electron = 'data:text/javascript,' + encodeURIComponent('export const ipcMain = {}; export default { ipcMain };')
const hooks = registerHooks({ resolve: (specifier, context, next) => (specifier === 'electron' ? { url: electron, shortCircuit: true } : next(specifier, context)) })
const { createAutomationTurnAdapter } = await import('../../src/main/automations/automation-turn-adapter.mjs')
hooks.deregister()

function openAdapter(runs) {
  const stopped = []
  const adapter = createAutomationTurnAdapter({
    getMainWindow: () => null,
    runRegistry: { list: ({ threadId }) => runs.filter((run) => run.threadId === threadId) },
    backgroundJobs: { stopAll: async ({ threadId }) => { stopped.push(`commands ${threadId}`); return { ok: true } } },
    terminalSessionManager: { closeSessionsForThread: (threadId) => stopped.push(`terminals ${threadId}`) },
  })
  return { adapter, stopped }
}

test('the end of a run stops the commands and terminals of its chat, even when its turn will not stop', async () => {
  const { adapter, stopped } = openAdapter([{ threadId: 'chat', turnId: 'run' }])
  assert.equal((await adapter.settle('chat', 'run')).ok, true)
  assert.deepEqual(stopped, ['commands chat', 'terminals chat'])
})

test('a message the user already sent in that chat keeps working', async () => {
  const { adapter, stopped } = openAdapter([{ threadId: 'chat', turnId: 'user' }])
  assert.equal((await adapter.settle('chat', 'run')).ok, true)
  assert.deepEqual(stopped, [])
})

test('nothing starts without a window', () => {
  assert.equal(openAdapter([]).adapter.ready(), false)
})
