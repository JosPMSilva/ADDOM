import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { saveThreadExportFile, readThreadImportFile } from '../../src/main/workspace/workspace-thread-file-actions.mjs'
import { makeThreadExportPortable } from '../../src/main/workspace/workspace-portable-export.mjs'

test('export cancellation writes nothing and a chosen file restores the same payload', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'addom-thread-file-'))
  try {
    const filePath = path.join(root, 'thread.json')
    const payload = { schema: 'addom.thread_export.v2', events: [{ kind: 'turn_completed', meta: { cancelled: true } }] }
    const cancelled = await saveThreadExportFile(payload, { showSaveDialog: async () => ({ canceled: true, filePath }) })
    assert.deepEqual(cancelled, { ok: false, cancelled: true })
    await assert.rejects(fs.stat(filePath), { code: 'ENOENT' })
    const saved = await saveThreadExportFile(payload, { showSaveDialog: async (config) => {
      assert.deepEqual(config.filters[0].extensions, ['json'])
      return { canceled: false, filePath }
    } })
    assert.deepEqual(saved, { ok: true })
    const restored = await readThreadImportFile({ showOpenDialog: async () => ({ canceled: false, filePaths: [filePath] }) })
    assert.deepEqual(JSON.parse(restored.content), payload)
    await fs.writeFile(filePath, 'invalid json')
    await assert.rejects(readThreadImportFile({ showOpenDialog: async () => ({ filePaths: [filePath] }) }), SyntaxError)
  } finally { await fs.rm(root, { recursive: true, force: true }) }
})

test('portable rewriting handles both path separators, nested canonical payloads and intact attachment data', () => {
  const projectPath = path.join(os.tmpdir(), 'portable-project')
  const userDataPath = path.join(os.tmpdir(), 'portable-profile')
  const mirrorPath = path.join(userDataPath, 'attachment-agent-mirrors', 'projects', 'project', 'threads', 'thread', 'files', 'my notes.txt')
  const value = { canonical: { payload: { toolInput: { path: mirrorPath } } },
    other: path.join(projectPath, 'src', 'math.js').replaceAll('\\', '/'),
    attachment: { data: userDataPath, dataChunks: [projectPath] },
  }
  const result = makeThreadExportPortable(value, { projectPath, userDataPath })
  assert.equal(result.canonical.payload.toolInput.path, 'attachments/my notes.txt')
  assert.equal(result.other, 'src/math.js')
  assert.deepEqual(result.attachment, value.attachment)
})

test('portable export removes local roots from JSON-escaped paths and file URLs', () => {
  const projectPath = 'C:/workspace/fixture'
  const userDataPath = 'C:/fixture/profile'
  const homePath = 'C:/Users/example'
  const result = makeThreadExportPortable({
    json: JSON.stringify({ path: 'C:\\workspace\\fixture\\src\\math.js' }),
    doubleEscaped: JSON.stringify(JSON.stringify({ path: 'C:\\Users\\example\\notes.txt' })),
    url: 'file:///C:/workspace/fixture/src/math.js',
    lowercase: 'c:/users/example/notes.txt',
    root: 'C:/Users/example',
    text: 'The name example appears in user-written content.',
    mirror: JSON.stringify({ path: 'C:\\fixture\\profile\\attachment-agent-mirrors\\projects\\project\\threads\\thread\\files\\notes.txt' }),
  }, { projectPath, userDataPath, homePath })
  assert.doesNotMatch(JSON.stringify(result), /workspace|Users|profile/i)
  assert.equal(result.url, 'src/math.js')
  assert.equal(result.lowercase, '[local]/notes.txt')
  assert.equal(result.root, '[local]')
  assert.equal(result.text, 'The name example appears in user-written content.')
  assert.equal(JSON.parse(result.json).path, 'src/math.js')
  assert.equal(JSON.parse(JSON.parse(result.doubleEscaped)).path, '[local]\\notes.txt')
  assert.equal(JSON.parse(result.mirror).path, 'attachments/notes.txt')
})
