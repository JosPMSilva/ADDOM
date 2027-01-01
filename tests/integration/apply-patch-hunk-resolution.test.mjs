import assert from 'node:assert/strict'
import test from 'node:test'

import { applyUnifiedDiffToText, normalizeApplyPatchInput } from '../../src/main/tools/apply-patch-core.mjs'

test('bare @@ searches past the initial lines of a file', () => {
  const source = [...Array.from({ length: 40 }, (_, index) => `line ${index + 1}`), 'old value'].join('\n')
  assert.equal(applyUnifiedDiffToText(source, '@@\n-old value\n+new value'), `${source.slice(0, source.lastIndexOf('old value'))}new value`)
})

test('bare hunks apply in order and preserve the intervening source', () => {
  const source = 'first old\nkeep this\nsecond old'
  const patch = '@@\n-first old\n+first new\n@@\n-second old\n+second new'
  assert.equal(applyUnifiedDiffToText(source, patch), 'first new\nkeep this\nsecond new')
})

test('anchor headers apply a hunk immediately after the anchor', () => {
  assert.equal(applyUnifiedDiffToText('before\nfunction run()\nold\nafter', '@@ function run()\n-old\n+new'), 'before\nfunction run()\nnew\nafter')
})

test('anchor headers search forward when the hunk starts several lines below', () => {
  const source = 'before\nline 144\nskip one\nskip two\nskip three\nskip four\nold\nafter'
  const patch = '@@ line 144\n-old\n+new'
  assert.equal(applyUnifiedDiffToText(source, patch), 'before\nline 144\nskip one\nskip two\nskip three\nskip four\nnew\nafter')
})

test('anchor matching falls back to fully trimmed text when indentation differs', () => {
  assert.equal(applyUnifiedDiffToText('  function run()\nintervening\nold', '@@ function run()\n-old\n+new'), '  function run()\nintervening\nnew')
})

test('an anchor with no matching hunk below it still fails', () => {
  assert.throws(
    () => applyUnifiedDiffToText('line 144\nother content', '@@ line 144\n-old\n+new'),
    /Patch (context|removal) did not match the current file content\./,
  )
})

test('anchor matching ignores trailing whitespace only when exact matching finds none', () => {
  assert.equal(applyUnifiedDiffToText('function run()  \nold', '@@ function run()\n-old\n+new'), 'function run()  \nnew')
})

test('an absent anchor reports the existing context mismatch', () => {
  assert.throws(
    () => applyUnifiedDiffToText('function other()\nold', '@@ function missing()\n-old\n+new'),
    { message: 'Patch context did not match the current file content.' },
  )
})

test('exact context wins before trailing-whitespace matching is considered', () => {
  const source = 'target  \nspacer\ntarget\nold'
  assert.equal(applyUnifiedDiffToText(source, '@@\n target\n-old\n+new'), 'target  \nspacer\ntarget\nnew')
})

test('trailing whitespace is ignored only when exact matching finds no placement', () => {
  assert.equal(applyUnifiedDiffToText('old  \nafter', '@@\n-old\n+new'), 'new\nafter')
})

test('repeated matching context chooses the first candidate after the cursor', () => {
  assert.equal(applyUnifiedDiffToText('old\nold', '@@\n-old\n+new'), 'new\nold')
})

test('genuine content mismatches retain the removal mismatch error', () => {
  assert.throws(
    () => applyUnifiedDiffToText('different', '@@\n-old\n+new'),
    { message: 'Patch removal did not match the current file content.' },
  )
})

test('CRLF source is preserved as newline-delimited text during patching', () => {
  assert.equal(applyUnifiedDiffToText('before\r\nold\r\nafter\r\n', '@@\n-old\n+new'), 'before\nnew\nafter\n')
})

test('numbered headers retain their stated target behavior', () => {
  assert.equal(applyUnifiedDiffToText('first\nold\nlast', '@@ -2,1 +2,1 @@\n-old\n+new'), 'first\nnew\nlast')
})

test('end-of-file hunks match the final repeated context occurrence', () => {
  const source = [...Array.from({ length: 40 }, (_, index) => `filler ${index + 1}`), 'old', 'middle', 'old'].join('\n')
  const patch = '@@\n-old\n+new\n*** End of File'
  const expected = [...Array.from({ length: 40 }, (_, index) => `filler ${index + 1}`), 'old', 'middle', 'new'].join('\n')
  assert.equal(applyUnifiedDiffToText(source, patch), expected)
})

test('apply_patch parsing carries the end-of-file marker into the shared resolver', () => {
  const patch = '*** Begin Patch\n*** Update File: src/file.js\n@@\n-old\n+new\n*** End of File\n*** End Patch'
  const operation = normalizeApplyPatchInput({ toolInput: { patch } }).operations[0]
  assert.match(operation.diffText, /\*\*\* End of File/)
  assert.equal(applyUnifiedDiffToText('old\nmiddle\nold', operation.diffText), 'old\nmiddle\nnew')
})

test('add-file blocks strip an end-of-file marker from content', () => {
  const patch = '*** Begin Patch\n*** Add File: x.txt\n+hello\n*** End of File\n*** End Patch'
  const operation = normalizeApplyPatchInput({ toolInput: { patch } }).operations[0]
  assert.equal(operation.type, 'create_file')
  assert.equal(operation.path, 'x.txt')
  assert.equal(operation.contentText, 'hello\n')
})

test('move-only blocks ignore an end-of-file marker when checking for hunks', () => {
  const patch = '*** Begin Patch\n*** Update File: a.txt\n*** Move to: b.txt\n*** End of File\n*** End Patch'
  const operation = normalizeApplyPatchInput({ toolInput: { patch } }).operations[0]
  assert.equal(operation.type, 'move_file')
  assert.equal(operation.path, 'a.txt')
  assert.equal(operation.newPath, 'b.txt')
  assert.equal(operation.diffText, '')
})

test('bare context-free additions append at EOF', () => {
  assert.equal(applyUnifiedDiffToText('first\nlast\n', '@@\n+appended'), 'first\nlast\nappended\n')
})

test('anchored context-free additions validate the anchor then append at EOF', () => {
  assert.equal(applyUnifiedDiffToText('first\nanchor\nlast\n', '@@ anchor\n+appended'), 'first\nanchor\nlast\nappended\n')
})

test('numbered zero-context unified additions keep their existing position', () => {
  assert.equal(applyUnifiedDiffToText('first\nlast\n', '@@ -0,0 +1 @@\n+prepended'), 'prepended\nfirst\nlast\n')
})

test('apply_patch parser and persisted header extraction share indented operation headers', () => {
  const patch = [
    '*** Begin Patch',
    '  *** Add File: src/added.js',
    '+added',
    '  *** Update File: src/updated.js',
    '@@',
    '-old',
    '+new',
    '  *** Delete File: src/deleted.js',
    '  *** Update File: src/moved-from.js',
    '  *** Move to: src/moved-to.js',
    '*** End Patch',
  ].join('\n')
  const { operations } = normalizeApplyPatchInput({ toolInput: { patch } })
  assert.deepEqual(operations.map(({ type, path, newPath }) => ({ type, path, newPath })), [
    { type: 'create_file', path: 'src/added.js', newPath: '' },
    { type: 'update_file', path: 'src/updated.js', newPath: '' },
    { type: 'delete_file', path: 'src/deleted.js', newPath: '' },
    { type: 'move_file', path: 'src/moved-from.js', newPath: 'src/moved-to.js' },
  ])
})

test('a blank line without its leading space counts between hunk lines, not before the next hunk', () => {
  const source = 'one\n\ntwo\nthree\nfour\n'
  assert.equal(
    applyUnifiedDiffToText(source, '@@\n one\n\n-two\n+TWO\n\n@@\n-four\n+FOUR\n'),
    'one\n\nTWO\nthree\nFOUR\n',
  )
})
