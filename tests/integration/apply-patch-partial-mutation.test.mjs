import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { executeApplyPatchOperation } from '../../src/main/tools/apply-patch-core.mjs'
import { recordFileInspection } from '../../src/main/tools/file-revision-context.mjs'

function project(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-patch-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.mkdirSync(path.join(root, 'src'))
  return root
}
const inspect = (context, root, rel) => recordFileInspection(context, path.join(root, rel), fs.readFileSync(path.join(root, rel)))
const apply = (root, patch, fileRevisionContext) => executeApplyPatchOperation({ projectRoot: root, toolInput: { patch }, fileRevisionContext })

test('a move of an uninspected file is refused before the destination is created', async (t) => {
  const root = project(t)
  fs.writeFileSync(path.join(root, 'src/a.txt'), 'a\n')
  const patch = ['*** Begin Patch', '*** Update File: src/a.txt', '*** Move to: src/b.txt', '*** End Patch'].join('\n')

  await assert.rejects(apply(root, patch, new Map()), { code: 'file_inspection_required' })

  assert.equal(fs.existsSync(path.join(root, 'src/b.txt')), false)
  assert.equal(fs.readFileSync(path.join(root, 'src/a.txt'), 'utf8'), 'a\n')
})

test('a move of an inspected file moves it', async (t) => {
  const root = project(t)
  fs.writeFileSync(path.join(root, 'src/a.txt'), 'a\n')
  const context = new Map()
  inspect(context, root, 'src/a.txt')
  const patch = ['*** Begin Patch', '*** Update File: src/a.txt', '*** Move to: src/b.txt', '*** End Patch'].join('\n')

  await apply(root, patch, context)

  assert.equal(fs.existsSync(path.join(root, 'src/a.txt')), false)
  assert.equal(fs.readFileSync(path.join(root, 'src/b.txt'), 'utf8'), 'a\n')
})

test('an uninspected second operation stops the patch before the first one writes', async (t) => {
  const root = project(t)
  fs.writeFileSync(path.join(root, 'src/second.txt'), 'old\n')
  const patch = [
    '*** Begin Patch',
    '*** Add File: src/first.txt',
    '+first',
    '*** Delete File: src/second.txt',
    '*** End Patch',
  ].join('\n')

  await assert.rejects(apply(root, patch, new Map()), { code: 'file_inspection_required' })

  assert.equal(fs.existsSync(path.join(root, 'src/first.txt')), false)
  assert.equal(fs.existsSync(path.join(root, 'src/second.txt')), true)
})

test('a failure after earlier operations reports exactly what is already on disk', async (t) => {
  const root = project(t)
  const patch = [
    '*** Begin Patch',
    '*** Add File: src/first.txt',
    '+first',
    '*** Add File: src/blocked/second.txt',
    '+second',
    '*** End Patch',
  ].join('\n')
  // A plain file where a directory is needed makes the second write fail after the first succeeded.
  fs.writeFileSync(path.join(root, 'src/blocked'), 'not a directory')

  await assert.rejects(apply(root, patch, new Map()), (error) => {
    assert.equal(error.partialMutation, true)
    assert.deepEqual(error.appliedPaths, ['src/first.txt'])
    assert.match(error.message, /only partly applied.*src\/first\.txt/)
    return true
  })
  assert.equal(fs.readFileSync(path.join(root, 'src/first.txt'), 'utf8').trim(), 'first')
})
