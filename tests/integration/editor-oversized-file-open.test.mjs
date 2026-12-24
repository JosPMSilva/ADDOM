import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { registerFileHandlers } from '../../src/main/ipc-handlers/file.mjs'
import { ssrLoadRendererModule, closeViteSsrLoader } from '../helpers/vite-ssr-loader.mjs'
after(closeViteSsrLoader)

test('oversized editor files have a neutral explanation and an external-open action', async () => {
  const Pane = (await ssrLoadRendererModule('/components/editor/EditorOversizedFilePane.jsx')).default
  const html = renderToStaticMarkup(React.createElement(Pane, { projectFolder: 'project', filePath: 'large.json' }))
  assert.match(html, /editor-oversized-file/)
  assert.match(html, /Open in system application/)
  assert.match(html, /large.json/)
  assert.doesNotMatch(html, /text-danger-soft/)
  const view = fs.readFileSync(
    new URL('../../src/renderer/components/editor/EditorPanelView.jsx', import.meta.url),
    'utf8',
  )
  assert.match(view, /tab\.errorReason === 'file_too_large'/)
  assert.match(view, /EditorOversizedFilePane/)
})

test('external open stays in a registered project and refuses executable files', async (t) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-large-file-'))
  t.after(() => fs.rmSync(base, { recursive: true, force: true }))
  const project = path.join(base, 'project')
  fs.mkdirSync(project)
  fs.writeFileSync(path.join(project, 'large.json'), 'x'.repeat(2_097_153))
  fs.writeFileSync(path.join(project, 'script.ps1'), 'x')
  fs.writeFileSync(path.join(base, 'outside.txt'), 'x')
  const handlers = new Map(),
    opened = []
  registerFileHandlers({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    listProjectsImpl: () => [{ path: project }],
    openPathImpl: async (filePath) => {
      opened.push(filePath)
      return ''
    },
  })
  const invoke = (channel, filePath, root = project) =>
    handlers.get(`v1:file:${channel}`)({}, { project: root, filePath })
  assert.equal((await invoke('readFile', 'large.json')).reason, 'file_too_large')
  assert.equal((await invoke('readFile', 'missing.txt')).reason, 'file_not_found')
  const attachment = await invoke('readAttachment', 'large.json')
  assert.equal(attachment.ok, true)
  assert.equal(Buffer.from(attachment.base64, 'base64').length, 2_097_153)
  assert.equal((await invoke('readAttachment', '../outside.txt')).ok, false)
  const huge = fs.openSync(path.join(project, 'huge.json'), 'w')
  fs.ftruncateSync(huge, 20 * 1024 * 1024 + 1)
  fs.closeSync(huge)
  assert.equal((await invoke('readAttachment', 'huge.json')).error, 'attachment_too_large')
  assert.deepEqual(await invoke('openExternal', 'large.json'), { ok: true })
  assert.equal(opened[0], path.join(project, 'large.json'))
  assert.equal((await invoke('openExternal', 'script.ps1')).error, 'document_type_required')
  assert.equal((await invoke('openExternal', '../outside.txt')).ok, false)
  assert.equal((await invoke('openExternal', 'outside.txt', base)).error, 'project_not_registered')
  assert.equal(opened.length, 1)
})

test('external editor opening allows document types and rejects unlisted launchable or unknown types', async (t) => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-document-open-'))
  t.after(() => fs.rmSync(project, { recursive: true, force: true }))
  const handlers = new Map(), opened = []
  registerFileHandlers({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    listProjectsImpl: () => [{ path: project }],
    openPathImpl: async (filePath) => { opened.push(filePath); return '' },
  })
  const open = handlers.get('v1:file:openExternal')
  for (const extension of ['.py', '.pyw', '.jar', '.msc', '.scf', '.chm', '.appref-ms',
    '.settingcontent-ms', '.wsc', '.application', '.diagcab', '.iso', '.vhd', '.exe', '.svg', '.html', '.unknown', '']) {
    const filePath = `large${extension}`
    const fd = fs.openSync(path.join(project, filePath), 'w')
    fs.ftruncateSync(fd, 2_097_153)
    fs.closeSync(fd)
    assert.equal((await open({}, { project, filePath })).error, 'document_type_required', extension)
  }
  assert.equal(opened.length, 0)
  for (const extension of ['.txt', '.log', '.csv', '.json', '.md', '.png', '.jpg', '.pdf', '.TXT']) {
    const filePath = `document${extension}`
    fs.writeFileSync(path.join(project, filePath), 'document')
    assert.deepEqual(await open({}, { project, filePath }), { ok: true }, extension)
  }
  assert.equal(opened.length, 9)
  try {
    fs.symlinkSync(path.join(project, 'large.py'), path.join(project, 'linked.txt'), 'file')
  } catch (error) {
    if (error.code !== 'EPERM') throw error
    t.diagnostic('File symlink creation unavailable; real-path guard remains covered by source and project-boundary tests.')
    return
  }
  assert.equal((await open({}, { project, filePath: 'linked.txt' })).error, 'document_type_required')
  assert.equal(opened.length, 9)
})
