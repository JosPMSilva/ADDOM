import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-turn-baseline-data-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath
const { normalizeApplyPatchInput } = await import('../../src/main/tools/apply-patch-core.mjs')
const { executeTool } = await import('../../src/main/tools/fs-tools.mjs')
const { resolveToolWriteArtifactMeta, takeShellWriteSnapshot, detectShellWriteArtifactChanges } = await import('../../src/main/chat/chat-tool-step.mjs')
const { recordWrite, getRevision, getLatestRevision, getTurnBaselineContent } = await import('../../src/main/memory/artifact-store.mjs')
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { readFileBeforeGitRestore } = await import('../../src/main/tools/git-restore-previous-content.mjs')
const turn = { threadId: 'baseline-caller-thread', turnId: 'baseline-caller-turn' }

function removeFixture(root, prefix) {
  const resolved = path.resolve(root)
  assert.equal(path.dirname(resolved), path.resolve(os.tmpdir()))
  assert.ok(path.basename(resolved).startsWith(prefix))
  fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 12, retryDelay: 250 })
}

function project(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-turn-baseline-project-'))
  t.after(() => { closeDb(); removeFixture(root, 'addom-turn-baseline-project-') })
  return root
}

test.after(() => { closeDb(); removeFixture(userDataPath, 'addom-turn-baseline-data-') })

async function applyTool(root, name, input) {
  const fileRevisionContext = new Map()
  const paths = name === 'apply_patch'
    ? normalizeApplyPatchInput({ toolInput: input }).operations.flatMap(entry => [entry.path, entry.newPath].filter(Boolean))
    : name === 'write_file' ? [input.path] : []
  for (const filePath of paths) {
    const abs = path.resolve(root, filePath)
    if (fs.existsSync(abs)) {
      const readInput = fs.statSync(abs).size > 1_048_576 ? { path: filePath, start_line: 1, end_line: 1 } : { path: filePath }
      await executeTool(root, 'read_file', readInput, { fileRevisionContext })
    }
  }
  const execResult = await executeTool(root, name, input, { ...turn, fileRevisionContext })
  const meta = await resolveToolWriteArtifactMeta({ tc: { name }, projectFolder: root, toolInput: input, execResult, ...turn })
  return { execResult, meta }
}

function baseline(root, filePath) {
  closeDb() // Evidence must survive reopening, rather than rely on in-memory state.
  return getTurnBaselineContent(root, filePath, turn.turnId)
}

test('write_file records a proven missing file as an empty turn baseline', async (t) => {
  const root = project(t)
  const { execResult } = await applyTool(root, 'write_file', { path: 'created.txt', content: 'new content\n' })
  assert.equal(execResult.prevContent, '')
  assert.equal(baseline(root, 'created.txt'), '')
  await applyTool(root, 'write_file', { path: 'created.txt', content: 'later content\n' })
  assert.equal(baseline(root, 'created.txt'), '')
})

test('oversized previous content stays unknown instead of becoming an empty baseline', async (t) => {
  const root = project(t)
  fs.writeFileSync(path.join(root, 'large.txt'), 'x'.repeat(1_048_577))
  const { execResult } = await applyTool(root, 'write_file', { path: 'large.txt', content: 'small\n' })
  assert.equal(execResult.prevContent, null)
  assert.equal(baseline(root, 'large.txt'), null)
  await applyTool(root, 'write_file', { path: 'large.txt', content: 'second\n' })
  assert.equal(baseline(root, 'large.txt'), null)
})

test('rename_file records each actual path baseline while the row compares source content', async (t) => {
  const root = project(t)
  fs.writeFileSync(path.join(root, 'old.txt'), 'source content\n')
  const { meta } = await applyTool(root, 'rename_file', { old_path: 'old.txt', new_path: 'new.txt' })
  assert.equal(baseline(root, 'new.txt'), '')
  assert.equal(baseline(root, 'old.txt'), 'source content\n')
  assert.equal(meta.addedLines, 0)
  assert.equal(meta.removedLines, 0)
  assert.equal(meta.diffText, '')
})

for (const destination of [null, 'destination content\n']) {
  test(`apply_patch move records both paths with ${destination === null ? 'a missing' : 'an overwritten'} destination`, async (t) => {
    const root = project(t)
    fs.writeFileSync(path.join(root, 'old.txt'), 'source content\n')
    if (destination !== null) fs.writeFileSync(path.join(root, 'new.txt'), destination)
    const patch = '*** Begin Patch\n*** Update File: old.txt\n*** Move to: new.txt\n@@ -1,1 +1,1 @@\n-source content\n+new content\n*** End Patch'
    const { meta } = await applyTool(root, 'apply_patch', { patch })
    assert.equal(baseline(root, 'new.txt'), destination ?? '')
    assert.equal(baseline(root, 'old.txt'), 'source content\n')
    assert.equal(getLatestRevision(root, 'old.txt').content, '')
    assert.equal(meta.addedLines, 1)
    assert.equal(meta.removedLines, 1)
    assert.ok(meta.diffText.includes('-source content'))
    assert.ok(meta.diffText.includes('+new content'))
  })
}

for (const before of [null, 'actual disk\n']) {
  test(`rollback as first mutation records origin and ${before === null ? 'a missing' : 'the actual disk'} baseline`, async (t) => {
    const root = project(t)
    const revision = recordWrite({ project: root, filePath: 'restore.txt', newContent: 'old revision\n', prevContent: '', source: 'ai_write', turnId: 'prior-turn' })
    if (before !== null) fs.writeFileSync(path.join(root, 'restore.txt'), before)
    const { meta } = await applyTool(root, 'rollback_file', { path: 'restore.txt', revision_id: revision.newRevId })
    assert.equal(baseline(root, 'restore.txt'), before ?? '')
    const latest = getLatestRevision(root, 'restore.txt')
    assert.equal(latest.origin_thread_id, turn.threadId)
    assert.equal(latest.origin_turn_id, turn.turnId)
    assert.equal(meta.turnNetFromBaseline, true)
    assert.equal(meta.turnNetAddedLines, 1)
    assert.equal(meta.turnNetRemovedLines, before === null ? 0 : 1)
    assert.equal(meta.addedLines, 1)
    assert.equal(meta.removedLines, before === null ? 0 : 1)
    assert.ok(meta.diffText.includes('+old revision'))
    if (before !== null) assert.ok(meta.diffText.includes('-actual disk'))
    assert.equal(getRevision(latest.id).content, 'old revision\n')
  })
}

test('shell creation and rename preserve separate path baselines', async (t) => {
  const root = project(t)
  const createCommand = 'Set-Content -Path "created.txt" -Value "hello"'
  const beforeCreate = await takeShellWriteSnapshot(root, { commandText: createCommand })
  fs.writeFileSync(path.join(root, 'created.txt'), 'hello\n')
  const created = await detectShellWriteArtifactChanges({ projectFolder: root, beforeSnapshot: beforeCreate, commandText: createCommand, ...turn })
  assert.equal(created.diagnostics.status, 'hydrated')
  assert.equal(baseline(root, 'created.txt'), '')
  const renameCommand = 'Move-Item -Path "created.txt" -Destination "renamed.txt"'
  const beforeRename = await takeShellWriteSnapshot(root, { commandText: renameCommand })
  fs.renameSync(path.join(root, 'created.txt'), path.join(root, 'renamed.txt'))
  const renamed = await detectShellWriteArtifactChanges({ projectFolder: root, beforeSnapshot: beforeRename, commandText: renameCommand, ...turn })
  assert.equal(renamed.diagnostics.status, 'hydrated')
  assert.equal(baseline(root, 'renamed.txt'), '')
  assert.equal(baseline(root, 'created.txt'), '') // The same turn originally created it.
  assert.equal(renamed.changes[0].addedLines, 0)
  assert.equal(renamed.changes[0].removedLines, 0)
})

test('Git restore of a missing tracked file records an empty baseline and positive additions', async (t) => {
  const root = project(t)
  const git = (args) => execFileSync('git', args, { cwd: root, stdio: 'pipe' })
  git(['init', '-q'])
  git(['config', 'user.email', 'fixture@addom.local'])
  git(['config', 'user.name', 'Fixture'])
  git(['config', 'core.autocrlf', 'false'])
  fs.writeFileSync(path.join(root, 'tracked.txt'), 'tracked content\n')
  git(['add', '.'])
  git(['commit', '-q', '-m', 'fixture'])
  fs.unlinkSync(path.join(root, 'tracked.txt'))
  const { meta } = await applyTool(root, 'git_checkout_file', { path: 'tracked.txt' })
  assert.equal(baseline(root, 'tracked.txt'), '')
  assert.equal(meta.turnNetFromBaseline, true)
  assert.equal(meta.turnNetAddedLines, 1)
  assert.equal(meta.turnNetRemovedLines, 0)
})

test('Git restore snapshots preserve unknown oversized and non-file content', async (t) => {
  const root = project(t)
  fs.writeFileSync(path.join(root, 'large.txt'), 'x'.repeat(2 * 1024 * 1024 + 1))
  fs.mkdirSync(path.join(root, 'folder'))
  assert.equal(await readFileBeforeGitRestore(root, 'absent.txt'), '')
  assert.equal(await readFileBeforeGitRestore(root, 'large.txt'), null)
  assert.equal(await readFileBeforeGitRestore(root, 'folder'), null)
})
