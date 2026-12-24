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

const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-moa-hardening-settings-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath

const settingsUrl = pathToFileURL(path.resolve('src/main/settings.mjs')).href
const pipelinesUrl = pathToFileURL(path.resolve('src/main/ipc-handlers/pipelines.mjs')).href
const advancedTomlPath = path.join(userDataPath, 'advanced.toml')

const {
  getSettings,
  setSettingsPatch,
} = await import(`${settingsUrl}?moa-hardening=${Date.now()}-settings`)

const {
  registerPipelineHandlers,
} = await import(`${pipelinesUrl}?moa-hardening=${Date.now()}-pipelines`)

test.after(() => {
  try { fs.rmSync(userDataPath, { recursive: true, force: true }) } catch { /* best-effort test cleanup */ }
})

function makeCustomPipeline(id = 'custom-pipeline-1') {
  return {
    id,
    name: 'Custom Review Pipeline',
    description: 'Saved custom pipeline for regression coverage.',
    steps: [
      {
        stepId: 'review',
        roleId: 'role_security',
        instruction: 'Review the code.',
        expected_output_format: 'Findings',
      },
    ],
  }
}

function enableAdvancedCustomPipelines() {
  fs.writeFileSync(advancedTomlPath, '[agents]\ncustom_pipelines_enabled = true\n', 'utf8')
}

test('customPipelines are shadowed from production settings by default', async () => {
  const pipeline = makeCustomPipeline('persisted-custom')

  const next = await setSettingsPatch({
    customPipelines: [pipeline],
  })

  assert.equal(Array.isArray(next.customPipelines), true)
  assert.equal(next.customPipelines.length, 0)

  const reloaded = getSettings()
  assert.equal(reloaded.customPipelines.length, 0)

  if (fs.existsSync(path.join(userDataPath, 'settings.json'))) {
    const onDisk = JSON.parse(fs.readFileSync(path.join(userDataPath, 'settings.json'), 'utf8'))
    assert.equal(Array.isArray(onDisk.customPipelines), true)
    assert.equal(onDisk.customPipelines.length, 0)
  }
})

test('the workflow list includes custom workflows only when advanced config enables them', async () => {
  const ipcMain = createIpcMainHandleMock()
  registerPipelineHandlers(ipcMain)
  fs.rmSync(advancedTomlPath, { force: true })
  await setSettingsPatch({ customPipelines: [makeCustomPipeline('custom-list')] })
  const hidden = await ipcMain.invoke('v1:pipeline:list', {})
  assert.equal(hidden.pipelines.some((p) => p.id === 'custom-list'), false)

  enableAdvancedCustomPipelines()
  await setSettingsPatch({ customPipelines: [makeCustomPipeline('custom-list')] })
  const shown = await ipcMain.invoke('v1:pipeline:list', {})
  const custom = shown.pipelines.find((p) => p.id === 'custom-list')
  assert.equal(custom?.source, 'custom')
})
