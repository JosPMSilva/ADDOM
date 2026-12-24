import test from 'node:test'
import assert from 'node:assert/strict'

import {
  buildWorkspaceEditResult,
  workspaceEditReachesBeyondDocument,
} from '../../src/main/editor/editor-lsp-provider-session-helpers.mjs'

const A = 'file:///proj/A.java'
const B = 'file:///proj/B.java'
const doc = { uri: A, content: 'class A {}\n' }
const edit = (newText = 'class A2 {}') => ({
  range: { start: { line: 0, character: 0 }, end: { line: 0, character: 10 } },
  newText,
})

test('a current-file-only edit is applied', () => {
  const result = buildWorkspaceEditResult({ changes: { [A]: [edit()] } }, doc)
  assert.equal(result.fullText, 'class A2 {}\n')
  const viaDocChanges = buildWorkspaceEditResult({ documentChanges: [{ textDocument: { uri: A }, edits: [edit()] }] }, doc)
  assert.equal(viaDocChanges.fullText, 'class A2 {}\n')
})

test('an edit that also changes another file is refused, never partly applied', () => {
  for (const workspaceEdit of [
    { changes: { [A]: [edit()], [B]: [edit('x')] } },
    { documentChanges: [{ textDocument: { uri: A }, edits: [edit()] }, { textDocument: { uri: B }, edits: [edit('x')] }] },
  ]) {
    assert.deepEqual(buildWorkspaceEditResult(workspaceEdit, doc), { unsupported: true, reason: 'multi_file_edit' })
  }
})

test('create, rename and delete operations are refused', () => {
  for (const op of [
    { kind: 'create', uri: B },
    { kind: 'rename', oldUri: A, newUri: B },
    { kind: 'delete', uri: B },
  ]) {
    const workspaceEdit = { documentChanges: [{ textDocument: { uri: A }, edits: [edit()] }, op] }
    assert.equal(workspaceEditReachesBeyondDocument(workspaceEdit, A), true)
    assert.equal(buildWorkspaceEditResult(workspaceEdit, doc).unsupported, true)
  }
})

test('empty edits for another file do not block a current-file fix', () => {
  assert.equal(buildWorkspaceEditResult({ changes: { [A]: [edit()], [B]: [] } }, doc).changed, true)
})

test('change annotations on a single-file edit do not make it multi-file', () => {
  const workspaceEdit = {
    changeAnnotations: { a: { label: 'rename', needsConfirmation: true } },
    documentChanges: [{ textDocument: { uri: A }, edits: [edit()] }],
  }
  assert.equal(workspaceEditReachesBeyondDocument(workspaceEdit, A), false)
})
