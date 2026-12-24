import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createAttachmentPreviewResponse } from '../../src/main/attachments/attachment-preview-response.mjs'

test('attachment preview reads bytes at long paths and preserves media type', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'addom-preview-'))
  try {
    const dir = path.join(root, ...Array(7).fill('long-attachment-directory-name'))
    await fs.mkdir(dir, { recursive: true })
    const absolutePath = path.join(dir, 'preview.png')
    assert.ok(absolutePath.length > 260)
    const bytes = Buffer.from('fixture image bytes')
    await fs.writeFile(absolutePath, bytes)
    const response = await createAttachmentPreviewResponse({ ok: true, absolutePath, mediaType: 'image/png' })
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('content-type'), 'image/png')
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes)
  } finally { await fs.rm(root, { recursive: true, force: true }) }
})

test('attachment preview refuses unresolved files and handles removed cache entries', async () => {
  const denied = await createAttachmentPreviewResponse({ ok: false, absolutePath: process.cwd() })
  assert.equal(denied.status, 404)
  const missing = await createAttachmentPreviewResponse({ ok: true, absolutePath: path.join(process.cwd(), 'missing-preview-fixture.png') })
  assert.equal(missing.status, 404)
})

test('cached video previews serve byte ranges for seeking and reject invalid ranges', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'addom-video-preview-'))
  try {
    const absolutePath = path.join(root, 'clip.webm')
    const bytes = Buffer.from('0123456789')
    await fs.writeFile(absolutePath, bytes)
    const resolved = { ok: true, absolutePath, mediaType: 'video/webm' }
    const slice = await createAttachmentPreviewResponse(resolved, { headers: { range: 'bytes=2-5' } })
    assert.equal(slice.status, 206)
    assert.equal(slice.headers.get('content-range'), 'bytes 2-5/10')
    assert.equal(await slice.text(), '2345')
    const suffix = await createAttachmentPreviewResponse(resolved, { headers: { range: 'bytes=-3' } })
    assert.equal(await suffix.text(), '789')
    for (const range of ['bytes=50-', 'bytes=5-2', 'bytes=-0', 'bytes=0-1,5-6']) {
      assert.equal((await createAttachmentPreviewResponse(resolved, { headers: { range } })).status, 416)
    }
  } finally { await fs.rm(root, { recursive: true, force: true }) }
})
