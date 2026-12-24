import '../helpers/network-guard.mjs'
import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'attachment-export-integrity-'))
process.env.ADDOM_USER_DATA_PATH = root
const { closeDb, getDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, appendEvent, exportThread, importThread, listTimeline } = await import('../../src/main/workspace/workspace-store.mjs')
const { createCanonicalRootEventWriter } = await import('../../src/main/chat/canonical-root-event-writer.mjs')
const { stageAttachmentFromBytes, readCachedAttachmentBase64, resolveCachedAttachmentFilePath } = await import('../../src/main/attachments/attachment-cache.mjs')
after(() => { closeDb(); fs.rmSync(root, { recursive: true, force: true }) })

async function threadWithAttachment(name, bytes, mediaType = 'text/plain') {
  const { project, activeThread } = registerProject(path.join(root, name))
  const staged = await stageAttachmentFromBytes({ projectId: project.id, threadId: activeThread.id,
    bytes, kind: 'file', mediaType, fileName: 'sample.bin' })
  appendEvent(activeThread.id, { kind: 'user_message', role: 'user', turnId: 'turn', content: 'Inspect',
    meta: { userContentParts: [{ type: 'file', attachmentId: staged.descriptor.attachmentId, mediaType }] } })
  return { project, threadId: activeThread.id, attachmentId: staged.descriptor.attachmentId }
}

const threadCount = (projectId) => getDb().prepare('SELECT COUNT(*) AS n FROM chat_threads WHERE project_id = ?').get(projectId).n
const attachmentRowCount = () => getDb().prepare('SELECT COUNT(*) AS n FROM chat_attachments').get().n

test('maximum supported attachment survives thread export and import byte-for-byte', async () => {
  const bytes = Buffer.alloc(20 * 1024 * 1024, 0x61)
  const { project, threadId } = await threadWithAttachment('large', bytes, 'application/octet-stream')
  const exported = await exportThread(threadId)
  assert.equal(exported.attachmentCount, 1)
  assert.deepEqual(exported.missingAttachments, [])
  await assert.rejects(importThread(project.id, { ...exported, attachments: [] }), /attachments.*missing/i)
  const imported = await importThread(project.id, exported)
  const id = listTimeline(imported.thread.id, { limit: 50 }).find(event => event.kind === 'user_message').meta.userContentParts[0].attachmentId
  const read = await readCachedAttachmentBase64(id, { projectId: project.id, threadId: imported.thread.id })
  assert.equal(read.ok, true)
  assert.deepEqual(Buffer.from(read.base64, 'base64'), bytes)
})

test('a lost attachment is listed as missing, and the chat still exports and imports', async () => {
  const { project, threadId, attachmentId } = await threadWithAttachment('missing', Buffer.from('attachment'))
  const cached = await resolveCachedAttachmentFilePath(attachmentId)
  await fs.promises.unlink(cached.absolutePath)
  const exported = await exportThread(threadId)
  assert.equal(exported.attachmentCount, 0)
  assert.deepEqual(exported.missingAttachments, [{ id: attachmentId, reason: 'attachment_missing' }])
  const imported = await importThread(project.id, exported)
  assert.equal(listTimeline(imported.thread.id, { limit: 50 }).filter(event => event.kind === 'user_message').length, 1)
  // An id that is neither supplied nor listed as missing is still refused.
  await assert.rejects(importThread(project.id, { ...exported, missingAttachments: [] }), /attachments.*missing/i)
})

test('import refuses bytes that do not match the exported hash and leaves nothing behind', async () => {
  const { project, threadId } = await threadWithAttachment('tampered', Buffer.from('original attachment bytes'))
  const exported = await exportThread(threadId)
  const edited = Buffer.from('original attachment BYTES').toString('base64')
  const threadsBefore = threadCount(project.id)
  const rowsBefore = attachmentRowCount()
  await assert.rejects(importThread(project.id, { ...exported, attachments: [{ ...exported.attachments[0], data: edited }] }),
    /could not be imported/)
  const truncated = exported.attachments[0].data.slice(0, 8)
  await assert.rejects(importThread(project.id, { ...exported, attachments: [{ ...exported.attachments[0], data: truncated }] }),
    /could not be imported/)
  assert.equal(threadCount(project.id), threadsBefore)
  assert.equal(attachmentRowCount(), rowsBefore)
})

test('a message written as a canonical event reads its attachment after export and import', async () => {
  const { project, activeThread } = registerProject(path.join(root, 'canonical'))
  const staged = await stageAttachmentFromBytes({ projectId: project.id, threadId: activeThread.id,
    bytes: Buffer.from('portable attachment'), kind: 'file', mediaType: 'text/plain', fileName: 'notes.txt' })
  createCanonicalRootEventWriter({ projectId: project.id, threadId: activeThread.id, turnId: 'turn', providerId: 'openai' })
    .persistTimelineEvent('user_message', { role: 'user', content: 'Read the attachment.', meta: {
      userContentParts: [{ type: 'file', attachmentId: staged.descriptor.attachmentId, filename: 'notes.txt', mediaType: 'text/plain' }] } })
  const exported = await exportThread(activeThread.id)
  assert.ok(exported.events[0].canonical?.schemaVersion > 0)
  const imported = await importThread(project.id, exported)
  const id = listTimeline(imported.thread.id, { limit: 50 }).find(event => event.kind === 'user_message').meta.userContentParts[0].attachmentId
  assert.notEqual(id, staged.descriptor.attachmentId)
  const read = await readCachedAttachmentBase64(id, { projectId: project.id, threadId: imported.thread.id })
  assert.equal(read.ok, true)
  assert.equal(Buffer.from(read.base64, 'base64').toString(), 'portable attachment')
})
