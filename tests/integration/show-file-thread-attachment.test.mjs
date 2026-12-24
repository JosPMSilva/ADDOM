import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// A stand-in profile and projects with fake files only; no real profile is read.
const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-show-attachment-'))
const projectPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-show-attachment-project-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath

const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, createThread } = await import('../../src/main/workspace/workspace-store.mjs')
const { stageAttachmentFromBytes } = await import('../../src/main/attachments/attachment-cache.mjs')
const { prepareThreadAttachmentAgentMirror } = await import('../../src/main/attachments/attachment-agent-mirror.mjs')
const { executeTool } = await import('../../src/main/tools/fs-tool-executor.mjs')
const { ADDOM_DATA_PROTECTED_MESSAGE } = await import('../../src/main/tools/addom-data-paths.mjs')
const { stageTurnFileArtifacts } = await import('../../src/main/chat/turn-file-artifacts.mjs')
const { disposeFileToolWorker } = await import('../../src/main/tools/file-tools-worker-runner.mjs')

test.after(() => {
  disposeFileToolWorker()
  try { closeDb() } catch { /* best-effort test cleanup */ }
  for (const target of [projectPath, userDataPath]) {
    try { fs.rmSync(target, { recursive: true, force: true, maxRetries: 5 }) } catch { /* best-effort test cleanup */ }
  }
})

const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex')
const refused = (promise) => assert.rejects(promise, (error) => error.message === ADDOM_DATA_PROTECTED_MESSAGE)

async function threadWithImage(projectId, threadId, fileName) {
  const staged = await stageAttachmentFromBytes({
    projectId, threadId, turnId: 'upload', kind: 'image', mediaType: 'image/png', fileName, bytes: PNG,
  })
  const mirror = await prepareThreadAttachmentAgentMirror({ projectId, threadId })
  const copy = mirror.attachments.find((item) => item.attachmentId === staged.descriptor.attachmentId)
  return { attachmentId: staged.descriptor.attachmentId, copyPath: copy.absolutePath }
}

test('show_file shows the current thread\'s attachment copy and stages it as that attachment', async () => {
  const opened = registerProject(projectPath)
  const projectId = opened.project.id
  const threadId = opened.activeThread.id
  const own = await threadWithImage(projectId, threadId, 'scene.png')

  const shown = await executeTool(projectPath, 'show_file', { path: own.copyPath, caption: 'Your image' },
    { fileRevisionContext: new Map(), threadId })
  const result = typeof shown.result === 'string' ? JSON.parse(shown.result) : shown.result
  assert.equal(result.status, 'shown')
  assert.equal(result.attachmentId, own.attachmentId)

  const artifacts = await stageTurnFileArtifacts({
    projectFolder: projectPath, projectId, threadId, turnId: 'answer',
    turnToolResults: [{ toolName: 'show_file', input: { path: own.copyPath, caption: 'Your image' } }],
  })
  assert.equal(artifacts.length, 1)
  assert.equal(artifacts[0].attachmentId, own.attachmentId, 'the existing attachment is shown, not a new copy')
  assert.equal(artifacts[0].toolName, 'show_file')
  assert.equal(artifacts[0].caption, 'Your image')
})

test('show_file still refuses another thread\'s copy and the rest of the data folder', async () => {
  const opened = registerProject(projectPath)
  const projectId = opened.project.id
  const threadId = opened.activeThread.id
  const other = createThread(projectId, 'Other')
  const otherThreadId = other.id || other.thread?.id
  const foreign = await threadWithImage(projectId, otherThreadId, 'other.png')
  const options = () => ({ fileRevisionContext: new Map(), threadId, fileSystemHostFullAccess: true })

  await refused(executeTool(projectPath, 'show_file', { path: foreign.copyPath }, options()))
  const loose = path.join(userDataPath, 'loose.png')
  fs.writeFileSync(loose, PNG)
  await refused(executeTool(projectPath, 'show_file', { path: loose }, options()))
  // Read grants other than attachments stay read-only grants.
  const plans = path.join(userDataPath, 'managed-plans', 'scope')
  fs.mkdirSync(plans, { recursive: true })
  fs.writeFileSync(path.join(plans, 'diagram.png'), PNG)
  await refused(executeTool(projectPath, 'show_file', { path: path.join(plans, 'diagram.png') }, options()))

  const artifacts = await stageTurnFileArtifacts({
    projectFolder: projectPath, projectId, threadId, turnId: 'answer',
    turnToolResults: [{ toolName: 'show_file', input: { path: foreign.copyPath } }],
  })
  assert.deepEqual(artifacts, [])
})

test('show_file refuses relative and alternate-spelling mirror paths when the project contains userData', async () => {
  const ancestorProject = path.dirname(userDataPath)
  const opened = registerProject(ancestorProject)
  const projectId = opened.project.id
  const threadId = opened.activeThread.id
  const other = createThread(projectId, 'Other ancestor thread')
  const otherThreadId = other.id || other.thread?.id
  const own = await threadWithImage(projectId, threadId, 'mine.png')
  const foreign = await threadWithImage(projectId, otherThreadId, 'secret.png')
  const relForeign = path.relative(ancestorProject, foreign.copyPath)
  const relOwn = path.relative(ancestorProject, own.copyPath)
  assert.equal(path.isAbsolute(relForeign), false)

  await refused(executeTool(ancestorProject, 'show_file', { path: relForeign },
    { fileRevisionContext: new Map(), threadId }))
  if (process.platform === 'win32') {
    await refused(executeTool(ancestorProject, 'show_file', { path: `\\\\?\\${foreign.copyPath}` },
      { fileRevisionContext: new Map(), threadId }))
  }

  // Own attachment via relative path still resolves cleanly to the existing attachment.
  const shown = await executeTool(ancestorProject, 'show_file', { path: relOwn, caption: 'Relative own' },
    { fileRevisionContext: new Map(), threadId })
  const result = typeof shown.result === 'string' ? JSON.parse(shown.result) : shown.result
  assert.equal(result.status, 'shown')
  assert.equal(result.attachmentId, own.attachmentId)

  // Artifact staging refuses both relative show_file and inline Markdown pointing at another thread's mirror copy.
  const foreignArtifacts = await stageTurnFileArtifacts({
    projectFolder: ancestorProject, projectId, threadId, turnId: 'answer',
    assistantText: `![leak](${relForeign.replace(/\\/g, '/')})`,
    turnToolResults: [{ toolName: 'show_file', input: { path: relForeign } }],
  })
  assert.deepEqual(foreignArtifacts, [])

  const ownArtifacts = await stageTurnFileArtifacts({
    projectFolder: ancestorProject, projectId, threadId, turnId: 'answer',
    turnToolResults: [{ toolName: 'show_file', input: { path: relOwn, caption: 'Relative own' } }],
  })
  assert.equal(ownArtifacts.length, 1)
  assert.equal(ownArtifacts[0].attachmentId, own.attachmentId)
})
