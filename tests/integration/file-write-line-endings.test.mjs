import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { dominantLineEnding, matchLineEndings } from '../../src/main/tools/line-endings.mjs'
import { editFile, writeFile, MAX_WRITE_FILE_BYTES } from '../../src/main/tools/file-tools.mjs'

test('line endings follow the existing file and leave mixed or new content alone', () => {
  assert.equal(dominantLineEnding('a\r\nb\r\n'), 'crlf')
  assert.equal(dominantLineEnding('a\nb\n'), 'lf')
  assert.equal(dominantLineEnding('one line'), '')
  assert.equal(matchLineEndings('a\r\nb\r\n', 'x\ny\n'), 'x\r\ny\r\n')
  assert.equal(matchLineEndings('a\nb\n', 'x\r\ny\r\n'), 'x\ny\n')
  assert.equal(matchLineEndings('a\r\nb\r\n', 'x\r\ny\n'), 'x\r\ny\n')
  assert.equal(matchLineEndings(null, 'x\ny\n'), 'x\ny\n')
  assert.equal(matchLineEndings('single line', 'x\ny\n'), 'x\ny\n')
})

test('write_file refuses a payload expanded beyond the size limit by CRLF preservation', async (context) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-line-endings-'))
  context.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const file = path.join(root, 'existing.txt')
  const previous = 'unchanged\r\n'
  fs.writeFileSync(file, previous)
  const content = '\n'.repeat(Math.floor(MAX_WRITE_FILE_BYTES / 2) + 1)
  assert.ok(Buffer.byteLength(content) < MAX_WRITE_FILE_BYTES)
  await assert.rejects(writeFile(root, { path: 'existing.txt', content }), /oversized write_file payload/)
  assert.equal(fs.readFileSync(file, 'utf8'), previous)
})

test('write_file and edit_file keep a CRLF file in CRLF when the model sends LF text', async (context) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-line-endings-'))
  context.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const file = path.join(root, 'dates.js')
  fs.writeFileSync(file, 'const a = 1\r\nconst b = 2\r\n')
  await writeFile(root, { path: 'dates.js', content: '// header\nconst a = 1\nconst b = 2\n' })
  assert.equal(fs.readFileSync(file, 'utf8'), '// header\r\nconst a = 1\r\nconst b = 2\r\n')
  await editFile(root, { path: 'dates.js', old_text: 'const a = 1\nconst b = 2\n', new_text: 'const a = 10\nconst b = 20\n' })
  assert.equal(fs.readFileSync(file, 'utf8'), '// header\r\nconst a = 10\r\nconst b = 20\r\n')
  await writeFile(root, { path: 'new.js', content: 'x\ny\n' })
  assert.equal(fs.readFileSync(path.join(root, 'new.js'), 'utf8'), 'x\ny\n')
})
