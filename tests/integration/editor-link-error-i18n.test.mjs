import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { registerFileHandlers } from '../../src/main/ipc-handlers/file.mjs'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

after(closeViteSsrLoader)

test('editor IPC identifies a rejected external link without relying on its English message', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-editor-link-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const project = path.join(root, 'project'), outside = path.join(root, 'outside')
  fs.mkdirSync(project); fs.mkdirSync(outside)
  fs.writeFileSync(path.join(outside, 'canary.txt'), 'must remain outside')
  fs.symlinkSync(outside, path.join(project, 'linked-out'), process.platform === 'win32' ? 'junction' : 'dir')
  const handlers = new Map()
  registerFileHandlers({ ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) }, listProjectsImpl: () => [{ path: project }] })
  const invoke = (filePath) => handlers.get('v1:file:readFile')({}, { project, filePath })
  const linked = await invoke('linked-out/canary.txt')
  assert.equal(linked.ok, false)
  assert.equal(linked.reason, 'file_link_outside_project')
  assert.equal(linked.content, undefined)
  assert.equal((await invoke('../outside/canary.txt')).reason, 'file_outside_project')
  assert.equal(fs.readFileSync(path.join(outside, 'canary.txt'), 'utf8'), 'must remain outside')
})

test('the error pane translates the link error in Portuguese and reacts to locale changes', async () => {
  const { ErrorPane } = await ssrLoadRendererModule('/components/editor/EditorFileTree.jsx')
  const { syncRendererUiLocale } = await ssrLoadRendererModule('/i18n/init.mjs')
  const { default: settings } = await ssrLoadRendererModule('/store/useSettingsStore.js')
  try {
    settings.setState({ uiLocale: 'pt-BR' }); await syncRendererUiLocale('pt-BR')
    const html = renderToStaticMarkup(React.createElement(ErrorPane, {
      reason: 'file_link_outside_project', message: 'Raw English diagnostics', filePath: 'linked-out/canary.txt',
    }))
    assert.match(html, /fora do projeto/)
    assert.doesNotMatch(html, /Raw English diagnostics/)
    settings.setState({ uiLocale: 'en' }); await syncRendererUiLocale('en')
    const english = renderToStaticMarkup(React.createElement(ErrorPane, { reason: 'file_link_outside_project', message: 'Raw diagnostics' }))
    assert.match(english, /outside the project/)
  } finally { settings.setState({ uiLocale: 'en' }); await syncRendererUiLocale('en') }
})
