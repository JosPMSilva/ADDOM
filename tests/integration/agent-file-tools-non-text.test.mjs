import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-agent-non-text-'))
process.env.ADDOM_USER_DATA_PATH = path.join(root, 'profile')
const { deleteFile, editFile, readFile, writeFile } = await import('../../src/main/tools/file-tools.mjs')
const { executeApplyPatchOperation } = await import('../../src/main/tools/apply-patch-core.mjs')
const { isUtf8TextBytes } = await import('../../src/main/utils/text-file-bytes.mjs')
test.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }))

const CP1252 = Buffer.from('Ol\xe1, a\xe7\xe3o\r\nsegunda linha\r\n', 'latin1')
const BINARY = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0xff, 0x10])

function project(files) {
  const dir = fs.mkdtempSync(path.join(root, 'project-'))
  for (const [name, bytes] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), bytes)
  return dir
}

test('UTF-8 text check accepts BOM and multibyte text and rejects NUL, invalid and legacy bytes', () => {
  assert.equal(isUtf8TextBytes(Buffer.from('Olá 東京 😀\r\n')), true)
  assert.equal(isUtf8TextBytes(Buffer.alloc(0)), true)
  assert.equal(isUtf8TextBytes(Buffer.from([0xef, 0xbb, 0xbf, 0x61])), true)
  assert.equal(isUtf8TextBytes(Buffer.from([0x61, 0x00])), false)
  assert.equal(isUtf8TextBytes(CP1252), false)
  assert.equal(isUtf8TextBytes(Buffer.from([0x61, 0xe2, 0x82])), false)
  assert.equal(isUtf8TextBytes(Buffer.from([0x61, 0xe2, 0x82]), { truncated: true }), true, 'cut leading chunk')
})

for (const [label, bytes] of [['Windows-1252 text', CP1252], ['binary', BINARY]]) {
  test(`read tools give a clear notice instead of lossy text for ${label}`, async () => {
    const dir = project({ 'file.txt': bytes })
    const context = new Map()
    await assert.rejects(readFile(dir, { path: 'file.txt' }, { fileRevisionContext: context }),
      (error) => error.code === 'file_not_text' && /read_file refused "file\.txt".*not valid UTF-8 text/.test(error.message))
    await assert.rejects(readFile(dir, { path: 'file.txt', start_line: 1, end_line: 2 }, { fileRevisionContext: context }),
      (error) => error.code === 'file_not_text' && /not shown as text/.test(error.message) && !/Nothing was changed/.test(error.message))
    assert.equal(context.size, 0)
  })

  test(`write tools refuse to modify ${label} and leave its bytes untouched`, async () => {
    const dir = project({ 'file.txt': bytes })
    const target = path.join(dir, 'file.txt')
    await assert.rejects(editFile(dir, { path: 'file.txt', old_text: 'segunda linha', new_text: 'second line' }),
      (error) => error.code === 'file_not_text' && /edit_file refused/.test(error.message))
    await assert.rejects(writeFile(dir, { path: 'file.txt', content: 'replacement\n' }),
      (error) => error.code === 'file_not_text' && /write_file refused.*Nothing was changed/.test(error.message))
    await assert.rejects(executeApplyPatchOperation({ projectRoot: dir, toolInput: {
      patch: '*** Begin Patch\n*** Update File: file.txt\n@@\n-segunda linha\n+second line\n*** End Patch',
    } }), (error) => error.code === 'file_not_text' && /apply_patch refused/.test(error.message))
    // With a turn context the text check comes first, so the model is not told to read the file again.
    await assert.rejects(writeFile(dir, { path: 'file.txt', content: 'x' }, { fileRevisionContext: new Map() }),
      (error) => error.code === 'file_not_text')
    assert.deepEqual(fs.readFileSync(target), bytes)
  })
}

test('write_file checks the head of a large existing file that is not text', async () => {
  const large = Buffer.alloc(1_200_000, 0x61)
  large[10] = 0
  const dir = project({ 'large.log': large })
  await assert.rejects(writeFile(dir, { path: 'large.log', content: 'x\n' }), (error) => error.code === 'file_not_text')
  assert.equal(fs.statSync(path.join(dir, 'large.log')).size, large.length)
})

test('deleting a non-text file keeps unknown history content instead of lossy text', async () => {
  const dir = project({ 'image.bin': BINARY })
  const result = await deleteFile(dir, { path: 'image.bin' })
  assert.equal(result.prevContent, null)
  assert.equal(fs.existsSync(path.join(dir, 'image.bin')), false)
})

test('UTF-8 text with accents and CRLF still edits byte-exact through the agent tools', async () => {
  const dir = project({ 'notes.txt': Buffer.from('Olá, ação\r\nsegunda linha\r\n') })
  const context = new Map()
  assert.equal(await readFile(dir, { path: 'notes.txt' }, { fileRevisionContext: context }), 'Olá, ação\r\nsegunda linha\r\n')
  await editFile(dir, { path: 'notes.txt', old_text: 'segunda linha', new_text: 'second line' }, { fileRevisionContext: context })
  assert.deepEqual(fs.readFileSync(path.join(dir, 'notes.txt')), Buffer.from('Olá, ação\r\nsecond line\r\n'))
})

test('managed agents cannot stage write_file or apply_patch changes over non-text files', async () => {
  const { executeAgentToolCall } = await import('../../src/main/moa/agent-runtime-tooling.mjs')
  const dir = project({ 'file.txt': CP1252 })
  const changes = [], events = [], context = new Map()
  const call = (name, input) => executeAgentToolCall({
    toolCall: { name, input }, roleCanWriteFiles: true, projectFolder: dir, runtime: { agentWorkspace: { mode: 'local_overlay' } },
    taskId: 'non-text-test', fileRevisionContext: context, agentStagedChanges: changes, emit: (...args) => events.push(args),
    policy: { maxAgentStagedBytesPerFile: 1024, maxAgentStagedFilesPerTask: 10,
      maxAgentStagedFilesPerDelegation: 10, maxAgentStagedTotalBytesPerDelegation: 4096 },
  })
  for (const [name, input] of [
    ['read_file', { path: 'file.txt' }],
    ['write_file', { path: 'file.txt', content: 'replacement\n' }],
    ['apply_patch', { patch: '*** Begin Patch\n*** Update File: file.txt\n@@\n-segunda linha\n+second line\n*** End Patch' }],
  ]) {
    const result = await call(name, input)
    assert.equal(result.isToolError, true, name)
    assert.match(String(result.result), /not valid UTF-8 text/, name)
  }
  assert.equal(changes.length, 0)
  assert.deepEqual(fs.readFileSync(path.join(dir, 'file.txt')), CP1252)
})

test('the shared agent executor reports non-text bytes instead of asking the model to read first', async () => {
  const { executeTool } = await import('../../src/main/tools/fs-tool-executor.mjs')
  const dir = project({ 'file.txt': CP1252 })
  for (const [name, input] of [
    ['write_file', { path: 'file.txt', content: 'x\n' }],
    ['edit_file', { path: 'file.txt', old_text: 'segunda linha', new_text: 'second line' }],
    ['apply_patch', { patch: '*** Begin Patch\n*** Delete File: file.txt\n*** End Patch' }],
  ]) {
    await assert.rejects(executeTool(dir, name, input, { fileRevisionContext: new Map() }),
      (error) => error.code === 'file_not_text' && !/prior read_file/.test(error.message), name)
  }
  assert.deepEqual(fs.readFileSync(path.join(dir, 'file.txt')), CP1252)
})

test('read_file gives the text of a PDF page by page, and names pages without any', async () => {
  const page = (text) => (text ? `BT /F1 12 Tf 20 100 Td (${text}) Tj ET` : '')
  const objects = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R 4 0 R]/Count 2>>',
    ...[5, 6].map((body) => `<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]/Resources<</Font<</F1 7 0 R>>>>/Contents ${body} 0 R>>`),
    ...['Built area 238', ''].map((text) => `<</Length ${page(text).length}>>\nstream\n${page(text)}\nendstream`),
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>']
  const pdf = `%PDF-1.4\n${objects.map((body, index) => `${index + 1} 0 obj\n${body}\nendobj\n`).join('')}trailer\n<</Root 1 0 R/Size 8>>\n%%EOF`
  const dir = project({ 'plan.pdf': Buffer.from(pdf), 'broken.pdf': BINARY })
  const text = await readFile(dir, { path: 'plan.pdf' })
  assert.match(text, /=== Page 1 of 2 ===\n2\tBuilt area 238/)
  assert.match(text, /No text on page 2: a scan or a drawing/)
  assert.doesNotMatch(await readFile(dir, { path: 'plan.pdf', start_line: 3 }), /Built area/)
  await assert.rejects(readFile(dir, { path: 'broken.pdf' }), (error) => error.code === 'invalid_input')
})
