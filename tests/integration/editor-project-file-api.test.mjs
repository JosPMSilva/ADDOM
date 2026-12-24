import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { registerFileHandlers } from '../../src/main/ipc-handlers/file.mjs'
import { encodeTextFileContent } from '../../src/main/ipc-handlers/file-text-codec.mjs'
import { createPreloadHarness } from './preload-bridge-test-helpers.mjs'

function fixture(t, files = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-editor-project-api-'))
  const project = path.join(base, 'project')
  fs.mkdirSync(project)
  t.after(() => fs.rmSync(base, { recursive: true, force: true }))
  for (const [filePath, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(project, filePath)), { recursive: true })
    fs.writeFileSync(path.join(project, filePath), content)
  }
  const handlers = new Map()
  const events = []
  registerFileHandlers({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    listProjectsImpl: () => [{ path: project }],
  })
  const sender = { send: (channel, payload) => events.push({ channel, payload }) }
  const invoke = (channel, payload = {}) => {
    const handler = handlers.get(`v1:file:${channel}`)
    assert.equal(typeof handler, 'function', `${channel} is available to the editor`)
    return handler({ sender }, { project, ...payload })
  }
  return { project, base, invoke, events }
}

test('preload exposes file finding, literal text search and bounded entry mutations', async () => {
  const { addom, invokeCalls } = await createPreloadHarness()
  assert.equal(typeof addom.file.findProjectFiles, 'function')
  assert.equal(typeof addom.file.searchProjectText, 'function')
  assert.equal(typeof addom.file.mutateEntry, 'function')
  await addom.file.findProjectFiles('fixture-project')
  await addom.file.searchProjectText('fixture-project', 'needle')
  await addom.file.mutateEntry('fixture-project', { action: 'create_file', filePath: 'new.txt' })
  assert.deepEqual(invokeCalls, [
    { channel: 'v1:file:findProjectFiles', payload: { project: 'fixture-project', query: '' } },
    { channel: 'v1:file:searchProjectText', payload: { project: 'fixture-project', query: 'needle' } },
    { channel: 'v1:file:mutateEntry', payload: { project: 'fixture-project', action: 'create_file', filePath: 'new.txt' } },
  ])
})

test('project attachments identify source and text files without changing their exact bytes', async (t) => {
  const text = 'export const greeting = "Olá 東京"\n'
  const { invoke } = fixture(t, { 'src/math.js': text, 'script.py': text, 'notes.txt': text, 'binary.bin': Buffer.from([0xff, 0]) })
  for (const [filePath, mediaType] of [['src/math.js', 'text/javascript'], ['script.py', 'text/plain'], ['notes.txt', 'text/plain'], ['binary.bin', 'application/octet-stream']]) {
    const result = await invoke('readAttachment', { filePath })
    assert.equal(result.ok, true)
    assert.equal(result.mediaType, mediaType)
    assert.deepEqual(Buffer.from(result.base64, 'base64'), filePath === 'binary.bin' ? Buffer.from([0xff, 0]) : Buffer.from(text))
  }
})

test('file finding excludes generated folders and returns project-relative matching paths', async (t) => {
  const { invoke } = fixture(t, {
    'src/Alpha.js': 'needle', 'README.md': 'readme', '.git/HEAD': 'needle',
    'node_modules/pkg/a.js': 'needle', 'build/a.js': 'needle', 'dist/a.js': 'needle',
    '.cache/a.js': 'needle', '__pycache__/a.py': 'needle',
  })
  assert.deepEqual(await invoke('findProjectFiles'), { ok: true, files: ['README.md', 'src/Alpha.js'], truncated: false })
  assert.deepEqual(await invoke('findProjectFiles', { query: 'SRC/AL' }), { ok: true, files: ['src/Alpha.js'], truncated: false })
  assert.deepEqual(await invoke('findProjectFiles', { query: 'saj' }), { ok: true, files: ['src/Alpha.js'], truncated: false })
})

test('search is literal, returns every location and skips binary and oversized files', async (t) => {
  const { invoke } = fixture(t, {
    'src/a.txt': 'before\r\nA.* a.*\r\naZZ\n',
    'unicode.txt': encodeTextFileContent('one\n  a.*\n', 'utf16be'),
    'binary.bin': Buffer.from([0, 1, 2, 3, 4, 5, 65, 46, 42]),
    'huge.txt': `a.*${'x'.repeat(2_097_152)}`,
    '.git/HEAD': 'a.*',
  })
  assert.deepEqual(await invoke('searchProjectText', { query: 'a.*' }), {
    ok: true,
    matches: [
      { filePath: 'src/a.txt', line: 2, column: 1, text: 'A.* a.*' },
      { filePath: 'src/a.txt', line: 2, column: 5, text: 'A.* a.*' },
      { filePath: 'unicode.txt', line: 2, column: 3, text: '  a.*' },
    ],
    truncated: false,
  })
  assert.deepEqual(await invoke('searchProjectText', { query: '' }), { ok: true, matches: [], truncated: false })
})

test('search and file finding report when result limits omit available results', async (t) => {
  const files = { 'matches.txt': 'needle\n'.repeat(501) }
  for (let index = 0; index < 1001; index += 1) files[`f${index}.txt`] = ''
  const { invoke } = fixture(t, files)
  const found = await invoke('findProjectFiles')
  assert.equal(found.ok, true)
  assert.equal(found.files.length, 1000)
  assert.equal(found.truncated, true)
  const searched = await invoke('searchProjectText', { query: 'needle' })
  assert.equal(searched.matches.length, 500)
  assert.equal(searched.truncated, true)
})

test('entry actions create, rename and delete without overwriting and emit tree refreshes', async (t) => {
  const { project, invoke, events } = fixture(t, { 'occupied.txt': 'keep me' })
  assert.equal((await invoke('mutateEntry', { action: 'create_directory', filePath: 'new-folder' })).ok, true)
  assert.equal((await invoke('mutateEntry', { action: 'create_file', filePath: 'new-folder/new.txt' })).ok, true)
  assert.equal(fs.readFileSync(path.join(project, 'new-folder/new.txt'), 'utf8'), '')
  assert.equal((await invoke('mutateEntry', { action: 'create_file', filePath: 'occupied.txt' })).ok, false)
  assert.equal((await invoke('mutateEntry', { action: 'rename', filePath: 'new-folder/new.txt', newPath: 'occupied.txt' })).ok, false)
  assert.equal(fs.readFileSync(path.join(project, 'occupied.txt'), 'utf8'), 'keep me')
  assert.equal((await invoke('mutateEntry', { action: 'rename', filePath: 'new-folder/new.txt', newPath: 'new-folder/renamed.txt' })).ok, true)
  assert.equal((await invoke('mutateEntry', { action: 'delete', filePath: 'new-folder' })).ok, true)
  assert.equal(fs.existsSync(path.join(project, 'new-folder')), false)
  assert.equal(events.length, 4)
  for (const event of events) {
    assert.equal(event.channel, 'v1:file:tree-changed')
    assert.equal(event.payload.projectPath, project)
    assert.equal(event.payload.source, 'editor-mutation')
  }
})

test('unregistered projects, traversal, root mutations and Git internals are rejected', async (t) => {
  const { project, base, invoke } = fixture(t, { '.git/HEAD': 'keep', 'file.txt': 'keep' })
  for (const channel of ['findProjectFiles', 'searchProjectText', 'mutateEntry']) {
    const result = await invoke(channel, { project: base, query: 'keep', action: 'delete', filePath: 'project' })
    assert.equal(result.ok, false)
    assert.equal(result.error, 'project_not_registered')
  }
  for (const filePath of ['.', '', '../outside.txt', '.git/HEAD', 'nested/../.git/HEAD', project]) {
    assert.equal((await invoke('mutateEntry', { action: 'delete', filePath })).ok, false, filePath)
  }
  assert.equal((await invoke('mutateEntry', { action: 'rename', filePath: 'file.txt', newPath: '.git/moved' })).ok, false)
  assert.equal(fs.readFileSync(path.join(project, '.git/HEAD'), 'utf8'), 'keep')
  assert.equal(fs.readFileSync(path.join(project, 'file.txt'), 'utf8'), 'keep')
})

test('linked external and Git directories cannot be searched or mutated', async (t) => {
  const { project, base, invoke } = fixture(t, { '.git/HEAD': 'private needle', 'local.txt': 'needle' })
  const outside = path.join(base, 'outside')
  fs.mkdirSync(outside)
  fs.writeFileSync(path.join(outside, 'private.txt'), 'private needle')
  fs.symlinkSync(outside, path.join(project, 'linked'), process.platform === 'win32' ? 'junction' : 'dir')
  fs.symlinkSync(path.join(project, '.git'), path.join(project, 'git-link'), process.platform === 'win32' ? 'junction' : 'dir')
  assert.deepEqual((await invoke('findProjectFiles')).files, ['local.txt'])
  assert.deepEqual((await invoke('searchProjectText', { query: 'private' })).matches, [])
  for (const filePath of ['linked/private.txt', 'linked/new.txt', 'git-link/HEAD']) {
    assert.equal((await invoke('mutateEntry', { action: 'create_file', filePath })).ok, false)
    assert.equal((await invoke('mutateEntry', { action: 'delete', filePath })).ok, false)
  }
  assert.equal(fs.readFileSync(path.join(outside, 'private.txt'), 'utf8'), 'private needle')
})

test('mutating an enclosing folder cannot remove or rename nested Git internals', async (t) => {
  const { project, invoke } = fixture(t, { 'nested/.git/HEAD': 'keep', 'nested/source.txt': 'keep' })
  assert.equal((await invoke('mutateEntry', { action: 'delete', filePath: 'nested' })).ok, false)
  assert.equal((await invoke('mutateEntry', { action: 'rename', filePath: 'nested', newPath: 'moved' })).ok, false)
  assert.equal(fs.readFileSync(path.join(project, 'nested/.git/HEAD'), 'utf8'), 'keep')
})

test('case insensitive search preserves original Unicode columns', async (t) => {
  const { invoke } = fixture(t, { 'unicode.txt': 'İx needle\n' })
  assert.deepEqual((await invoke('searchProjectText', { query: 'NEEDLE' })).matches, [
    { filePath: 'unicode.txt', line: 1, column: 4, text: 'İx needle' },
  ])
})
