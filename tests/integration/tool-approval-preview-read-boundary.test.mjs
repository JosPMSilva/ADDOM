import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { prepareToolApprovalInput } from '../../src/main/chat/chat-tool-step-approval.mjs'

function makeWorkspace() {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'addom-preview-boundary-')))
  const project = path.join(base, 'project')
  fs.mkdirSync(project)
  fs.writeFileSync(path.join(project, 'inside.txt'), 'INSIDE_CONTENT')
  fs.writeFileSync(path.join(base, 'outside.txt'), 'OUTSIDE_SYNTHETIC_CONTENT')
  return { base, project, outside: path.join(base, 'outside.txt') }
}

const preview = (toolName, projectFolder, toolInput) =>
  prepareToolApprovalInput({ tc: { name: toolName }, toolInput, projectFolder })

test('approval preview reads files inside the project', async () => {
  const ws = makeWorkspace()
  try {
    for (const name of ['write_file', 'edit_file', 'delete_file']) {
      const result = await preview(name, ws.project, { path: 'inside.txt', content: 'x' })
      assert.equal(result.previewPrevContent, 'INSIDE_CONTENT')
    }
    const renamed = await preview('rename_file', ws.project, { old_path: 'inside.txt', new_path: 'b.txt' })
    assert.equal(renamed.previewPrevContent, 'INSIDE_CONTENT')
  } finally {
    fs.rmSync(ws.base, { recursive: true, force: true })
  }
})

test('approval preview does not read outside the project before approval', async () => {
  const ws = makeWorkspace()
  try {
    for (const target of ['../outside.txt', ws.outside]) {
      for (const name of ['write_file', 'edit_file', 'delete_file']) {
        const result = await preview(name, ws.project, { path: target, content: 'x' })
        assert.equal(result.previewPrevContent, null, `${name} ${target}`)
      }
      const renamed = await preview('rename_file', ws.project, { old_path: target, new_path: 'b.txt' })
      assert.equal(renamed.previewPrevContent, null)
    }
  } finally {
    fs.rmSync(ws.base, { recursive: true, force: true })
  }
})

test('approval preview does not follow a project symlink to an outside file', async (t) => {
  const ws = makeWorkspace()
  try {
    try {
      fs.symlinkSync(ws.outside, path.join(ws.project, 'linked.txt'), 'file')
    } catch {
      t.skip('file symlinks are not permitted on this host')
      return
    }
    const result = await preview('write_file', ws.project, { path: 'linked.txt', content: 'x' })
    assert.equal(result.previewPrevContent, null)
  } finally {
    fs.rmSync(ws.base, { recursive: true, force: true })
  }
})

test('approval preview treats a missing target as having no previous content', async () => {
  const ws = makeWorkspace()
  try {
    const result = await preview('write_file', ws.project, { path: 'new.txt', content: 'x' })
    assert.equal(result.previewPrevContent, null)
  } finally {
    fs.rmSync(ws.base, { recursive: true, force: true })
  }
})
