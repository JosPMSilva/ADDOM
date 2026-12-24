import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-image-alpha-'))
process.env.ADDOM_USER_DATA_PATH = path.join(fixture, 'profile')
const { imageHasAlpha } = await import('../../src/main/attachments/image-alpha.mjs')
const { stageGeneratedArtifactsFromProviderOutput } = await import('../../src/main/chat/generated-artifact-contract.mjs')
const { describeGeneratedImagesForHistory } = await import('../../src/common/chat/generated-image-history-note.mjs')
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { png } = await import('./image-fixture-helpers.mjs')

after(() => { closeDb(); fs.rmSync(fixture, { recursive: true, force: true }) })

function webp(fourCc, byte) {
  const bytes = Buffer.alloc(30)
  bytes.write('RIFF', 0, 'latin1')
  bytes.write('WEBP', 8, 'latin1')
  bytes.write(fourCc, 12, 'latin1')
  bytes[20] = byte
  return bytes
}

test('alpha is read from the image bytes, and an unknown format says nothing', () => {
  assert.equal(imageHasAlpha(png(2, { metadata: true }), 'image/png'), false)
  assert.equal(imageHasAlpha(png(6), 'image/png'), true)
  assert.equal(imageHasAlpha(png(4), 'image/png'), true)
  assert.equal(imageHasAlpha(png(2, { trns: true }), 'image/png'), true)
  assert.equal(imageHasAlpha(Buffer.from([0xff, 0xd8, 0xff, 0xe0]), 'image/jpeg'), false)
  assert.equal(imageHasAlpha(webp('VP8X', 0x10), 'image/webp'), true)
  assert.equal(imageHasAlpha(webp('VP8X', 0), 'image/webp'), false)
  assert.equal(imageHasAlpha(webp('VP8 ', 0), 'image/webp'), false)
  assert.equal(imageHasAlpha(Buffer.from('89504e470d0a1a0a', 'hex'), 'image/png'), null)
  assert.equal(imageHasAlpha(png(2), 'image/gif'), null)
  assert.equal(imageHasAlpha(null, 'image/png'), null)
})

test('a native image result keeps its prompt, and a later turn hears it is opaque', async () => {
  const stage = async (name, bytes) => {
    const staged = await stageGeneratedArtifactsFromProviderOutput({ projectId: 'project-alpha', threadId: 'thread-alpha', turnId: 'turn-alpha',
      providerToolOutput: { toolCallId: name, toolName: 'image_generation', output: { status: 'completed', result: bytes.toString('base64'),
        revised_prompt: `Logo ${name}, transparent background.` } } })
    assert.equal(staged.errors.length, 0)
    return staged.artifacts[0]
  }
  const opaque = await stage('opaque', png(2, { metadata: true }))
  const clear = await stage('clear', png(6))
  assert.equal(opaque.opaque, true)
  assert.equal(opaque.prompt, 'Logo opaque, transparent background.')
  assert.equal('opaque' in clear, false)
  const note = describeGeneratedImagesForHistory([opaque, clear])
  assert.match(note, /1\. generated-image\.png, attachment_id=.*, opaque \(no transparent background\), prompt used: Logo opaque/)
  assert.match(note, /2\. generated-image\.png, attachment_id="[^"]+" \(save_attachment exports it into the project\), prompt used: Logo clear/)
})
