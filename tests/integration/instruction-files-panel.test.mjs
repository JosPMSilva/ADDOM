// The Memory panel's Instructions tab: what main returns for each file, how saves are recorded, and
// how the tab follows the disk under unsaved edits.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const { readInstructionFilesForPanel, saveInstructionFileFromPanel } = await import('../../src/main/ipc-handlers/instructions.mjs')
const { ABSENT_REVISION } = await import('../../src/main/chat/instruction-files.mjs')
const { resolveProjectContextRoom } = await import('../../src/main/chat/project-context-room.mjs')
const view = await import('../../src/renderer/components/memory/instruction-files-view.mjs')

const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'addom-instruction-panel-')))
test.after(() => fs.rmSync(scratch, { recursive: true, force: true }))

function setup(name) {
  const project = path.join(scratch, name, 'project')
  const userData = path.join(scratch, name, 'data')
  fs.mkdirSync(project, { recursive: true })
  fs.mkdirSync(userData, { recursive: true })
  const changes = new Map()
  const deps = {
    resolveProjectPath: () => project,
    getUserDataPath: () => userData,
    getSettings: () => ({}),
    readChange: (filePath) => changes.get(filePath) || null,
    recordChange: (change) => changes.set(change.filePath, { ...change, at: 1 }),
  }
  return { project, userData, deps, changes }
}

test('read returns each file, its size and the load the next reply carries', async () => {
  const { project, deps } = setup('read')
  fs.writeFileSync(path.join(project, 'AGENTS.md'), 'Run bun test.\nLint first.\n')
  const result = await readInstructionFilesForPanel({ projectId: 'p1' }, deps)
  const byKey = Object.fromEntries(result.files.map((file) => [file.key, file]))
  assert.deepEqual(result.files.map((file) => file.key), ['global', 'agents', 'project'])
  assert.equal(byKey.global.exists, false)
  assert.equal(byKey.agents.exists, true)
  assert.equal(byKey.agents.lines, 2)
  assert.ok(byKey.agents.tokens > 0)
  assert.equal(result.load.files, 1)
  // the load is the whole block the turn sends, so it is larger than the file alone
  assert.ok(result.load.tokens > byKey.agents.tokens)
  assert.equal(result.load.roomTokens, 0, 'no route given, no room')
  assert.equal(result.load.warnShare, 0.1)
})

test('without a project only the global file is available', async () => {
  const { deps } = setup('no-project')
  const result = await readInstructionFilesForPanel({}, { ...deps, resolveProjectPath: () => '' })
  assert.deepEqual(result.files.map((file) => [file.key, file.available]), [['global', true], ['agents', false], ['project', false]])
  assert.deepEqual(await saveInstructionFileFromPanel({ key: 'agents', content: 'x', expectedRevision: ABSENT_REVISION }, { ...deps, resolveProjectPath: () => '' }),
    { ok: false, error: 'no_project' })
})

test('a save records the user as the writer; an edit outside ADDOM reads as outside', async () => {
  const { deps } = setup('save')
  const saved = await saveInstructionFileFromPanel({ key: 'global', content: 'Answer briefly.\n', expectedRevision: ABSENT_REVISION }, deps)
  assert.equal(saved.ok, true)
  let global = (await readInstructionFilesForPanel({}, deps)).files[0]
  assert.equal(global.lastChange.actor, 'user')
  fs.writeFileSync(global.path, 'Answer at length.\n')
  global = (await readInstructionFilesForPanel({}, deps)).files[0]
  assert.deepEqual(global.lastChange, { actor: 'outside' })
})

test('a save against a stale revision returns the file on disk and writes nothing', async () => {
  const { deps } = setup('conflict')
  const first = await saveInstructionFileFromPanel({ key: 'global', content: 'One.\n', expectedRevision: ABSENT_REVISION }, deps)
  const stale = await saveInstructionFileFromPanel({ key: 'global', content: 'Two.\n', expectedRevision: ABSENT_REVISION }, deps)
  assert.equal(stale.ok, false)
  assert.equal(stale.error, 'conflict')
  assert.equal(stale.current.text, 'One.\n')
  assert.equal(stale.current.revision, first.revision)
  const unknown = await saveInstructionFileFromPanel({ key: 'other', content: 'x' }, deps)
  assert.deepEqual(unknown, { ok: false, error: 'unknown_file' })
})

test('the room is the compaction point, capped by the usable input window', () => {
  const room = resolveProjectContextRoom({ providerId: 'openai', model: 'gpt-test', authMethod: 'api_key',
    modelContext: { limitTokens: 200_000, maxOutputTokens: 16_000 }, providerRuntimeSettings: { openai: { autoCompactTokenLimit: 50_000 } } })
  assert.equal(room, 50_000)
  const capped = resolveProjectContextRoom({ providerId: 'openai', model: 'gpt-test', authMethod: 'api_key',
    modelContext: { limitTokens: 40_000, maxOutputTokens: 8_000 }, providerRuntimeSettings: { openai: { autoCompactTokenLimit: 500_000 } } })
  assert.ok(capped > 0 && capped < 40_000)
})

test('a clean editor follows the disk; unsaved edits turn into a conflict or a deletion', () => {
  const disk = { key: 'project', exists: true, revision: 'r1', text: 'A\n' }
  const opened = view.openedFile(disk)
  assert.equal(view.followDisk(opened, { ...disk, revision: 'r2', text: 'B\n' }).opened.text, 'B\n')
  const dirty = { ...opened, draft: 'A\nmine\n' }
  assert.equal(view.followDisk(dirty, disk).state, 'dirty')
  assert.equal(view.followDisk(dirty, { ...disk, revision: 'r2', text: 'B\n' }).state, 'conflict')
  assert.equal(view.followDisk(dirty, { key: 'project', exists: false, revision: ABSENT_REVISION, text: '' }).state, 'deleted')
  // a file being created keeps its empty draft
  const creating = { ...view.openedFile({ exists: false, revision: ABSENT_REVISION }), draft: '' }
  assert.equal(view.followDisk(creating, { exists: false, revision: ABSENT_REVISION }).opened.draft, '')
  assert.equal(view.instructionFileView({ exists: false }, view.openedFile({ exists: false }), 'clean'), 'missing')
  assert.equal(view.instructionFileView({ exists: false }, creating, 'clean'), 'editor')
  assert.equal(view.instructionFileView({ error: 'instruction_file_too_large' }), 'error')
})

test('a save acknowledges only the submitted draft, even when the next edit clears the text', () => {
  const disk = { exists: true, revision: 'r2', text: 'submitted' }
  for (const draft of ['submitted', 'still typing', '']) {
    const saved = view.afterInstructionSave({ text: 'old', draft }, disk.text, disk.revision)
    assert.equal(saved.opened.draft ?? saved.opened.text, draft)
    assert.equal(saved.opened.revision, 'r2')
    assert.equal(view.followDisk(saved.opened, disk).state, draft === disk.text ? 'clean' : 'dirty')
  }
})

test('pills follow git state, and the load warns above its share', () => {
  assert.deepEqual(view.instructionFilePill({ key: 'project', exists: true, git: { state: 'ignored' } })[1], 'kept out of git')
  assert.equal(view.instructionFilePill({ key: 'project', exists: true, git: { state: 'tracked' } })[2], 'warn')
  assert.equal(view.instructionFilePill({ key: 'agents', exists: true, git: { state: 'untracked' } })[1], 'not in git yet')
  assert.equal(view.instructionFilePill({ key: 'global', exists: true }), null)
  assert.equal(view.instructionLoad({ files: 2, tokens: 8_000, roomTokens: 70_000, warnShare: 0.1 }).over, true)
  assert.equal(view.instructionLoad({ files: 2, tokens: 5_000, roomTokens: 70_000, warnShare: 0.1 }).over, false)
  assert.equal(view.instructionLoad({ files: 2, tokens: 5_000, roomTokens: 0, warnShare: 0.1 }).share, null)
  const model = view.instructionLastChange({ actor: 'model', at: 5, threadId: 't', projectId: 'p', threadTitle: 'Rules' })
  assert.deepEqual(model.target, { projectId: 'p', threadId: 't' })
  assert.equal(view.instructionLastChange({ actor: 'model', at: 5 }).target, null, 'a deleted thread gets no link')
})
