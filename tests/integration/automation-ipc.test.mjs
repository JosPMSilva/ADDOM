import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-automation-ipc-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath
const { getDb, closeDb } = await import('../../src/main/memory/db.mjs')
const store = await import('../../src/main/automations/automation-store.mjs')
const { registerAutomationHandlers } = await import('../../src/main/ipc-handlers/automations.mjs')

test.after(() => { closeDb(); fs.rmSync(userDataPath, { recursive: true, force: true }) })

const calls = []
const handlers = new Map()
registerAutomationHandlers({
  ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
  runner: { runNow: (id) => { calls.push(['runNow', id]); return { id: 'run' } }, stop: async (id) => { calls.push(['stop', id, Boolean(store.getAutomation(id))]) } },
  onChange: () => calls.push(['changed']),
})
const invoke = (channel, payload) => handlers.get(`v1:automations:${channel}`)({}, payload)
const value = { name: 'Links', prompt: 'Check the links.', projectId: 'p', providerId: 'openai', model: 'small', permissionMode: 'ask', stopAfterMinutes: 30, endsOn: '', schedule: { kind: 'interval', everyMinutes: 30 } }

test('the page saves only what passes the same checks, in a project that exists', async () => {
  getDb().prepare("INSERT INTO workspace_projects (id, path, created_at, last_opened_at, last_worked_at) VALUES ('p', 'C:/work/p', 1, 1, 1)").run()
  assert.deepEqual(await invoke('save', { value: { ...value, schedule: { kind: 'interval', everyMinutes: 1 } } }), { errors: [{ field: 'schedule', code: 'interval_too_short' }] })
  assert.deepEqual(await invoke('save', { value: { ...value, projectId: 'gone' } }), { errors: [{ field: 'project', code: 'project_missing' }] })
  assert.deepEqual(await invoke('save', { id: 'gone', value }), { errors: [{ field: '', code: 'automation_missing' }] })
  assert.deepEqual([(await invoke('list')).automations, calls], [[], []])

  const { automation } = await invoke('save', { value })
  assert.deepEqual(calls.splice(0), [['changed']])
  const { automation: edited } = await invoke('save', { id: automation.id, value: { ...value, schedule: { kind: 'interval', everyMinutes: 120 } } })
  assert.deepEqual([edited.id, edited.schedule.everyMinutes, edited.setBy], [automation.id, 120, 'user'])
  assert.equal((await invoke('list')).automations.length, 1)
})

test('deleting stops the run first', async () => {
  const [{ id }] = (await invoke('list')).automations
  assert.equal((await invoke('pause', { id })).automation.status, 'paused')
  assert.equal((await invoke('resume', { id })).automation.status, 'active')
  calls.length = 0
  assert.deepEqual(await invoke('delete', { id }), { ok: true })
  assert.deepEqual(calls, [['stop', id, true], ['changed']])
  assert.deepEqual(await invoke('delete', {}), { ok: false })
})
