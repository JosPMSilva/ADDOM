// Reading and writing the user's instruction files: revision checks and keeping the private file out of git.
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const {
  ABSENT_REVISION, InstructionFileConflictError, readInstructionFile, writeInstructionFile,
} = await import('../../src/main/chat/instruction-files.mjs')

const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'addom-instruction-files-')))
test.after(() => fs.rmSync(scratch, { recursive: true, force: true }))

const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' }).trim()
function repo(name) {
  const folder = path.join(scratch, name)
  fs.mkdirSync(folder, { recursive: true })
  git(folder, 'init', '-q')
  git(folder, 'commit', '-q', '--allow-empty', '-m', 'init')
  return folder
}
const ignoredBy = (cwd, file) => git(cwd, 'check-ignore', '-v', '--no-index', file)

test('a concurrent create or edit while staging is reported as a conflict and leaves no temporary file', async t => {
  const folder = path.join(scratch, 'concurrent')
  fs.mkdirSync(folder)
  const file = path.join(folder, 'ADDOM.md')
  const write = fs.promises.writeFile
  let outside
  t.mock.method(fs.promises, 'writeFile', async (target, ...args) => {
    await write(target, ...args)
    if (path.dirname(target) === folder && target !== file) fs.writeFileSync(file, outside)
  })
  for (outside of ['created elsewhere', 'edited elsewhere']) {
    const { revision } = await readInstructionFile('global', { userDataPath: folder })
    await assert.rejects(writeInstructionFile('global', { userDataPath: folder, content: 'mine', expectedRevision: revision }),
      error => error instanceof InstructionFileConflictError && error.current.text === outside)
    assert.equal(fs.readFileSync(file, 'utf8'), outside)
    assert.deepEqual(fs.readdirSync(folder), ['ADDOM.md'])
  }
})

test('creating the project ADDOM.md excludes it first; a second write adds no duplicate entry', async () => {
  const folder = repo('plain')
  const created = await writeInstructionFile('project', { projectFolder: folder, content: 'Use tabs.\n', expectedRevision: ABSENT_REVISION })
  assert.equal(created.git.state, 'ignored')
  assert.equal(created.git.excludeEntry, '/ADDOM.md')
  assert.match(ignoredBy(folder, 'ADDOM.md'), /info[\\/]exclude/)
  await writeInstructionFile('project', { projectFolder: folder, content: 'Use spaces.\n', expectedRevision: created.revision })
  const exclude = fs.readFileSync(path.join(folder, '.git', 'info', 'exclude'), 'utf8')
  assert.equal(exclude.split('\n').filter(line => line === '/ADDOM.md').length, 1)
  assert.equal(fs.readFileSync(path.join(folder, 'ADDOM.md'), 'utf8'), 'Use spaces.\n')
})

test('a project in a subfolder gets an entry relative to the repository root', async () => {
  const root = repo('mono')
  const folder = path.join(root, 'packages', 'app')
  fs.mkdirSync(folder, { recursive: true })
  const created = await writeInstructionFile('project', { projectFolder: folder, content: 'x\n', expectedRevision: ABSENT_REVISION })
  assert.equal(created.git.excludeEntry, '/packages/app/ADDOM.md')
  assert.match(ignoredBy(folder, 'ADDOM.md'), /packages\/app\/ADDOM\.md/)
  // A same-named file elsewhere in the repository is not covered.
  fs.writeFileSync(path.join(root, 'ADDOM.md'), 'root\n')
  assert.throws(() => ignoredBy(root, 'ADDOM.md'))
})

test('a linked worktree writes to the shared exclude file', async () => {
  const main = repo('shared')
  const linked = path.join(scratch, 'shared-wt')
  git(main, 'worktree', 'add', '-q', linked)
  const created = await writeInstructionFile('project', { projectFolder: linked, content: 'x\n', expectedRevision: ABSENT_REVISION })
  assert.equal(created.git.state, 'ignored')
  assert.match(fs.readFileSync(path.join(main, '.git', 'info', 'exclude'), 'utf8'), /^\/ADDOM\.md$/m)
  assert.equal(fs.existsSync(path.join(main, '.git', 'worktrees', 'shared-wt', 'info', 'exclude')), false)
})

test('a tracked ADDOM.md is left alone and reported as tracked', async () => {
  const folder = repo('tracked')
  fs.writeFileSync(path.join(folder, 'ADDOM.md'), 'shared on purpose\n')
  git(folder, 'add', 'ADDOM.md'); git(folder, 'commit', '-q', '-m', 'add')
  const read = await readInstructionFile('project', { projectFolder: folder })
  assert.equal(read.git.state, 'tracked')
  await writeInstructionFile('project', { projectFolder: folder, content: 'changed\n', expectedRevision: read.revision })
  assert.equal(fs.readFileSync(path.join(folder, '.git', 'info', 'exclude'), 'utf8').includes('/ADDOM.md'), false)
})

test('a folder outside git needs nothing; a stale revision is refused with the current text', async () => {
  const folder = path.join(scratch, 'no-git')
  fs.mkdirSync(folder)
  const created = await writeInstructionFile('project', { projectFolder: folder, content: 'first\n', expectedRevision: ABSENT_REVISION })
  assert.equal(created.git.state, 'no_repository')
  fs.writeFileSync(path.join(folder, 'ADDOM.md'), 'edited outside\n')
  await assert.rejects(writeInstructionFile('project', { projectFolder: folder, content: 'mine\n', expectedRevision: created.revision }),
    error => error instanceof InstructionFileConflictError && error.current.text === 'edited outside\n')
  assert.equal(fs.readFileSync(path.join(folder, 'ADDOM.md'), 'utf8'), 'edited outside\n', 'the newer file is kept')
  await assert.rejects(writeInstructionFile('agents', { projectFolder: folder, content: 'x', expectedRevision: 'nope' }),
    InstructionFileConflictError, 'creating needs the absent revision')
})

test('the global file lives in the data folder and needs no git', async () => {
  const userDataPath = path.join(scratch, 'profile')
  const created = await writeInstructionFile('global', { userDataPath, content: 'Answer briefly.\n', expectedRevision: ABSENT_REVISION })
  assert.equal(created.path, path.join(userDataPath, 'ADDOM.md'))
  const read = await readInstructionFile('global', { userDataPath })
  assert.equal(read.git, null)
  assert.equal(read.revision, created.revision)
})

test('the panel reads every file with its size and saves only from the revision it showed', async () => {
  const { readInstructionFilesForPanel, saveInstructionFileFromPanel } = await import('../../src/main/ipc-handlers/instructions.mjs')
  const folder = repo('panel')
  const userDataPath = path.join(scratch, 'panel-profile')
  fs.writeFileSync(path.join(folder, 'AGENTS.md'), 'one\ntwo\n')
  // The folder comes from ADDOM's record of the project, never from the request.
  const deps = { resolveProjectPath: ({ projectId }) => (projectId === 'p1' ? folder : ''), getUserDataPath: () => userDataPath }
  const { files } = await readInstructionFilesForPanel({ projectId: 'p1', projectFolder: '/elsewhere' }, deps)
  const byKey = Object.fromEntries(files.map(file => [file.key, file]))
  assert.equal(byKey.agents.lines, 2)
  assert.ok(byKey.agents.tokens > 0)
  assert.equal(byKey.agents.git.state, 'untracked')
  assert.equal(byKey.project.exists, false)
  assert.equal(byKey.global.exists, false)
  const created = await saveInstructionFileFromPanel({ projectId: 'p1', key: 'project', content: 'mine\n', expectedRevision: 'absent' }, deps)
  assert.equal(created.ok, true)
  assert.equal(created.git.state, 'ignored')
  const stale = await saveInstructionFileFromPanel({ projectId: 'p1', key: 'agents', content: 'x\n', expectedRevision: 'old' }, deps)
  assert.equal(stale.error, 'conflict')
  assert.equal(stale.current.text, 'one\ntwo\n', 'the conflict carries the newer text')
  assert.equal((await saveInstructionFileFromPanel({ projectId: 'nope', key: 'agents', content: 'x', expectedRevision: 'absent' }, deps)).error, 'no_project')
  const { files: noProject } = await readInstructionFilesForPanel({ projectId: 'nope' }, deps)
  assert.equal(noProject.find(file => file.key === 'agents').available, false)
})

test('a folder name with gitignore pattern characters gets an escaped entry that matches only itself', async () => {
  const root = repo('special')
  const folder = path.join(root, 'app[1]')
  const sibling = path.join(root, 'app1')
  fs.mkdirSync(folder); fs.mkdirSync(sibling)
  const created = await writeInstructionFile('project', { projectFolder: folder, content: 'x\n', expectedRevision: ABSENT_REVISION })
  assert.equal(created.git.state, 'ignored')
  assert.equal(created.git.excludeEntry, String.raw`/app\[1\]/ADDOM.md`)
  fs.writeFileSync(path.join(sibling, 'ADDOM.md'), 'y\n')
  assert.throws(() => ignoredBy(sibling, 'ADDOM.md'), 'app1/ADDOM.md is not covered by the escaped entry')
})

test('a rule that includes ADDOM.md again is not reported as ignored, and the private file is not created', async () => {
  const { instructionFileGitState } = await import('../../src/main/chat/instruction-files.mjs')
  const folder = repo('negated')
  fs.writeFileSync(path.join(folder, '.gitignore'), '!ADDOM.md\n')
  await assert.rejects(writeInstructionFile('project', { projectFolder: folder, content: 'Private.\n', expectedRevision: ABSENT_REVISION }),
    { code: 'instruction_file_not_kept_out' })
  assert.equal(fs.existsSync(path.join(folder, 'ADDOM.md')), false, 'nothing written')
  fs.writeFileSync(path.join(folder, 'ADDOM.md'), 'x\n')
  assert.equal((await instructionFileGitState(folder, 'ADDOM.md')).state, 'untracked')
  assert.match(git(folder, 'status', '--porcelain'), /\?\? ADDOM\.md/)
})

test('a link to a file outside its folder is neither read nor replaced; a link within the folder is read', async t => {
  const { readProjectContextSources } = await import('../../src/main/chat/project-context.mjs')
  const folder = path.join(scratch, 'linked')
  const outside = path.join(scratch, 'outside-secret.txt')
  fs.mkdirSync(folder, { recursive: true })
  fs.writeFileSync(outside, 'secret\n')
  try { fs.symlinkSync(outside, path.join(folder, 'AGENTS.md'), 'file') } catch (error) {
    if (['EPERM', 'EACCES'].includes(error?.code)) return t.skip('this system does not allow creating symlinks')
    throw error
  }
  const read = await readProjectContextSources({ projectFolder: folder })
  assert.deepEqual(read.find(source => source.key === 'agents'), { key: 'agents', status: 'error', error: 'links_outside_folder' })
  await assert.rejects(readInstructionFile('agents', { projectFolder: folder }), { code: 'instruction_file_outside_folder' })
  await assert.rejects(writeInstructionFile('agents', { projectFolder: folder, content: 'x\n', expectedRevision: ABSENT_REVISION }),
    { code: 'instruction_file_outside_folder' })
  assert.equal(fs.readFileSync(outside, 'utf8'), 'secret\n')

  fs.writeFileSync(path.join(folder, 'RULES.md'), 'Use tabs.\n')
  fs.symlinkSync(path.join(folder, 'RULES.md'), path.join(folder, 'ADDOM.md'), 'file')
  const inside = await readProjectContextSources({ projectFolder: folder })
  assert.equal(inside.find(source => source.key === 'project').text, 'Use tabs.\n')
  for (const key of ['project', 'global']) {
    const folders = { projectFolder: folder, userDataPath: folder }
    const { revision, linked } = await readInstructionFile(key, folders)
    assert.equal(linked, true, 'the panel knows to show a read-only file')
    await assert.rejects(writeInstructionFile(key, { ...folders, content: 'mine', expectedRevision: revision }),
      { code: 'instruction_file_linked' })
    assert.equal(fs.lstatSync(path.join(folder, 'ADDOM.md')).isSymbolicLink(), true)
    assert.equal(fs.readFileSync(path.join(folder, 'RULES.md'), 'utf8'), 'Use tabs.\n')
  }
})

test('writeInstructionFile falls back to exclusive write when hard links are unsupported and ignores cleanup EBUSY', async t => {
  const fsPromises = (await import('node:fs/promises')).default
  const folder = path.join(scratch, 'no-hardlink')
  fs.mkdirSync(folder, { recursive: true })
  t.mock.method(fsPromises, 'link', async () => {
    throw Object.assign(new Error('operation not supported'), { code: 'ENOTSUP' })
  })
  const realRm = fsPromises.rm.bind(fsPromises)
  let failedOnce = false
  t.mock.method(fsPromises, 'rm', async (target, options) => {
    if (!failedOnce && String(target).endsWith('.tmp')) {
      failedOnce = true
      throw Object.assign(new Error('resource busy'), { code: 'EBUSY' })
    }
    return realRm(target, options)
  })
  const created = await writeInstructionFile('agents', {
    projectFolder: folder,
    content: 'Keep builds clean.\n',
    expectedRevision: ABSENT_REVISION,
  })
  assert.equal(created.text, 'Keep builds clean.\n')
  assert.equal(fs.readFileSync(path.join(folder, 'AGENTS.md'), 'utf8'), 'Keep builds clean.\n')
  assert.equal(failedOnce, true)
})
