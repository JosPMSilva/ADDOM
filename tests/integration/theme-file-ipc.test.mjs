import test from 'node:test'
import assert from 'node:assert/strict'

import { registerThemeFileHandlers } from '../../src/main/ipc-handlers/theme-file-handlers.mjs'

function createHarness({ saveResult, openResult, files = {}, failWrite = false, failRead = false } = {}) {
  const handlers = new Map()
  const written = {}
  const patches = []
  const broadcasts = []
  const dialogs = []
  let settings = { appearance: { mode: 'dark', accent: 'teal' }, backgroundTone: { tone: 'ash', lightTone: 'paper' } }
  registerThemeFileHandlers({
    ipcMainImpl: { handle: (channel, fn) => handlers.set(channel, fn), removeHandler: () => {} },
    dialogImpl: {
      showSaveDialog: async (options) => { dialogs.push(options); return saveResult },
      showOpenDialog: async (options) => { dialogs.push(options); return openResult },
    },
    fsImpl: {
      writeFileSync: (filePath, text) => {
        if (failWrite) throw new Error('EACCES')
        written[filePath] = text
      },
      statSync: (filePath) => {
        if (failRead) throw new Error('ENOENT')
        return { size: String(files[filePath] || '').length }
      },
      readFileSync: (filePath) => files[filePath],
    },
    getSettingsImpl: () => settings,
    setSettingsPatchImpl: async (patch) => {
      patches.push(patch)
      settings = { ...settings, appearance: { ...settings.appearance, ...patch.appearance } }
      return settings
    },
    applyNativeAppearance: () => {},
    broadcast: (payload) => broadcasts.push(payload),
  })
  const invoke = (channel, payload) => handlers.get(`v1:${channel}`)({ sender: null }, payload)
  return { invoke, written, patches, broadcasts, dialogs }
}

test('export writes a theme file from current settings', async () => {
  const harness = createHarness({ saveResult: { canceled: false, filePath: 'studio.json' } })
  const result = await harness.invoke('settings:export-theme', { name: 'Studio' })
  assert.deepEqual(result, { ok: true, filePath: 'studio.json' })
  const file = JSON.parse(harness.written['studio.json'])
  assert.equal(file.theme.accent, 'teal')
  assert.equal(file.theme.backgroundTone.tone, 'ash')
})

test('import validates, applies through settings and keeps the mode', async () => {
  const theme = JSON.stringify({ format: 'addom-theme', version: 2, name: 'Iris', theme: { mode: 'light', accent: 'iris' } })
  const harness = createHarness({ openResult: { canceled: false, filePaths: ['iris.json'] }, files: { 'iris.json': theme } })
  const result = await harness.invoke('settings:import-theme')
  assert.equal(result.ok, true)
  assert.equal(result.settings.appearance.mode, 'dark')
  assert.equal(result.settings.appearance.accent, 'iris')
  // Omitted fields arrive as defaults, so the import replaces the whole look.
  assert.equal(harness.patches[0].appearance.contrast, 'standard')
  assert.deepEqual(harness.patches[0].backgroundTone, { tone: 'slate', lightTone: 'paper' })
  assert.equal(harness.broadcasts.length, 1)

  const bad = createHarness({ openResult: { canceled: false, filePaths: ['bad.json'] }, files: { 'bad.json': '{nope' } })
  assert.deepEqual(await bad.invoke('settings:import-theme'), { ok: false, error: 'invalid_json' })
  assert.equal(bad.patches.length, 0)

  const cancelled = createHarness({ openResult: { canceled: true, filePaths: [] } })
  assert.deepEqual(await cancelled.invoke('settings:import-theme'), { ok: false, cancelled: true })
})

test('dialog titles come localized from the renderer, with a safe fallback', async () => {
  const harness = createHarness({ saveResult: { canceled: true }, openResult: { canceled: true, filePaths: [] } })
  await harness.invoke('settings:export-theme', { name: 'x', title: 'Exportar tema do ADDOM' })
  await harness.invoke('settings:import-theme', { title: 'Importar\ntema' })
  await harness.invoke('settings:import-theme')
  assert.deepEqual(harness.dialogs.map((options) => options.title), [
    'Exportar tema do ADDOM',
    'Importar tema',
    'Import ADDOM theme',
  ])
})

test('file system errors become clear results instead of thrown errors', async () => {
  const write = createHarness({ saveResult: { canceled: false, filePath: 'locked.json' }, failWrite: true })
  assert.deepEqual(await write.invoke('settings:export-theme', {}), { ok: false, error: 'write_failed' })
  const read = createHarness({ openResult: { canceled: false, filePaths: ['gone.json'] }, failRead: true })
  assert.deepEqual(await read.invoke('settings:import-theme', {}), { ok: false, error: 'read_failed' })
  assert.equal(read.patches.length, 0)
})
