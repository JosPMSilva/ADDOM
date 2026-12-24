import test from 'node:test'
import assert from 'node:assert/strict'

import {
  partitionAttachmentsByCapability,
  resolveAttachmentCapabilityGates,
} from '../../src/renderer/components/chat/chat-panel-helpers.mjs'

test('attachment capability gates split files and images independently', () => {
  const noFallback = resolveAttachmentCapabilityGates({
    providerId: 'groq',
    modelManifest: {
      capabilities: {
        inputModalities: ['text'],
        attachment: { supported: false, kinds: [], modalities: ['text'] },
      },
    },
    attachmentTextExtractionEnabled: true,
    attachmentTextExtractionRuntimeReady: false,
  })
  assert.equal(noFallback.imageAttachmentsEnabled, false)
  assert.equal(noFallback.fileAttachmentsEnabled, false)
  assert.equal(noFallback.attachmentsEnabled, true)

  const fallbackReady = resolveAttachmentCapabilityGates({
    providerId: 'groq',
    modelManifest: {
      capabilities: {
        inputModalities: ['text'],
        attachment: { supported: false, kinds: [], modalities: ['text'] },
      },
    },
    attachmentTextExtractionEnabled: true,
    attachmentTextExtractionRuntimeReady: true,
  })
  assert.equal(fallbackReady.imageAttachmentsEnabled, false)
  assert.equal(fallbackReady.fileAttachmentsEnabled, true)
  assert.equal(fallbackReady.attachmentsEnabled, true)

  const nativeVision = resolveAttachmentCapabilityGates({
    providerId: 'openai',
    modelManifest: {
      capabilities: {
        inputModalities: ['text', 'image', 'file'],
        attachment: { supported: true, kinds: ['image', 'pdf'], modalities: ['text', 'image', 'file'] },
      },
    },
    attachmentTextExtractionEnabled: false,
    attachmentTextExtractionRuntimeReady: false,
  })
  assert.equal(nativeVision.imageAttachmentsEnabled, true)
  assert.equal(nativeVision.fileAttachmentsEnabled, true)
  assert.equal(nativeVision.attachmentsEnabled, true)
})

test('attachment partitioning blocks only unsupported kinds for current capability gates', () => {
  const attachments = [
    { kind: 'image', mediaType: 'image/png', fileName: 'diagram.png' },
    { kind: 'file', mediaType: 'application/pdf', fileName: 'spec.pdf' },
  ]

  const fileOnly = partitionAttachmentsByCapability(attachments, {
    fileAttachmentsEnabled: true,
    imageAttachmentsEnabled: false,
  })
  assert.equal(fileOnly.allowed.length, 1)
  assert.equal(fileOnly.blocked.length, 1)
  assert.equal(fileOnly.allowed[0].fileName, 'spec.pdf')
  assert.equal(fileOnly.blocked[0].reason, 'images_disabled')

  const imagesOnly = partitionAttachmentsByCapability(attachments, {
    fileAttachmentsEnabled: false,
    imageAttachmentsEnabled: true,
  })
  assert.equal(imagesOnly.allowed.length, 1)
  assert.equal(imagesOnly.blocked.length, 1)
  assert.equal(imagesOnly.allowed[0].fileName, 'diagram.png')
  assert.equal(imagesOnly.blocked[0].reason, 'files_disabled')
})

test('each route keeps only the files it can use', () => {
  const pdfRoute = { vision: true, supportsPdf: true }
  const toolRoute = { ...pdfRoute, supportsTools: true }
  const binary = { kind: 'file', mediaType: 'application/octet-stream', fileName: 'model.dwg', sizeBytes: 900 }
  const pdf = { kind: 'file', mediaType: 'application/pdf', fileName: 'spec.pdf', sizeBytes: 900 }
  const confirmedText = { ...binary, fileName: 'teste.dxf', inlineTextValid: true }

  for (const providerId of ['openai', 'anthropic', 'gemini', 'mistral', 'openrouter']) {
    const gates = resolveAttachmentCapabilityGates({ providerId, modelManifest: pdfRoute })
    const { allowed, blocked } = partitionAttachmentsByCapability([pdf, binary, confirmedText], gates)
    assert.deepEqual(allowed.map((row) => row.fileName), ['spec.pdf', 'teste.dxf'], providerId)
    assert.deepEqual(blocked.map((row) => row.attachment.fileName), ['model.dwg'], providerId)
  }

  const withTools = resolveAttachmentCapabilityGates({ providerId: 'openai', modelManifest: toolRoute })
  assert.equal(partitionAttachmentsByCapability([binary], withTools).blocked.length, 0)
  const noNativePdf = resolveAttachmentCapabilityGates({ providerId: 'deepseek', modelManifest: { supportsTools: true } })
  assert.equal(partitionAttachmentsByCapability([pdf], noNativePdf).blocked.length, 0)
})

test('text-only routes admit PDFs for local validation and keep binary and text size gates', () => {
  for (const providerId of ['deepseek', 'lmstudio', 'ollama']) {
    const gates = resolveAttachmentCapabilityGates({ providerId, modelManifest: { vision: false, supportsPdf: false } })
    assert.equal(gates.attachmentsEnabled, true)
    const partition = partitionAttachmentsByCapability([
      { kind: 'file', mediaType: 'text/javascript', fileName: 'src/math.js', sizeBytes: 64 * 1024 },
      { kind: 'file', mediaType: 'application/octet-stream', fileName: 'script.py', sizeBytes: 20 },
      { kind: 'file', mediaType: 'application/pdf', fileName: 'document.pdf' },
      { kind: 'file', mediaType: 'text/plain', fileName: 'large.txt', sizeBytes: 64 * 1024 + 1 },
      { kind: 'file', mediaType: 'application/octet-stream', fileName: 'binary.bin' },
      { kind: 'file', mediaType: 'text/plain', fileName: 'binary.txt', inlineTextInvalid: true },
    ], gates)
    assert.deepEqual(partition.allowed.map(item => item.fileName), ['src/math.js', 'script.py', 'document.pdf'], providerId)
    assert.equal(partition.blocked.length, 3, providerId)
  }
})
