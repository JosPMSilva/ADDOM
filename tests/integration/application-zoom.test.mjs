import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { EventEmitter } from 'node:events'

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-application-zoom-'))
process.env.ADDOM_USER_DATA_PATH = profile
const { getSettings, setSettingsPatch } = await import('../../src/main/settings.mjs')
const { sanitizeNormalSettingsPatch } = await import('../../src/main/ipc-handlers/settings.mjs')
const { DEFAULT_UI_ZOOM_FACTOR } = await import('../../src/common/ui/application-zoom.mjs')
test.after(() => fs.rmSync(profile, { recursive: true, force: true }))

test('a fresh profile starts at 100% zoom', () => {
  assert.equal(getSettings().uiZoomFactor, 1)
})

test('application zoom supports 200% through normal settings and survives persistence', async () => {
  const sanitized = sanitizeNormalSettingsPatch({ uiZoomFactor: 2 })
  assert.deepEqual(sanitized.rejectedKeys, [])
  await setSettingsPatch(sanitized.patch)
  assert.equal(getSettings().uiZoomFactor, 2)
  assert.equal(JSON.parse(fs.readFileSync(path.join(profile, 'settings.json'), 'utf8')).uiZoomFactor, 2)
  const freshSettings = await import(`../../src/main/settings.mjs?zoom-reload=${Date.now()}`)
  assert.equal(freshSettings.getSettings().uiZoomFactor, 2)
})

test('main zoom shortcuts serialize repeated keys, persist changes and reset on Ctrl+0', async () => {
  let zoomModule = {}
  try { zoomModule = await import('../../src/main/application-zoom.mjs') } catch (error) {
    if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error
  }
  assert.equal(typeof zoomModule.installApplicationZoom, 'function', 'main window installs zoom shortcuts')
  await setSettingsPatch({ uiZoomFactor: 2 })
  const contents = new EventEmitter()
  contents.factor = 1
  contents.setZoomFactor = (factor) => { contents.factor = factor }
  contents.isDestroyed = () => false
  const sent = []
  contents.send = (channel, payload) => sent.push({ channel, payload })
  zoomModule.installApplicationZoom(contents, { getSettings, setSettingsPatch })
  contents.emit('did-finish-load')
  assert.equal(contents.factor, 2)
  let prevented = 0
  const press = (key, modifiers = { control: true }) => contents.listeners('before-input-event')[0](
    { preventDefault: () => { prevented += 1 } }, { type: 'keyDown', key, ...modifiers })
  await Promise.all([press('='), press('+')])
  assert.equal(contents.factor, 2.2)
  assert.equal(getSettings().uiZoomFactor, 2.2)
  await press('-')
  assert.equal(contents.factor, 2.1)
  await press('0')
  assert.equal(contents.factor, 1)
  assert.equal(getSettings().uiZoomFactor, DEFAULT_UI_ZOOM_FACTOR)
  assert.equal(prevented, 4)
  assert.equal(sent.at(-1).channel, 'v1:settings:updated')
  assert.equal(sent.at(-1).payload.settings.uiZoomFactor, DEFAULT_UI_ZOOM_FACTOR)
  await press('=', { control: false })
  await press('=', { control: true, alt: true })
  assert.equal(contents.factor, DEFAULT_UI_ZOOM_FACTOR)
  assert.equal(prevented, 4)
  contents.emit('destroyed')
  assert.equal(contents.listenerCount('before-input-event'), 0)
})

// Electron's webPreferences.zoomFactor defaults to 1.0; the window opens at the saved zoom instead,
// so the first layout is the final one.
test('the main window opens at the saved zoom', async () => {
  const { savedApplicationZoomFactor } = await import('../../src/main/application-zoom.mjs')
  assert.equal(savedApplicationZoomFactor(() => ({ uiZoomFactor: 1.5 })), 1.5)
  assert.equal(savedApplicationZoomFactor(() => ({ uiZoomFactor: 1.1 })), 1.1)
  assert.equal(savedApplicationZoomFactor(() => ({})), 1)
  const source = fs.readFileSync(new URL('../../src/main/index.mjs', import.meta.url), 'utf8')
  assert.match(source, /zoomFactor:\s*savedApplicationZoomFactor\(\)/)
})
