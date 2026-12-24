import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

const require = createRequire(import.meta.url)
const { createDialogApi } = require('../../src/preload/preload-misc-apis.cjs')
let useAssets, settings
const previousWindow = globalThis.window

before(async () => {
  // Locales load on demand; this graph's copy of the registry needs them before translating.
  const i18n = await ssrLoadRendererModule('/i18n/index.mjs')
  await Promise.all(i18n.RENDERER_I18N_LOCALES.map(i18n.loadRendererLocaleResources))
  useAssets = (await ssrLoadRendererModule('/components/settings/use-settings-openai-assets-mcp.mjs')).default
  settings = (await ssrLoadRendererModule('/store/useSettingsStore.js')).default
})
after(async () => {
  if (previousWindow === undefined) delete globalThis.window
  else globalThis.window = previousWindow
  await closeViteSsrLoader()
})

function createFlow({ projectId = 'project-1', api = {}, locale = 'pt-BR', confirm = true, files = [], refresh } = {}) {
  const alerts = [], confirmations = [], dialogs = []
  globalThis.window = { addom: {
    openaiAssets: api,
    dialog: { openFiles: async (options) => { dialogs.push(options); return files } },
  } }
  const state = {
    uiLocale: locale,
    openAIProjectAssets: { files: [{ id: 'asset-1' }] },
    refreshOpenAIProjectAssets: refresh || (async () => {}),
  }
  Object.assign(settings.getInitialState(), state)
  settings.setState(state)
  let handlers
  function Probe() {
    handlers = useAssets({
      activeProjectId: projectId,
      showSettingsAlert: async (...args) => { alerts.push(args) },
      requestAppConfirm: async (options) => { confirmations.push(options); return confirm },
    })
    return null
  }
  renderToStaticMarkup(React.createElement(Probe))
  return { handlers, alerts, confirmations, dialogs }
}

test('project knowledge warnings and upload picker use the active interface language', async () => {
  const noProject = createFlow({ projectId: '' })
  await noProject.handlers.handleRefreshOpenAIProjectAssets()
  assert.deepEqual(noProject.alerts[0], ['Projeto necessário', 'Nenhum projeto ativo selecionado', 'warning'])
  const missingApi = createFlow()
  await missingApi.handlers.handleEnsureOpenAIProjectVectorStore()
  assert.equal(missingApi.alerts[0][0], 'Conhecimento do projeto indisponível')
  const upload = createFlow({ api: { uploadFiles: async () => {} } })
  await upload.handlers.handleUploadOpenAIFiles()
  assert.deepEqual(upload.dialogs, [{ title: 'Enviar arquivos' }])
  assert.deepEqual(upload.alerts, [])
})

test('all project knowledge failures translate the summary and retain provider error details', async () => {
  const fail = async () => { throw new Error('provider-detail-123') }
  const api = Object.fromEntries(['ensureProjectVectorStore', 'uploadFiles', 'attachFilesToProjectVectorStore', 'removeProjectAsset', 'deleteProjectVectorStore'].map((key) => [key, fail]))
  for (const name of ['handleRefreshOpenAIProjectAssets', 'handleEnsureOpenAIProjectVectorStore', 'handleUploadOpenAIFiles', 'handleAttachOpenAIProjectFiles', 'handleRemoveOpenAIProjectAsset', 'handleDeleteOpenAIProjectVectorStore']) {
    const flow = createFlow({ api, files: ['/fixture.txt'], refresh: fail })
    await flow.handlers[name]('asset-1')
    assert.equal(flow.alerts.length, 1, name)
    assert.equal(flow.alerts[0][0], 'Falha no conhecimento do projeto', name)
    assert.match(flow.alerts[0][1], /provider-detail-123/, name)
    assert.doesNotMatch(flow.alerts[0][1], /Failed to|\{\{error\}\}/, name)
    assert.equal(flow.alerts[0][2], 'danger', name)
  }
})

test('localized removal and reset confirmations preserve cancellation', async () => {
  let writes = 0
  const api = { removeProjectAsset: async () => { writes++ }, deleteProjectVectorStore: async () => { writes++ } }
  const flow = createFlow({ api, confirm: false })
  await flow.handlers.handleRemoveOpenAIProjectAsset('asset-1')
  await flow.handlers.handleDeleteOpenAIProjectVectorStore()
  assert.equal(writes, 0)
  assert.equal(flow.confirmations[0].title, 'Remover arquivo do conhecimento do projeto')
  assert.equal(flow.confirmations[0].confirmLabel, 'Excluir arquivo')
  assert.equal(flow.confirmations[1].title, 'Redefinir conhecimento do projeto')
  for (const dialog of flow.confirmations) {
    assert.equal(dialog.cancelLabel, 'Cancelar')
    assert.equal(dialog.tone, 'danger')
    assert.match(dialog.message, /\n\n/)
    assert.doesNotMatch(dialog.message, /Delete this|Reset Project|Uploaded files/)
  }
})

test('file picker preload forwards a bounded localized title', async () => {
  const calls = []
  const api = createDialogApi({ invokeVersioned: async (...args) => { calls.push(args); return [] } })
  await api.openFiles({ title: '  Enviar arquivos  ' })
  await api.openFiles({ title: 'a'.repeat(150) })
  await api.openFiles()
  assert.deepEqual(calls, [
    ['dialog:openFiles', { title: 'Enviar arquivos' }],
    ['dialog:openFiles', { title: 'a'.repeat(120) }],
    ['dialog:openFiles', { title: '' }],
  ])
})

test('native file picker uses the localized title while preserving selection and cancellation', async () => {
  const source = fs.readFileSync('src/main/main-ipc-registration.mjs', 'utf8')
  const start = source.indexOf("  handleVersioned(ipcMain, 'dialog:openFiles'")
  const end = source.indexOf('\n  // Open a path', start)
  assert.ok(start > 0 && end > start)
  let handler, options, result = { canceled: false, filePaths: ['/fixture.txt'] }
  const dialog = { showOpenDialog: async (_window, value) => { options = value; return result } }
  // Evaluate only the registered dialog callback, with a mocked native dialog.
  new Function('handleVersioned', 'ipcMain', 'dialog', 'getMainWindow', source.slice(start, end))(
    (_ipc, _channel, value) => { handler = value }, {}, dialog, () => null,
  )
  assert.deepEqual(await handler({}, { title: '  Enviar arquivos  ' }), ['/fixture.txt'])
  assert.deepEqual(options, { properties: ['openFile', 'multiSelections'], title: 'Enviar arquivos' })
  await handler({}, { title: 'a'.repeat(150) })
  assert.equal(options.title.length, 120)
  result = { canceled: true, filePaths: ['/ignored.txt'] }
  assert.deepEqual(await handler({}), [])
  assert.equal(options.title, 'Select Files')
})
