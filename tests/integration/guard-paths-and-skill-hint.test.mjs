import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { executeTool } from '../../src/main/tools/fs-tool-executor.mjs'

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'addom-guard-paths-'))
  t.after(() => fs.rm(root, { recursive: true, force: true, maxRetries: 5 }))
  await fs.mkdir(path.join(root, 'src'))
  await fs.writeFile(path.join(root, 'src', 'styles.css'), 'body {}\n')
  const fileRevisionContext = new Map()
  return { root, call: (name, input) => executeTool(root, name, input, { fileRevisionContext }) }
}

const refusedWith = (expected, root) => (error) => {
  assert.equal(error.message, expected)
  assert.equal(error.message.includes(root), false)
  return true
}

test('revision-guard refusals name the path the model gave, not the machine path', async t => {
  const { root, call } = await fixture(t)
  const unread = 'An existing file requires a prior read_file in this thread: "src/styles.css". Read it before retrying.'
  await assert.rejects(call('write_file', { path: 'src/styles.css', content: 'x' }), refusedWith(unread, root))
  await assert.rejects(call('edit_file', { path: 'src/styles.css', old_text: 'body', new_text: 'main' }), refusedWith(unread, root))
  await assert.rejects(call('apply_patch', { patch: '*** Begin Patch\n*** Update File: src/styles.css\n@@\n-body {}\n+main {}\n*** End Patch' }),
    refusedWith(unread, root))

  await call('read_file', { path: 'src/styles.css' })
  await fs.writeFile(path.join(root, 'src', 'styles.css'), 'changed {}\n')
  await assert.rejects(call('write_file', { path: 'src/styles.css', content: 'x' }),
    refusedWith('File "src/styles.css" changed since you read it; re-read it with read_file before retrying.', root))
})

test('a missed SKILL.md path points to the listed skill, or to the index when none is listed', async t => {
  const { root, call } = await fixture(t)
  await assert.rejects(call('read_file', { path: '.agents/skills/browser/SKILL.md' }),
    { message: 'File not found: .agents/skills/browser/SKILL.md. The browser skill is at addom://skills/browser/SKILL.md.' })
  await assert.rejects(call('read_file', { path: 'skills\\no-such-skill-7f3a\\SKILL.md' }),
    { message: 'File not found: skills\\no-such-skill-7f3a\\SKILL.md. No skill named no-such-skill-7f3a is listed; read addom://skills for the index.' })

  const skillDir = path.join(root, '.agents', 'skills', 'release-notes-7f3a')
  await fs.mkdir(skillDir, { recursive: true })
  await fs.writeFile(path.join(skillDir, 'SKILL.md'), '---\nname: release-notes-7f3a\ndescription: Draft release notes.\n---\nBody\n')
  await assert.rejects(call('read_file', { path: 'docs/release-notes-7f3a/SKILL.md' }),
    { message: `File not found: docs/release-notes-7f3a/SKILL.md. The release-notes-7f3a skill is at ${path.join(skillDir, 'SKILL.md')}.` })

  await assert.rejects(call('read_file', { path: 'src/missing.css' }), { message: 'File not found: src/missing.css', code: 'file_not_found' })
})
