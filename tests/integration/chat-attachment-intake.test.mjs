import test from 'node:test'
import assert from 'node:assert/strict'

import { stageComposerAttachmentFiles } from '../../src/renderer/components/chat/chat-panel-attachment-staging.mjs'
import { planImageDownscale, resolveImageDimensionLimit } from '../../src/common/attachments/image-attachment-policy.mjs'
import { createRendererTranslator } from '../../src/renderer/i18n/index.mjs'

// Stands in for the browser decoder: files whose bytes start with "IMG WxH" decode
// to that size; anything else is undecodable.
function createFakeCodec({ resizable = true } = {}) {
  const calls = []
  return {
    calls,
    async decode(file) {
      const match = /^IMG (\d+)x(\d+)/.exec(await file.text())
      return match ? { width: Number(match[1]), height: Number(match[2]) } : null
    },
    async resize(file, plan) {
      calls.push(plan)
      return resizable ? new File([`IMG ${plan.width}x${plan.height}`], file.name, { type: 'image/png' }) : null
    },
  }
}

async function stageWith(files, options = {}) {
  const previousWindow = globalThis.window, previousReader = globalThis.FileReader
  const staged = [], notices = []
  let stageCalls = 0
  globalThis.FileReader = class {
    readAsDataURL(file) {
      file.arrayBuffer().then((bytes) => this.onload({ target: { result: `data:${file.type};base64,${Buffer.from(bytes).toString('base64')}` } }))
    }
  }
  globalThis.window = { addom: { attachments: { stage: async (_project, _thread, payloads) => {
    if (++stageCalls === options.failStageCall) throw new Error('stage_failed')
    const accepted = payloads.slice(0, options.stageBatchLimit ?? payloads.length)
    const offset = staged.length
    staged.push(...accepted)
    return { attachments: accepted.map((row, index) => ({ attachmentId: `att-${offset + index}`, fileName: row.fileName, mediaType: row.mediaType, kind: row.kind })) }
  } } } }
  try {
    await stageComposerAttachmentFiles({
      activeProjectId: 'project',
      activeThreadId: 'thread',
      t: createRendererTranslator({ locale: 'en' }),
      pushNotice: (notice) => notices.push(notice),
      ...options,
      files,
    })
  } finally {
    globalThis.window = previousWindow
    globalThis.FileReader = previousReader
  }
  return { staged, notices }
}

const anthropic = { selectedProvider: 'anthropic', selectedModel: 'claude-haiku-4-5', imageAttachmentsEnabled: true, fileAttachmentsEnabled: true }
const deepseek = { selectedProvider: 'deepseek', selectedModel: 'deepseek-flash', imageAttachmentsEnabled: false, fileAttachmentsEnabled: false }

test('large selections are staged in bounded batches without losing their tail', async () => {
  const files = Array.from({ length: 40 }, (_, index) => new File(['IMG 800x600'], `image-${index}.png`, { type: 'image/png' }))
  let attached = []
  const result = await stageWith(files, { ...anthropic, imageCodec: createFakeCodec(), stageBatchLimit: 24,
    setAttachedImages: update => { attached = update(attached) } })
  assert.equal(result.staged.length, 40)
  assert.equal(attached.length, 40)
  assert.deepEqual(attached.map(row => row.fileName), files.map(file => file.name))
})

test('a later staging failure preserves accepted attachments and shows an error', async () => {
  const files = Array.from({ length: 40 }, (_, index) => new File(['IMG 800x600'], `image-${index}.png`, { type: 'image/png' }))
  let attached = []
  const { notices } = await stageWith(files, { ...anthropic, imageCodec: createFakeCodec(), failStageCall: 2,
    setAttachedImages: update => { attached = update(attached) } })
  assert.equal(attached.length, 24)
  assert.match(notices.at(-1).text, /Could not attach/)
})

test('image dimension limits are provider data and downscaling keeps the aspect ratio', () => {
  assert.equal(resolveImageDimensionLimit({ providerId: 'anthropic', imageCount: 1 }), 8000)
  assert.equal(resolveImageDimensionLimit({ providerId: 'anthropic', imageCount: 20 }), 8000)
  assert.equal(resolveImageDimensionLimit({ providerId: 'anthropic', imageCount: 21 }), 2000)
  assert.equal(resolveImageDimensionLimit({ providerId: 'openai', imageCount: 30 }), 0)
  assert.deepEqual(planImageDownscale({ width: 1000, height: 9000, maxSidePx: 8000 }), { width: 888, height: 8000 })
  assert.equal(planImageDownscale({ width: 800, height: 600, maxSidePx: 8000 }), null)
  assert.equal(planImageDownscale({ width: 9000, height: 9000, maxSidePx: 0 }), null)
})

test('an over-limit image is downscaled to the provider limit before staging and the user is told', async () => {
  const codec = createFakeCodec()
  const { staged, notices } = await stageWith([new File(['IMG 1000x9000'], 'page.png', { type: 'image/png' })], { ...anthropic, imageCodec: codec })
  assert.deepEqual(codec.calls, [{ width: 888, height: 8000, mediaType: 'image/png' }])
  assert.equal(staged.length, 1)
  assert.equal(Buffer.from(staged[0].dataUrl.split(',')[1], 'base64').toString(), 'IMG 888x8000')
  assert.equal(notices.length, 1)
  assert.equal(notices[0].type, 'info')
  assert.match(notices[0].text, /^page\.png was resized from 1000×9000 to 888×8000 px to fit the 8000 px limit of .+\.$/)
})

test('an over-limit image that cannot be resized is refused with its size and the limit', async () => {
  const { staged, notices } = await stageWith([new File(['IMG 1000x9000'], 'page.png', { type: 'image/png' })],
    { ...anthropic, imageCodec: createFakeCodec({ resizable: false }) })
  assert.equal(staged.length, 0)
  assert.match(notices[0].text, /^page\.png was not attached because it is 1000×9000 px; the maximum for .+ is 8000 px per side\.$/)
})

test('more than 20 images in one message lowers the Anthropic limit to 2000 px per side', async () => {
  const codec = createFakeCodec()
  await stageWith([new File(['IMG 3000x1500'], 'wide.png', { type: 'image/png' })], { ...anthropic, imageCodec: codec, existingImageCount: 20 })
  assert.deepEqual(codec.calls, [{ width: 2000, height: 1000, mediaType: 'image/png' }])
})

test('an undecodable image is refused at selection time while a valid image in the same batch is staged', async () => {
  const { staged, notices } = await stageWith([
    new File([new Uint8Array([0x13, 0x37, 0x00, 0xff])], 'corrupt.png', { type: 'image/png' }),
    new File(['IMG 800x600'], 'ok.png', { type: 'image/png' }),
  ], { ...anthropic, imageCodec: createFakeCodec() })
  assert.deepEqual(staged.map((row) => row.fileName), ['ok.png'])
  assert.equal(notices.length, 1)
  assert.equal(notices[0].type, 'warning')
  assert.equal(notices[0].text, 'corrupt.png was not attached because it could not be read as an image.')
})

test('text-only routes name an oversize text file with the inline limit and an empty file with its reason', async () => {
  const { staged, notices } = await stageWith([
    new File(['x'.repeat(100 * 1024)], 'big.txt', { type: 'text/plain' }),
    new File([], 'empty.txt', { type: 'text/plain' }),
    new File(['x'.repeat(60 * 1024)], 'fits.txt', { type: 'text/plain' }),
  ], deepseek)
  assert.deepEqual(staged.map((row) => row.fileName), ['fits.txt'])
  assert.equal(notices.length, 1)
  assert.equal(notices[0].text, [
    'big.txt was not attached because it is larger than the 64 KiB limit for text attachments.',
    'empty.txt was not attached because the file is empty.',
  ].join(' '))
  assert.doesNotMatch(notices[0].text, /does not support/)
})

test('an empty file is refused with its reason even when the model accepts files', async () => {
  const { staged, notices } = await stageWith([new File([], 'empty.pdf', { type: 'application/pdf' })], { ...anthropic, imageCodec: createFakeCodec() })
  assert.equal(staged.length, 0)
  assert.equal(notices[0].text, 'empty.pdf was not attached because the file is empty.')
})

test('unsupported formats and images on a text-only model keep a per-file reason', async () => {
  const { notices } = await stageWith([
    new File(['%PDF'], 'spec.pdf', { type: 'application/pdf' }),
    new File(['IMG 10x10'], 'shot.png', { type: 'image/png' }),
  ], deepseek)
  assert.match(notices[0].text, /^spec\.pdf was not attached because .+ does not support its format\. shot\.png was not attached because .+ does not accept images\.$/)
})

test('normal files are still accepted without a notice', async () => {
  const codec = createFakeCodec()
  const { staged, notices } = await stageWith([
    new File(['IMG 800x600'], 'small.png', { type: 'image/png' }),
    new File(['hello'], 'notes.txt', { type: 'text/plain' }),
  ], { ...anthropic, imageCodec: codec })
  assert.deepEqual(staged.map((row) => [row.fileName, row.kind]), [['small.png', 'image'], ['notes.txt', 'file']])
  assert.equal(codec.calls.length, 0)
  assert.equal(notices.length, 0)
})
