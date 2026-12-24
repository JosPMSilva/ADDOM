import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-startup-notices-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath
globalThis.__ADDOM_TEST_ELECTRON__ = { ipcMain: { handle() {} } }

const { registerStartupNoticeHandlers } = await import('../../src/main/ipc-handlers/startup-notices.mjs')

test.after(() => {
  try { delete globalThis.__ADDOM_TEST_ELECTRON__ } catch { /* best-effort test cleanup */ }
  try { fs.rmSync(userDataPath, { recursive: true, force: true }) } catch { /* best-effort test cleanup */ }
})

test('a broken advanced.toml is reported once per app start and its file can be opened', async () => {
  const advancedTomlPath = path.join(userDataPath, 'advanced.toml')
  fs.writeFileSync(advancedTomlPath, ['[agents]', 'max_duraton_ms = 5'].join('\n'), 'utf8')
  const handlers = new Map()
  const opened = []
  registerStartupNoticeHandlers({
    ipcMainImpl: { handle: (channel, handler) => handlers.set(channel, handler) },
    shell: { openPath: async (filePath) => { opened.push(filePath); return '' } },
  })

  const notices = handlers.get('v1:startup-notices:take')()
  const ignored = notices.find((notice) => notice.kind === 'advanced_config_ignored')
  assert.equal(ignored?.source, 'advanced')
  assert.ok(ignored.errors.some((error) => error.path.includes('max_duraton_ms')))
  assert.deepEqual(handlers.get('v1:startup-notices:take')(), [])

  assert.deepEqual(await handlers.get('v1:startup-notices:open-file')({}, { source: 'advanced' }), { ok: true, error: '' })
  assert.deepEqual(opened, [advancedTomlPath])
  await assert.rejects(async () => handlers.get('v1:startup-notices:open-file')({}, { source: 'other' }), /Unknown settings file/)
  assert.throws(() => handlers.get('v1:startup-notices:accept-security')({}, { source: 'other' }), /Unknown settings file/)
})
