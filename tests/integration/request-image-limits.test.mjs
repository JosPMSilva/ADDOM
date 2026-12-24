import './renderer-locales-fixture.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { prepareRequestImages } from '../../src/main/attachments/request-image-limits.mjs'
import { executeProviderModelStream } from '../../src/main/chat/chat-stream-model-step.mjs'
import { hydrateHistoryAttachmentsForModel } from '../../src/main/chat/chat-attachment-parts.mjs'
import { createRendererTranslator } from '../../src/renderer/i18n/index.mjs'
import { formatRequestImageNotice } from '../../src/renderer/components/chat/request-image-notice-copy.mjs'

const result = { text: 'done', toolCalls: [], usage: null, stopReason: 'stop' }
const image = (id, width = 3000) => ({ type: 'image', image: id, mediaType: 'image/png', filename: `${id}.png`, width })
const codec = {
  decode: async part => ({ width: part.width, height: part.width / 2 }),
  resize: async (_decoded, size) => ({ image: `resized:${size.width}x${size.height}`, mediaType: 'image/png' }),
}

test('a tool image counts toward the request limit and only the outgoing copy is resized', async () => {
  const media = { type: 'media', data: 'original', mediaType: 'image/png', width: 3000 }
  const output = { type: 'content', value: [{ type: 'text', text: 'Read image' }, media] }
  const history = [{ role: 'user', content: Array.from({ length: 20 }, (_, i) => image(String(i))) },
    { role: 'tool', content: [{ type: 'tool-result', output }] }]
  const outgoing = await prepareRequestImages(history, { providerId: 'anthropic', imageCodec: codec })
  assert.equal(outgoing[0].content[0].image, 'resized:2000x1000')
  assert.deepEqual(outgoing[1].content[0].output.value, [output.value[0], { ...media, data: 'resized:2000x1000' }])
  assert.equal(media.data, 'original')
})

test('the model step revalidates older images at image 21 and leaves persisted history intact', async () => {
  const history = Array.from({ length: 21 }, (_, i) => ({ role: 'user', content: [image(String(i))] }))
  const original = structuredClone(history)
  let outgoing
  const notices = []
  await executeProviderModelStream({
    providerId: 'anthropic', model: 'claude-test', history, imageCodec: codec,
    sendNotice: notice => notices.push(notice),
    createStreamWithTools: async (_provider, _key, messages) => { outgoing = messages; return result },
  })
  assert.ok(outgoing.every(row => row.content[0].image === 'resized:2000x1000'))
  assert.deepEqual(history, original)
  assert.equal(notices[0].meta.resized.length, 21)
  assert.match(notices[0].meta.imageResizeKey, /^[a-f0-9]{64}$/)
  let repeated, changed
  await prepareRequestImages(history, { providerId: 'anthropic', modelId: 'claude-test', imageCodec: codec, onNotice: notice => { repeated = notice } })
  await prepareRequestImages([...history, { role: 'user', content: [image('new-image')] }], { providerId: 'anthropic', modelId: 'claude-test', imageCodec: codec, onNotice: notice => { changed = notice } })
  assert.equal(repeated.meta.imageResizeKey, notices[0].meta.imageResizeKey)
  assert.notEqual(changed.meta.imageResizeKey, repeated.meta.imageResizeKey)
})

test('restored images and a changed upstream route use the request count, not the last selection count', async () => {
  const history = [{ role: 'user', content: Array.from({ length: 20 }, (_, i) => image(String(i))) }]
  assert.equal(await prepareRequestImages(history, { providerId: 'anthropic', imageCodec: codec }), history)
  assert.equal(await prepareRequestImages(history, { providerId: 'openai', imageCodec: codec }), history)
  const restored = JSON.parse(JSON.stringify([...history, { role: 'user', content: [image('latest')] }]))
  const outgoing = await prepareRequestImages(restored, { providerId: 'openrouter', modelId: 'anthropic/claude-test', imageCodec: codec })
  assert.equal(outgoing[0].content[0].image, 'resized:2000x1000')
  assert.equal(restored[0].content[0].image, '0')
})

test('an invalid restored image refuses before the provider is called, with a named notice', async () => {
  let requested = false
  const notices = []
  await assert.rejects(executeProviderModelStream({
    providerId: 'anthropic', history: [{ role: 'user', content: [image('broken')] }],
    imageCodec: { decode: async () => null }, sendNotice: notice => notices.push(notice),
    createStreamWithTools: async () => { requested = true; return result },
  }), { code: 'attachment_image_invalid' })
  assert.equal(requested, false)
  assert.deepEqual(notices[0].meta.rejected, [{ fileName: 'broken.png', reason: 'image_undecodable' }])
})

test('the real codec validates supported rasters, resizes tall images and rejects header-only data', async () => {
  for (const format of ['png', 'jpeg', 'webp', 'gif', 'avif']) {
    const bytes = await sharp({ create: { width: 12, height: 8, channels: 3, background: 'white' } }).toFormat(format).toBuffer()
    const history = [{ role: 'user', content: [{ type: 'image', image: bytes.toString('base64'), mediaType: `image/${format}` }] }]
    assert.equal(await prepareRequestImages(history, { providerId: 'anthropic' }), history, format)
  }
  const tall = await sharp({ create: { width: 1000, height: 9000, channels: 3, background: 'white' } }).png().toBuffer()
  const history = [{ role: 'user', content: [{ type: 'image', image: tall.toString('base64'), mediaType: 'image/png' }] }]
  const outgoing = await prepareRequestImages(history, { providerId: 'anthropic' })
  const metadata = await sharp(Buffer.from(outgoing[0].content[0].image, 'base64')).metadata()
  assert.equal(metadata.width, 888); assert.equal(metadata.height, 8000)
  assert.equal(history[0].content[0].image, tall.toString('base64'))
  const corrupt = Buffer.concat([tall.subarray(0, 33), Buffer.from('invalid pixel data')])
  await assert.rejects(prepareRequestImages([{ role: 'user', content: [{ type: 'image', image: corrupt, mediaType: 'image/png' }] }], {
    providerId: 'anthropic',
  }), { code: 'attachment_image_invalid' })
})

test('a failed resize does not drop an image or send the original over the hard limit', async () => {
  const history = [{ role: 'user', content: [image('large', 9000)] }]
  await assert.rejects(prepareRequestImages(history, {
    providerId: 'anthropic', imageCodec: { ...codec, resize: async () => null },
  }), { code: 'attachment_image_invalid' })
  assert.equal(history[0].content[0].image, 'large')
})

test('legacy restored images keep the filename for localized request notices', async () => {
  assert.equal(formatRequestImageNotice(null), '')
  assert.equal(formatRequestImageNotice({ noticeType: 'provider_retry' }), '')
  const hydrated = await hydrateHistoryAttachmentsForModel([{ role: 'user', content: [{
    type: 'image', filename: 'screenshot.png', mediaType: 'image/png', image: 'broken',
  }] }])
  assert.equal(hydrated[0].content[0].filename, 'screenshot.png')
  const t = createRendererTranslator({ locale: 'pt-BR' })
  const refusal = formatRequestImageNotice({ noticeType: 'image_request_rejected', rejected: [{
    fileName: 'screenshot.png', reason: 'image_undecodable',
  }] }, t)
  assert.match(refusal, /solicitação não foi enviada.*screenshot\.png/)
  assert.match(refusal, /Remova ou substitua/)
  const resize = formatRequestImageNotice({ noticeType: 'image_request_resized', modelLabel: 'Claude', resized: [{
    fileName: 'screenshot.png', width: 3000, height: 1500, toWidth: 2000, toHeight: 1000, limit: 2000,
  }] }, t)
  assert.match(resize, /1 imagem redimensionada.*Claude.*2000/)
})
