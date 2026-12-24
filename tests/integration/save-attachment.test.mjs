import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-save-attachment-'))
process.env.ADDOM_USER_DATA_PATH = path.join(fixture, 'profile')
const { registerProject, createThread } = await import('../../src/main/workspace/workspace-store.mjs')
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { stageAttachmentFromBytes, resolveCachedAttachmentFilePath } = await import('../../src/main/attachments/attachment-cache.mjs')
const { executeTool } = await import('../../src/main/tools/fs-tools.mjs')
const { resolveToolWriteArtifactMeta } = await import('../../src/main/chat/chat-tool-step.mjs')
const { resolveModeCapability } = await import('../../src/main/chat/turn-mode.mjs')
const { buildApprovalPolicyForTool } = await import('../../src/main/chat/run-command-approval-policy.mjs')
const { resolveToolApprovalPromptDecision } = await import('../../src/main/chat/tool-approval-rules.mjs')
const { createCanonicalRootEventWriter } = await import('../../src/main/chat/canonical-root-event-writer.mjs')

after(() => { closeDb(); fs.rmSync(fixture, { recursive: true, force: true }) })

test('a cached generated image exports into its thread project without protected source access', async () => {
  const projectRoot = path.join(fixture, 'project')
  fs.mkdirSync(projectRoot)
  const opened = registerProject(projectRoot)
  const projectId = opened.project.id
  const threadId = opened.activeThread.id
  const otherThreadId = createThread(projectId, 'Other thread').thread.id
  const bytes = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')
  const staged = await stageAttachmentFromBytes({ projectId, threadId, kind: 'image', mediaType: 'image/png', fileName: 'generated.png', bytes })
  assert.equal(staged.ok, true)
  const writer = createCanonicalRootEventWriter({ threadId, projectId, turnId: 'generation', providerId: 'openai', model: 'test' })
  writer.persistTimelineEvent('provider_tool_output', { role: 'assistant', content: 'Generated image', meta: {
    generatedArtifacts: [{ ...staged.descriptor, prompt: 'Wide landscape hero' }],
  } })
  const input = { attachment_id: staged.descriptor.attachmentId, path: 'assets/hero.png' }
  await assert.rejects(executeTool(projectRoot, 'save_attachment', input, { threadId: otherThreadId }), /attachment.*(?:scope|found|available)/i)
  const saved = await executeTool(projectRoot, 'save_attachment', input, { threadId })
  assert.match(saved.result, /assets\/hero.png/)
  assert.match(saved.result, /generated\.png/)
  assert.match(saved.result, /Wide landscape hero/)
  assert.deepEqual(fs.readFileSync(path.join(projectRoot, input.path)), bytes)
  const change = await resolveToolWriteArtifactMeta({ tc: { name: 'save_attachment' }, execResult: saved })
  assert.equal(change.changeType, 'created')
  assert.equal(change.contentBytes, bytes.length)
  assert.equal(change.addedLines, null)
  assert.equal(resolveModeCapability('save_attachment', 'plan').allowed, false)
  assert.equal(resolveModeCapability('save_attachment', 'thinking').allowed, false)
  for (const permissionMode of ['ask', 'autonomy', 'full_access']) {
    assert.equal(resolveToolApprovalPromptDecision({ toolName: 'save_attachment', toolInput: input, projectFolder: projectRoot, permissionMode }).action, 'approve')
  }
  await assert.rejects(executeTool(projectRoot, 'save_attachment', input, { threadId }), /already exists|EEXIST/)
  await assert.rejects(executeTool(projectRoot, 'save_attachment', input, { threadId }), /another path or pass overwrite=true/)
  const replaced = await executeTool(projectRoot, 'save_attachment', { ...input, overwrite: true }, { threadId })
  assert.equal(replaced.attachmentSave?.changeType, 'modified')
  assert.deepEqual(fs.readFileSync(path.join(projectRoot, input.path)), bytes)
  await assert.rejects(executeTool(projectRoot, 'save_attachment', { ...input, path: '../outside.png' }, { threadId, fileSystemHostFullAccess: true }), /escapes|outside/)
  await assert.rejects(executeTool(projectRoot, 'save_attachment', { ...input, path: 'hero.jpg' }, { threadId }), /extension/)
  await assert.rejects(executeTool(projectRoot, 'save_attachment', input), /thread/)
  const policy = await buildApprovalPolicyForTool({ toolName: 'save_attachment', toolInput: { ...input, path: '../outside.png' }, projectFolder: projectRoot, threadId })
  assert.equal(policy.policyDecision, 'deny')
  assert.equal(policy.hardRefusal, true)
  const cached = await resolveCachedAttachmentFilePath(input.attachment_id, { threadId })
  fs.writeFileSync(cached.absolutePath, Buffer.from('tampered'))
  await assert.rejects(executeTool(projectRoot, 'save_attachment', { ...input, path: 'tampered.png' }, { threadId }), /integrity/)
  assert.equal(fs.existsSync(path.join(projectRoot, 'tampered.png')), false)
  fs.writeFileSync(cached.absolutePath, bytes)
  const outside = path.join(fixture, 'outside')
  fs.mkdirSync(outside)
  fs.symlinkSync(outside, path.join(projectRoot, 'linked'), 'junction')
  await assert.rejects(executeTool(projectRoot, 'save_attachment', { ...input, path: 'linked/hero.png' }, { threadId }), /outside|symbolic link/)
  assert.equal(fs.existsSync(path.join(outside, 'hero.png')), false)
  await assert.rejects(executeTool(projectRoot, 'read_file', { path: cached.absolutePath }, { threadId }), { code: 'addom_data_protected' })
})

test('overwriting a text file keeps a rollback revision; a binary overwrite says none was kept', async () => {
  const { getRevision } = await import('../../src/main/memory/artifact-store.mjs')
  const projectRoot = path.join(fixture, 'project-text')
  fs.mkdirSync(projectRoot)
  const opened = registerProject(projectRoot)
  const threadId = opened.activeThread.id
  const staged = await stageAttachmentFromBytes({ projectId: opened.project.id, threadId, kind: 'file', mediaType: 'text/markdown',
    fileName: 'notes.md', bytes: Buffer.from('new notes\n') })
  fs.writeFileSync(path.join(projectRoot, 'notes.md'), 'old notes\n')
  const saved = await executeTool(projectRoot, 'save_attachment', { attachment_id: staged.descriptor.attachmentId, path: 'notes.md', overwrite: true }, { threadId })
  assert.equal(saved.prevContent, 'old notes\n')
  assert.doesNotMatch(saved.result, /no rollback copy/)
  const change = await resolveToolWriteArtifactMeta({ tc: { name: 'save_attachment' }, execResult: saved, projectFolder: projectRoot, threadId })
  assert.equal(change.changeType, 'modified')
  assert.ok(change.newRevId && change.prevRevId)
  assert.equal(getRevision(change.prevRevId).content, 'old notes\n')
  assert.equal(getRevision(change.newRevId).content, 'new notes\n')
  const image = await stageAttachmentFromBytes({ projectId: opened.project.id, threadId, kind: 'image', mediaType: 'image/png',
    fileName: 'pic.png', bytes: Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex') })
  fs.writeFileSync(path.join(projectRoot, 'pic.png'), Buffer.from('89504e470d0a1a0a00000000', 'hex'))
  const replaced = await executeTool(projectRoot, 'save_attachment', { attachment_id: image.descriptor.attachmentId, path: 'pic.png', overwrite: true }, { threadId })
  assert.equal(replaced.prevContent, null)
  assert.match(replaced.result, /no rollback copy was kept/)
})

test('an image made in this turn saves by its unique file name; a miss lists the newest attachments', async () => {
  const projectRoot = path.join(fixture, 'project-named')
  fs.mkdirSync(projectRoot)
  const opened = registerProject(projectRoot)
  const scope = { projectId: opened.project.id, threadId: opened.activeThread.id }
  const bytes = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')
  const stage = (fileName) => stageAttachmentFromBytes({ ...scope, kind: 'image', mediaType: 'image/png', fileName, bytes })
  const hero = await stage('exec-fa80eb34-0c1f.png')
  await stage('generated-image.png')
  const second = await stage('generated-image.png')
  const options = { threadId: scope.threadId }
  const byName = await executeTool(projectRoot, 'save_attachment', { attachment_id: 'exec-fa80eb34-0c1f.png', path: 'assets/hero.png' }, options)
  assert.match(byName.result, new RegExp(hero.descriptor.attachmentId))
  assert.deepEqual(fs.readFileSync(path.join(projectRoot, 'assets/hero.png')), bytes)
  const byItemId = await executeTool(projectRoot, 'save_attachment', { attachment_id: 'exec-fa80eb34-0c1f', path: 'assets/hero-copy.png' }, options)
  assert.equal(byItemId.attachmentSave.sourceAttachmentId, hero.descriptor.attachmentId)
  // Two images share a name, so the name alone saves neither; the error names both IDs.
  await assert.rejects(executeTool(projectRoot, 'save_attachment', { attachment_id: 'generated-image.png', path: 'a.png' }, options),
    (error) => error.message.includes(second.descriptor.attachmentId) && /^Attachment is not available/.test(error.message))
  assert.equal(fs.existsSync(path.join(projectRoot, 'a.png')), false)
  await assert.rejects(executeTool(projectRoot, 'save_attachment', { attachment_id: 'hero', path: 'b.png' }, options),
    /Newest attachments: generated-image\.png .*exec-fa80eb34-0c1f\.png/)
})

test('saving an opaque image says it has no transparent background; an image with alpha does not', async () => {
  const { png } = await import('./image-fixture-helpers.mjs')
  const projectRoot = path.join(fixture, 'project-alpha')
  fs.mkdirSync(projectRoot)
  const opened = registerProject(projectRoot)
  const scope = { projectId: opened.project.id, threadId: opened.activeThread.id }
  const stage = (fileName, bytes) => stageAttachmentFromBytes({ ...scope, kind: 'image', mediaType: 'image/png', fileName, bytes })
  await stage('exec-logo.png', png(2))
  await stage('exec-badge.png', png(6))
  const logo = await executeTool(projectRoot, 'save_attachment', { attachment_id: 'exec-logo.png', path: 'logo.png' }, { threadId: scope.threadId })
  assert.match(logo.result, /The image is opaque \(no alpha channel\), so it has no transparent background\./)
  const badge = await executeTool(projectRoot, 'save_attachment', { attachment_id: 'exec-badge.png', path: 'badge.png' }, { threadId: scope.threadId })
  assert.doesNotMatch(badge.result, /opaque/)
})

test('cached video descriptors retain their preview across cache lookups', async () => {
  const scope = { projectId: 'video-project', threadId: 'video-thread' }
  const { listCachedAttachmentsForThread } = await import('../../src/main/attachments/attachment-cache-records.mjs')
  const staged = await stageAttachmentFromBytes({ ...scope, kind: 'file', mediaType: 'video/webm', fileName: 'clip.webm', bytes: Buffer.from('video fixture') })
  assert.equal(staged.ok, true)
  assert.equal(staged.descriptor.kind, 'file')
  assert.match(staged.descriptor.previewUrl, /^addom-attachment:\/\/attachment\//)
  const listed = await listCachedAttachmentsForThread(scope)
  assert.equal(listed.attachments[0].mediaType, 'video/webm')
  const cached = await resolveCachedAttachmentFilePath(staged.descriptor.attachmentId, scope)
  assert.equal(cached.ok, true)
  assert.deepEqual(fs.readFileSync(cached.absolutePath), Buffer.from('video fixture'))
})
