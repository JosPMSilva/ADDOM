import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

test('typing in a file does not raise a Git overlay warning', () => {
  const source = fs.readFileSync(path.resolve('src/renderer/components/editor/EditorMonacoPane.jsx'), 'utf8')
  assert.match(source, /if \(gitDiff\?\.dirtyBufferBlocked\) return null/)
  assert.doesNotMatch(source, /saveBeforeOverlay/)
})
