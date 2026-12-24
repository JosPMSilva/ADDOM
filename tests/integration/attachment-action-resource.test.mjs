import test from 'node:test'
import assert from 'node:assert/strict'

import { resolveAttachmentActionResource } from '../../src/main/attachments/attachment-action-resource.mjs'

test('attachment actions use the stored file, not its preview', async () => {
  const originalBytes = Buffer.from('original cached bytes')
  const cachedPath = 'C:/cache/diagram.png'
  const calls = []

  const result = await resolveAttachmentActionResource({
    attachmentId: 'att_1',
    previewUrl: 'file:///thumbnail.png',
    fileName: 'fallback.png',
    mediaType: 'image/png',
  }, {
    projectId: 'project_1',
    threadId: 'thread_1',
  }, {
    resolveCachedPath: async (attachmentId, scope) => {
      calls.push({ attachmentId, scope })
      return {
        ok: true,
        absolutePath: cachedPath,
        fileName: 'diagram.png',
        mediaType: 'image/png',
        kind: 'image',
      }
    },
    readFile: async (filePath) => {
      assert.equal(filePath, cachedPath)
      return originalBytes
    },
  })

  assert.deepEqual(calls, [{
    attachmentId: 'att_1',
    scope: { projectId: 'project_1', threadId: 'thread_1' },
  }])
  assert.deepEqual(result, {
    ok: true,
    path: cachedPath,
    bytes: originalBytes,
    fileName: 'diagram.png',
    mediaType: 'image/png',
    kind: 'image',
  })
})

test('an attachment of another project or thread is refused', async () => {
  const result = await resolveAttachmentActionResource({
    attachmentId: 'att_denied',
  }, {
    projectId: 'project_other',
    threadId: 'thread_other',
  }, {
    resolveCachedPath: async () => ({ ok: false, error: 'attachment_scope_violation' }),
  })

  assert.deepEqual(result, { ok: false, error: 'attachment_scope_violation' })
})
