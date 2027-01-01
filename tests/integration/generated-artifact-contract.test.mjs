import test from 'node:test'
import assert from 'node:assert/strict'

import {
  normalizeGeneratedArtifacts,
} from '../../src/main/chat/generated-artifact-contract.mjs'
import { buildHydratedAssistantMessage } from '../../src/renderer/store/chat/timeline-hydration-assistant-message.mjs'

test('one image content gets one preview with both paths retained, screenshots remain distinct', () => {
  const artifact = (id, hash, file) => ({ attachmentId: id, contentHash: hash.repeat(64), sourcePath: file,
    mediaType: 'image/png', previewUrl: `addom-attachment://attachment/${id}` })
  const result = normalizeGeneratedArtifacts([artifact('generated', 'a', '/generated/logo.png'),
    artifact('copy', 'a', '/project/logo.png'), artifact('screenshot', 'b', '/tmp/page.png')])
  assert.equal(result.length, 2)
  assert.ok(result[0].references.includes('/project/logo.png'))
  assert.equal(buildHydratedAssistantMessage({ meta: { generatedArtifacts: result } }).generatedArtifacts.length, 2)
})

test('one picture listed three ways is one picture in any order', () => {
  const bare = { attachmentId: 'a', mediaType: 'image/png', sourcePath: '/one.png', previewUrl: 'addom-attachment://attachment/a' }
  const hashed = { ...bare, contentHash: 'c'.repeat(64) }
  const copy = { ...hashed, attachmentId: 'b', sourcePath: '/two.png', previewUrl: 'addom-attachment://attachment/b' }
  for (const order of [[bare, hashed, copy], [bare, copy, hashed], [copy, bare, hashed]]) {
    const result = normalizeGeneratedArtifacts(order)
    assert.equal(result.length, 1)
    assert.ok(['/one.png', '/two.png'].every((file) => [result[0].sourcePath, ...result[0].references].includes(file)))
  }
})

test('generated artifact normalization keeps only durable safe renderer descriptors', () => {
  const artifacts = normalizeGeneratedArtifacts([{
    artifactId: 'artifact-1',
    attachmentId: 'att-1',
    toolCallId: 'image-call-1',
    toolName: 'vendor_specific_image_tool',
    sourcePath: 'C:\\workspace\\generated\\hero.png',
    kind: 'image',
    mediaType: 'image/png',
    fileName: 'hero.png',
    sizeBytes: 42,
    previewUrl: 'addom-attachment://attachment/att-1',
    rawBytes: 'must-not-survive',
  }])

  assert.deepEqual(artifacts, [{
    artifactId: 'artifact-1',
    attachmentId: 'att-1',
    toolCallId: 'image-call-1',
    toolName: 'vendor_specific_image_tool',
    sourcePath: 'C:\\workspace\\generated\\hero.png',
    kind: 'image',
    mediaType: 'image/png',
    fileName: 'hero.png',
    sizeBytes: 42,
    previewUrl: 'addom-attachment://attachment/att-1',
  }])
})

test('assistant hydration preserves generated artifact references across restart', () => {
  const generatedArtifacts = [{
    artifactId: 'generated:att-1',
    attachmentId: 'att-1',
    toolCallId: 'image-call-1',
    toolName: 'vendor_image',
    sourcePath: 'C:/workspace/generated/hero.png',
    kind: 'image',
    mediaType: 'image/png',
    fileName: 'hero.png',
    sizeBytes: 42,
    previewUrl: 'addom-attachment://attachment/att-1',
  }]
  const message = buildHydratedAssistantMessage({
    eventKey: 'event:1',
    turnId: 'turn-1',
    content: '![Hero](<C:/workspace/generated/hero.png>)',
    meta: {
      assistantMessageId: 'assistant-1',
      generatedArtifacts,
    },
  })

  assert.deepEqual(message.generatedArtifacts, generatedArtifacts)
})
