import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { validateWritablePath } from '../../src/main/tools/file-tools-path-utils.mjs'
import { writeFile, createDirectory, renameFile } from '../../src/main/tools/file-tools.mjs'
import { resolveApplyPatchPreview } from '../../src/main/tools/apply-patch-core.mjs'

test('Windows writable paths reject device names and trailing dots/spaces in every segment', () => {
  for (const name of ['CON', 'CON:notes', 'CON .txt', 'con.txt', 'PRN', 'AUX.js', 'NUL', 'COM1', 'lpt9.txt', 'COM¹.log', 'LPT²', 'CONIN$', 'CONOUT$', 'b.txt.', 'c.txt ', 'bad./file.txt', 'bad /file.txt']) {
    assert.throws(() => validateWritablePath(name, 'win32'), /Windows/)
    assert.doesNotThrow(() => validateWritablePath(name, 'linux'))
  }
  for (const name of ['console.txt', 'COM10', 'LPT0', 'file name.txt', './good.txt', '../good.txt']) assert.doesNotThrow(() => validateWritablePath(name, 'win32'))
})

test('Windows file writes, directory creation, renames and patches reject awkward names without disk changes', { skip: process.platform !== 'win32' }, async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'addom-name-guard-'))
  try {
    await fs.writeFile(path.join(root, 'source.txt'), 'original')
    for (const name of ['CON', 'b.txt.', 'c.txt ', 'bad./file.txt']) {
      await assert.rejects(writeFile(root, { path: name, content: 'bad' }), /Windows/)
      await assert.rejects(createDirectory(root, { path: name }), /Windows/)
      await assert.rejects(renameFile(root, { old_path: 'source.txt', new_path: name }), /Windows/)
      assert.throws(() => resolveApplyPatchPreview({ projectRoot: root, toolInput: { patch: `*** Begin Patch\n*** Add File: ${name}\n+bad\n*** End Patch` } }), /Windows/)
    }
    assert.deepEqual(await fs.readdir(root), ['source.txt'])
    assert.equal(await fs.readFile(path.join(root, 'source.txt'), 'utf8'), 'original')
  } finally { await fs.rm(root, { recursive: true, force: true }) }
})
