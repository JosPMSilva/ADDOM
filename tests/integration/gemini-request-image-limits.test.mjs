import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { randomBytes } from 'node:crypto'
import { resolveProviderAdapter } from '../../src/main/api-clients/ai-provider-adapter-core.mjs'
import { createGeminiImageLimitFetch } from '../../src/main/attachments/request-image-limits.mjs'

const response = () => new Response(JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text: 'ok' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 } }), { headers: { 'content-type': 'application/json' } })
const file = data => ({ type: 'file', data: { type: 'data', data }, mediaType: 'image/png' })

test('Gemini SDK payload combines retained inline images, system text and tools under 20 MB', async () => {
  const data = await sharp(randomBytes(1000 * 1000 * 3), { raw: { width: 1000, height: 1000, channels: 3 } }).png().toBuffer()
  assert.ok(data.length * 4 / 3 < 20_000_000)
  const original = Buffer.from(data)
  let outgoing, calls = 0
  const notices = []
  const model = resolveProviderAdapter('gemini').buildModel({
    apiKey: 'fixture', modelId: 'gemini-2.5-pro', onProviderWarning: notice => notices.push(notice),
    fetchImpl: async (_url, init) => { calls += 1; outgoing = init.body; return response() },
  })
  const prompt = [{ role: 'system', content: 'System instructions '.repeat(10_000) },
    ...Array.from({ length: 5 }, () => ({ role: 'user', content: [file(data), { type: 'text', text: 'Retained history' }] }))]
  await model.doGenerate({ prompt, tools: [{ type: 'function', name: 'fixture', description: 'tool description'.repeat(1000), inputSchema: { type: 'object', properties: {} } }] })
  assert.equal(calls, 1)
  assert.ok(Buffer.byteLength(outgoing) <= 20_000_000)
  assert.equal(JSON.parse(outgoing).contents.length, 5)
  assert.equal(JSON.parse(outgoing).systemInstruction.parts[0].text, prompt[0].content)
  assert.deepEqual(data, original)
  assert.equal(notices[0].meta.byteOptimized, true)
  assert.equal(notices[0].meta.resized.length, 5)
})

test('Gemini rejects an aggregate body that cannot fit before transport and emits the existing notice', async () => {
  let calls = 0
  const notices = []
  const model = resolveProviderAdapter('gemini').buildModel({
    apiKey: 'fixture', modelId: 'gemini-2.5-pro', onProviderWarning: notice => notices.push(notice),
    fetchImpl: async () => { calls += 1; return response() },
  })
  await assert.rejects(model.doGenerate({ prompt: [{ role: 'user', content: [{ type: 'text', text: 'x'.repeat(20_000_000) }] }] }), { code: 'attachment_request_too_large' })
  assert.equal(calls, 0)
  assert.equal(notices[0].meta.noticeType, 'image_request_rejected')
  assert.equal(notices[0].meta.rejected[0].reason, 'request_byte_limit')
  assert.equal(notices[0].meta.rejected[0].limit, 20_000_000)
})

test('Gemini passes a fitting SDK body unchanged without image notices', async () => {
  const notices = []
  let outgoing
  const model = resolveProviderAdapter('gemini').buildModel({
    apiKey: 'fixture', modelId: 'gemini-2.5-pro', onProviderWarning: notice => notices.push(notice),
    fetchImpl: async (_url, init) => { outgoing = JSON.parse(init.body); return response() },
  })
  await model.doGenerate({ prompt: [{ role: 'user', content: [{ type: 'text', text: 'hello' }] }] })
  assert.equal(outgoing.contents[0].parts[0].text, 'hello')
  assert.deepEqual(notices, [])
})

test('Gemini reports an oversized image the codec cannot measure once', async () => {
  const notices = []
  let calls = 0
  const limitedFetch = createGeminiImageLimitFetch(async () => { calls += 1; return response() }, {
    modelId: 'gemini-2.5-pro', onNotice: notice => notices.push(notice),
    imageCodec: { decode: async () => ({}), resize: async () => null },
  })
  const body = JSON.stringify({ contents: [{ role: 'user', parts: [{ inlineData: { mimeType: 'image/png', data: 'A'.repeat(20_000_100) } }] }] })
  await assert.rejects(limitedFetch('https://example.test/generate', { body }), { code: 'attachment_request_too_large' })
  assert.equal(calls, 0)
  assert.equal(notices.length, 1)
  assert.equal(notices[0].meta.noticeType, 'image_request_rejected')
})
