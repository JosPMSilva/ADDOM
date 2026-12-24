import test, { after, afterEach, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-editor-binary-userdata-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath

const { classifyTextFileBuffer } = await import('../../src/main/ipc-handlers/file-text-codec.mjs')
const { registerFileHandlers } = await import('../../src/main/ipc-handlers/file.mjs')
const { default: useEditorStore } = await import('../../src/renderer/store/useEditorStore.js')
const { default: useAppStore } = await import('../../src/renderer/store/useAppStore.js')
const { ssrLoadRendererModule, closeViteSsrLoader } = await import('../helpers/vite-ssr-loader.mjs')

after(async () => {
  await closeViteSsrLoader()
  try { (await import('../../src/main/memory/db.mjs')).closeDb() } catch { /* native DB may be unavailable */ }
  fs.rmSync(userDataPath, { recursive: true, force: true })
})

const CP1252_TEXT = Buffer.from('Ol\xe1, a\xe7\xe3o e cora\xe7\xe3o\r\n', 'latin1')
const revision = (bytes) => 'sha256:' + createHash('sha256').update(bytes).digest('hex')

function fileHandlers(t, files = {}) {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-editor-binary-'))
  t.after(() => fs.rmSync(project, { recursive: true, force: true }))
  for (const [filePath, bytes] of Object.entries(files)) fs.writeFileSync(path.join(project, filePath), bytes)
  const handlers = new Map()
  registerFileHandlers({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    listProjectsImpl: () => [{ path: project }],
  })
  const invoke = (channel, payload) => handlers.get(`v1:file:${channel}`)({}, { project, ...payload })
  return { project, invoke }
}

test('text classification rejects NUL bytes, invalid UTF-8 and legacy encodings without heuristics on content', () => {
  assert.equal(classifyTextFileBuffer(Buffer.from([0x61, 0x00, 0x62, 0x0a])).ok, false)
  assert.equal(classifyTextFileBuffer(Buffer.from([0x61, 0xff, 0xfe, 0x80, 0x0a, 0x62])).ok, false)
  assert.equal(classifyTextFileBuffer(Buffer.from([0x61, 0xe2, 0x82])).ok, false, 'truncated multibyte sequence')
  assert.equal(classifyTextFileBuffer(CP1252_TEXT).ok, false, 'Windows-1252 accents are not UTF-8')
  const multibyte = classifyTextFileBuffer(Buffer.from('Olá, ação, 東京 😀\n'))
  assert.deepEqual([multibyte.ok, multibyte.encoding, multibyte.content], [true, 'utf8', 'Olá, ação, 東京 😀\n'])
  assert.deepEqual(classifyTextFileBuffer(Buffer.alloc(0)), { ok: true, encoding: 'utf8', content: '' })
  const bom = classifyTextFileBuffer(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('café\n')]))
  assert.deepEqual([bom.ok, bom.encoding, bom.content], [true, 'utf8-bom', 'café\n'])
  const utf16 = classifyTextFileBuffer(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('Olá\r\n', 'utf16le')]))
  assert.deepEqual([utf16.ok, utf16.encoding, utf16.content], [true, 'utf16le', 'Olá\r\n'])
  assert.equal(classifyTextFileBuffer(Buffer.from([0xff, 0xfe, 0x61, 0x00, 0x62])).ok, false, 'odd UTF-16 length')
  assert.equal(classifyTextFileBuffer(Buffer.from([0xff, 0xfe, 0x00, 0xd8, 0x61, 0x00])).ok, false, 'unpaired surrogate')
  assert.equal(classifyTextFileBuffer(Buffer.from('abc\r\n', 'utf16le')).ok, false, 'UTF-16 needs a byte-order mark')
  assert.equal(classifyTextFileBuffer(Buffer.from([0, 0, 0, 0, 0x50, 0x4b, 0, 0, 1, 2])).ok, false)
})

test('the editor read refuses binary and non-UTF-8 files and keeps text files editable', async (t) => {
  const random = Buffer.alloc(4096)
  for (let i = 0; i < random.length; i += 1) random[i] = (i * 197 + 13) % 256
  const { invoke } = fileHandlers(t, { 'b16bin.dat': random, 'legacy.txt': CP1252_TEXT, 'ok.txt': 'Olá\r\n', 'empty.txt': '' })
  for (const filePath of ['b16bin.dat', 'legacy.txt']) {
    const result = await invoke('readFile', { filePath })
    assert.equal(result.ok, false, filePath)
    assert.equal(result.reason, 'file_not_text', filePath)
    assert.equal(result.content, undefined, filePath)
  }
  assert.equal((await invoke('readFile', { filePath: 'ok.txt' })).content, 'Olá\r\n')
  assert.equal((await invoke('readFile', { filePath: 'empty.txt' })).ok, true)
})

test('the main save refuses to overwrite bytes that are not text, even with a current revision', async (t) => {
  const { project, invoke } = fileHandlers(t, { 'legacy.txt': CP1252_TEXT, 'data.bin': Buffer.from([1, 0, 2, 0xff]) })
  for (const [filePath, bytes] of [['legacy.txt', CP1252_TEXT], ['data.bin', Buffer.from([1, 0, 2, 0xff])]]) {
    const result = await invoke('saveFile', { filePath, content: 'replacement\n', encoding: 'utf8', expectedDiskRevision: revision(bytes) })
    assert.equal(result.ok, false)
    assert.equal(result.reason, 'file_not_text')
    assert.match(result.error, /not valid UTF-8 text, so it was not overwritten/)
    assert.deepEqual(fs.readFileSync(path.join(project, filePath)), bytes)
  }
})

test('a normal text edit and save stays byte-exact and keeps CRLF line endings', async (t) => {
  let dbAvailable = true
  try { await import('../../src/main/memory/db.mjs').then((db) => db.getDb?.()) } catch { dbAvailable = false }
  if (!dbAvailable) return t.skip('better-sqlite3 native binding is unavailable for this Node runtime')
  const original = Buffer.from('Olá\r\nsegunda linha\r\n')
  const { project, invoke } = fileHandlers(t, { 'notes.txt': original })
  const read = await invoke('readFile', { filePath: 'notes.txt' })
  assert.equal(read.content, 'Olá\r\nsegunda linha\r\n')
  const saved = await invoke('saveFile', {
    filePath: 'notes.txt', content: 'Olá X\r\nsegunda linha\r\n', encoding: read.encoding, expectedDiskRevision: read.diskRevision,
  })
  assert.equal(saved.ok, true, saved.error)
  assert.deepEqual(fs.readFileSync(path.join(project, 'notes.txt')), Buffer.from('Olá X\r\nsegunda linha\r\n'))
})

test('the not-text placeholder is read-only and offers the system application', async () => {
  const Pane = (await ssrLoadRendererModule('/components/editor/EditorOversizedFilePane.jsx')).default
  const html = renderToStaticMarkup(React.createElement(Pane, { projectFolder: 'project', filePath: 'notes/b16bin.dat', reason: 'file_not_text' }))
  assert.match(html, /editor-not-text-file/)
  assert.match(html, /binary or not valid UTF.8 text/)
  assert.match(html, /Open in system application/)
  assert.doesNotMatch(html, /2 MB/)
  const view = fs.readFileSync(new URL('../../src/renderer/components/editor/EditorPanelView.jsx', import.meta.url), 'utf8')
  assert.match(view, /tab\.errorReason === 'file_not_text'/)
})

test('a deleted preview card names the deletion and offers nothing to open', async () => {
  const Pane = (await ssrLoadRendererModule('/components/editor/EditorOversizedFilePane.jsx')).default
  const html = renderToStaticMarkup(React.createElement(Pane, {
    projectFolder: 'project', filePath: 'media/picture.png', reason: 'file_not_text', message: 'Deleted on disk', showActions: false,
  }))
  assert.match(html, /Deleted on disk/)
  assert.doesNotMatch(html, /binary or not valid UTF.8 text/)
  assert.doesNotMatch(html, /<button/)
  const view = fs.readFileSync(new URL('../../src/renderer/components/editor/EditorPanelView.jsx', import.meta.url), 'utf8')
  assert.ok(view.indexOf('tab.deletedOnDisk ? (') < view.indexOf('<EditorPdfPreviewPane'), 'the deleted card comes before the preview panes')
})

describeRendererSaves()

function describeRendererSaves() {
  const project = path.join(os.tmpdir(), 'editor-binary-save-project')
  const originalWindow = global.window
  let disk, writes
  beforeEach(() => {
    useEditorStore.getState().clearAllTabs()
    disk = { content: 'a\r\nb\nc\r\n', diskRevision: 'r1' }; writes = []
    global.window = { addom: { file: {
      readFile: async () => ({ ok: true, encoding: 'utf8', ...disk }),
      saveFile: async (_project, _path, content) => {
        if (disk.notText) return { ok: false, reason: 'file_not_text', error: 'main error' }
        writes.push(content); disk = { content, diskRevision: 'saved' }
        return { ok: true, diskRevision: 'saved' }
      },
    } } }
  })
  afterEach(() => {
    useAppStore.getState().clearConfirmDialog()
    useEditorStore.getState().clearAllTabs()
    global.window = originalWindow
  })
  // Stands in for a Monaco model, which normalizes mixed line endings when it loads text.
  const normalizingModel = (value) => {
    let current = value.replace(/\r?\n/g, '\r\n')
    return { getValue: () => current, setValue: (next) => { current = String(next).replace(/\r?\n/g, '\r\n') }, dispose() {} }
  }

  test('saving an unmodified buffer writes nothing, even after the model normalized its line endings', async () => {
    const { tabId } = await useEditorStore.getState().openFile(project, 'mixed.txt')
    assert.equal((await useEditorStore.getState().saveTab(project, tabId)).reason, 'clean_buffer')
    useEditorStore.getState().attachTabModel(tabId, normalizingModel(disk.content))
    assert.equal(useEditorStore.getState().isTabDirty(tabId), false)
    const result = await useEditorStore.getState().saveTab(project, tabId)
    assert.deepEqual([result.ok, result.reason], [true, 'clean_buffer'])
    assert.equal(writes.length, 0)
    useEditorStore.getState().updateContent(tabId, 'a\r\nb\r\nc!\r\n')
    assert.equal(useEditorStore.getState().getTabSnapshot(tabId).dirty, true)
    assert.equal((await useEditorStore.getState().saveTab(project, tabId)).ok, true)
    // The lines left alone keep the endings they have on disk.
    assert.deepEqual(writes, ['a\r\nb\nc!\r\n'])
    assert.equal(useEditorStore.getState().isTabDirty(tabId), false)
    // The watcher reports that save: no external change, and the text in the editor is not replaced.
    const shown = useEditorStore.getState().getTabSnapshot(tabId).content
    disk = { ...disk, ok: true, content: writes[0] }
    await useEditorStore.getState().handleExternalFileChange(project, 'mixed.txt', { type: 'change' })
    assert.equal(Boolean(useEditorStore.getState().tabs.find((tab) => tab.id === tabId).externalChanged), false)
    assert.equal(useEditorStore.getState().getTabSnapshot(tabId).content, shown)
  })

  test('a save that ends while the watcher reads the file is not an external change', async () => {
    const { tabId } = await useEditorStore.getState().openFile(project, 'mixed.txt')
    useEditorStore.getState().attachTabModel(tabId, normalizingModel(disk.content))
    useEditorStore.getState().updateContent(tabId, 'a\r\nb\r\nraced\r\n')
    const read = window.addom.file.readFile
    let release
    window.addom.file.readFile = () => new Promise((resolve) => { release = resolve })
    const watched = useEditorStore.getState().handleExternalFileChange(project, 'mixed.txt', { type: 'change' })
    await useEditorStore.getState().saveTab(project, tabId)
    release({ ok: true, content: writes.at(-1), diskRevision: 'later' })
    await watched
    window.addom.file.readFile = read
    assert.equal(Boolean(useEditorStore.getState().tabs.find((tab) => tab.id === tabId).externalChanged), false)
  })

  test('a non-text open reports its reason so Quick Open can close on the notice tab', async () => {
    disk = { ok: false, reason: 'file_not_text', error: 'File is binary or not valid UTF-8 text.' }
    const outcome = await useEditorStore.getState().openFile(project, 'data.bin')
    assert.deepEqual([outcome.ok, outcome.errorReason], [false, 'file_not_text'])
    assert.equal(useEditorStore.getState().tabs.find((tab) => tab.id === outcome.tabId)?.errorReason, 'file_not_text')
    const browser = fs.readFileSync(new URL('../../src/renderer/components/editor/EditorProjectBrowser.jsx', import.meta.url), 'utf8')
    assert.ok(browser.includes("PLACEHOLDER_OPEN_REASONS = new Set(['file_too_large', 'file_not_text'])"))
    assert.ok(browser.includes('outcome?.ok || PLACEHOLDER_OPEN_REASONS.has(outcome?.errorReason)'))
  })

  test('a refused save over bytes that are not text is shown and keeps the edits', async () => {
    const { tabId } = await useEditorStore.getState().openFile(project, 'doc.txt')
    useEditorStore.getState().updateContent(tabId, 'my edits')
    disk.notText = true
    const pending = useEditorStore.getState().saveTab(project, tabId)
    const result = await pending
    assert.deepEqual([result.ok, result.reason, result.alerted], [false, 'file_not_text', true])
    assert.match(result.error, /doc\.txt on disk is binary or not valid UTF-8 text/)
    assert.match(useAppStore.getState().confirmDialog?.message || '', /not valid UTF-8 text/)
    assert.equal(useEditorStore.getState().getTabSnapshot(tabId).content, 'my edits')
    assert.equal(writes.length, 0)
  })
}

test('save with encoding rewrites a clean file on disk, through the real save handler', async (t) => {
  const text = 'hello\n'
  const expected = {
    utf16le: Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]),
    utf16be: Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(text, 'utf16le').swap16()]),
    'utf8-bom': Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(text)]),
  }
  const names = Object.keys(expected)
  const { project, invoke } = fileHandlers(t, Object.fromEntries(names.map((name) => [`${name}.txt`, text])))
  const originalWindow = global.window
  t.after(() => {
    useEditorStore.getState().clearAllTabs()
    global.window = originalWindow
  })
  global.window = { addom: { file: {
    readFile: (_project, filePath) => invoke('readFile', { filePath }),
    saveFile: (_project, filePath, content, encoding, expectedDiskRevision) => invoke('saveFile', { filePath, content, encoding, expectedDiskRevision }),
  } } }

  for (const encoding of names) {
    const filePath = `${encoding}.txt`
    const { tabId } = await useEditorStore.getState().openFile(project, filePath)
    const saved = await useEditorStore.getState().saveTabWithEncoding(project, tabId, encoding)
    assert.equal(saved.ok, true, encoding)
    assert.equal(saved.unchanged, false, encoding)
    assert.deepEqual(fs.readFileSync(path.join(project, filePath)), expected[encoding], encoding)
    assert.equal(useEditorStore.getState().getTabSnapshot(tabId).diskRevision, revision(expected[encoding]), encoding)
    const reopened = await invoke('readFile', { filePath })
    assert.deepEqual([reopened.encoding, reopened.content], [encoding, text])
  }
})

test('a save with the same text leaves the file alone unless another encoding is named', async (t) => {
  const text = 'same\r\n'
  const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')])
  const { project, invoke } = fileHandlers(t, { 'a.txt': utf16 })
  const expectedDiskRevision = revision(utf16)
  const save = (encoding) => invoke('saveFile', { filePath: 'a.txt', content: text, encoding, expectedDiskRevision })

  for (const encoding of [undefined, 'utf16le']) {
    const result = await save(encoding)
    assert.deepEqual([result.ok, result.diskRevision, result.unchanged], [true, expectedDiskRevision, true], String(encoding))
    assert.deepEqual(fs.readFileSync(path.join(project, 'a.txt')), utf16, String(encoding))
  }
  const converted = await save('utf8')
  assert.equal(converted.ok, true)
  assert.equal(fs.readFileSync(path.join(project, 'a.txt'), 'utf8'), text)
})
