import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

function createIpcMainHandleMock() {
  const handlers = new Map()
  return {
    handle(channel, handler) {
      handlers.set(String(channel || ''), handler)
    },
    async invoke(channel, ...args) {
      const handler = handlers.get(String(channel || ''))
      if (!handler) throw new Error(`No handler for ${channel}`)
      return await handler(...args)
    },
  }
}

function installSettingsUpdateCapture() {
  const sent = []
  const browserWindow = globalThis.__ADDOM_TEST_ELECTRON__?.BrowserWindow
  const original = browserWindow?.getAllWindows
  if (!browserWindow || typeof original !== 'function') {
    throw new Error('BrowserWindow test double is not installed.')
  }
  browserWindow.getAllWindows = () => [{
    webContents: {
      isDestroyed: () => false,
      send: (channel, payload) => sent.push({ channel, payload }),
    },
  }]
  return {
    sent,
    restore() {
      browserWindow.getAllWindows = original
    },
  }
}

const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-settings-update-broadcast-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath
const settingsIpcMain = createIpcMainHandleMock()
globalThis.__ADDOM_TEST_ELECTRON__ = {
  ipcMain: settingsIpcMain,
  BrowserWindow: {
    getAllWindows: () => [],
  },
}

const settingsHandlersUrl = pathToFileURL(path.resolve('src/main/ipc-handlers/settings.mjs')).href
const settingsUrl = pathToFileURL(path.resolve('src/main/settings.mjs')).href

const { registerSettingsHandlers } = await import(settingsHandlersUrl)
const { getSettings } = await import(`${settingsUrl}?settings-broadcast=${Date.now()}-settings`)

test.after(() => {
  try { fs.rmSync(userDataPath, { recursive: true, force: true }) } catch { /* best-effort test cleanup */ }
  try { delete globalThis.__ADDOM_TEST_ELECTRON__ } catch { /* best-effort test cleanup */ }
})

test('saving roles through settings broadcasts the updated roles', async () => {
  const capture = installSettingsUpdateCapture()
  try {
    registerSettingsHandlers()
    const result = await settingsIpcMain.invoke('v1:moa-roles:set', {}, {
      moaRoles: [{
        id: 'tech-analyst',
        name: 'Tech Analyst',
        providerId: 'openai',
        model: 'gpt-5.4',
        systemPrompt: 'Analyze technical products.',
        canWriteFiles: true,
      }],
    })

    assert.equal(result.ok, true)
    assert.equal(result.moaRoles.find((role) => role.name === 'Tech Analyst')?.canWriteFiles, true)
    assert.equal(getSettings().moaRoles.some((role) => role.name === 'Tech Analyst'), true)
    assert.equal(capture.sent.length, 1)
    assert.equal(capture.sent[0].channel, 'v1:settings:updated')
    assert.deepEqual(capture.sent[0].payload.changedKeys, ['moaRoles'])
    assert.equal(
      capture.sent[0].payload.settings?.moaRoles?.some((role) => role.name === 'Tech Analyst'),
      true,
    )
  } finally {
    capture.restore()
  }
})
