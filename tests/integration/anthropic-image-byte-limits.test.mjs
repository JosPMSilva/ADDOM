import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { randomBytes } from 'node:crypto'
import { resolveProviderAdapter } from '../../src/main/api-clients/ai-provider-adapter-core.mjs'
import { createAnthropicImageLimitFetch } from '../../src/main/attachments/anthropic-image-byte-limits.mjs'

const block = data => ({ type: 'image', source: { type: 'base64', media_type: 'image/png', data } })
async function send(body, limits) {
  let outgoing, calls = 0
  const notices = []
  const fetch = createAnthropicImageLimitFetch(async (_url, init) => { calls++; outgoing = init.body; return 'sent' }, { ...limits, onNotice: notice => notices.push(notice) })
  await fetch('https://example.invalid/messages', { method: 'POST', body: JSON.stringify(body), headers: { 'x-test': 'kept' } })
  return { outgoing, calls, notices, parsed: JSON.parse(outgoing) }
}

test('a pixel-valid image over the base64 byte cap is optimized without changing the source', async () => {
  const input = await sharp(randomBytes(1800 * 1800 * 3), { raw: { width: 1800, height: 1800, channels: 3 } }).png().toBuffer()
  const literalInput = block('not-an-image'.repeat(900_000))
  const body = { model: 'claude-test', messages: [{ role: 'user', content: [block(input.toString('base64'))] },
    { role: 'assistant', content: [{ type: 'tool_use', id: 'id', name: 'fixture', input: literalInput }] }] }
  const original = JSON.stringify(body)
  assert.ok(body.messages[0].content[0].source.data.length > 10_000_000)
  const { parsed, notices } = await send(body)
  const source = parsed.messages[0].content[0].source
  assert.ok(source.data.length <= 10_000_000)
  assert.equal((await sharp(Buffer.from(source.data, 'base64')).metadata()).width, 1800)
  assert.equal(JSON.stringify(body), original)
  assert.deepEqual(parsed.messages[1].content[0].input, literalInput)
  assert.equal(notices.length, 1)
  assert.equal(notices[0].meta.byteOptimized, true)
  assert.equal(notices[0].meta.resized.length, 1)
})

test('a long screenshot thread fits the production 32 MB cap without dropping any image', async () => {
  const data = (await sharp(randomBytes(1100 * 1100 * 3), { raw: { width: 1100, height: 1100, channels: 3 } }).png().toBuffer()).toString('base64')
  assert.ok(data.length < 10_000_000)
  const body = { model: 'claude-test', messages: Array.from({ length: 7 }, () => ({ role: 'user', content: [block(data)] })) }
  assert.ok(Buffer.byteLength(JSON.stringify(body)) > 32_000_000)
  const { parsed, outgoing, notices } = await send(body)
  assert.ok(Buffer.byteLength(outgoing) <= 32_000_000)
  assert.equal(parsed.messages.length, 7)
  assert.equal(notices[0].meta.resized.length, 7)
})

test('the exact request budget includes tools, non-ASCII text and nested historical tool images', async () => {
  const raw = Buffer.alloc(300 * 300 * 3)
  for (let i = 0; i < raw.length; i++) raw[i] = (i * 31 + (i >> 8)) % 256
  const data = (await sharp(raw, { raw: { width: 300, height: 300, channels: 3 } }).png().toBuffer()).toString('base64')
  const body = { model: 'claude-test', tools: [{ name: 'fixture', description: '工具'.repeat(1000) }], messages: [
    { role: 'user', content: [block(data), { type: 'text', text: '日本語'.repeat(1000) }] },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'id', content: [block(data), block(data)] }] },
  ] }
  const maxRequestBytes = Buffer.byteLength(JSON.stringify(body)) - 5000
  const { outgoing, parsed, notices } = await send(body, { maxRequestBytes, maxImageBytes: data.length + 1 })
  assert.ok(Buffer.byteLength(outgoing) <= maxRequestBytes)
  assert.equal(parsed.messages[1].content[0].content.length, 2)
  assert.equal(parsed.tools[0].description, body.tools[0].description)
  assert.equal(parsed.messages[0].content[1].text, body.messages[0].content[1].text)
  assert.equal(notices[0].meta.resized.length, 3)
})

test('a fitting payload is sent unchanged and emits no notice', async () => {
  const body = { model: 'claude-test', messages: [{ role: 'user', content: [block('small')] }] }
  const { outgoing, notices } = await send(body)
  assert.equal(outgoing, JSON.stringify(body))
  assert.deepEqual(notices, [])
})

test('a request with too little remaining image space names the total request limit', async () => {
  const data = (await sharp({ create: { width: 2, height: 2, channels: 3, background: '#fff' } }).png().toBuffer()).toString('base64')
  const body = { model: 'claude-test', messages: [{ role: 'user', content: [block(data)] }] }
  const overhead = Buffer.byteLength(JSON.stringify(body)) - data.length
  let notice
  const fetch = createAnthropicImageLimitFetch(async () => { assert.fail('must not send') }, { maxRequestBytes: overhead + 101, onNotice: value => { notice = value } })
  await assert.rejects(fetch('https://example.invalid/messages', { body: JSON.stringify(body) }), { code: 'attachment_request_too_large' })
  assert.equal(notice.meta.rejected[0].reason, 'request_byte_limit')
})

test('an unpreparable image or an oversized non-image body fails before fetch with a clear notice', async () => {
  for (const [body, limits, reason] of [
    [{ model: 'claude-test', messages: [{ role: 'user', content: [block('broken'.repeat(1000))] }] }, { maxImageBytes: 1000 }, 'image_byte_limit'],
    [{ model: 'claude-test', messages: [{ role: 'user', content: 'large'.repeat(1000) }] }, { maxRequestBytes: 1000 }, 'request_byte_limit'],
  ]) {
    let calls = 0, notice
    const fetch = createAnthropicImageLimitFetch(async () => { calls++ }, { ...limits, onNotice: value => { notice = value } })
    await assert.rejects(fetch('https://example.invalid/messages', { body: JSON.stringify(body) }), /size limit/)
    assert.equal(calls, 0)
    assert.equal(notice.meta.rejected[0].reason, reason)
  }
})

test('repeated requests emit the same optimization identity; changed images get a new identity', async () => {
  const data = (await sharp({ create: { width: 10, height: 10, channels: 3, background: '#fff' } }).png().toBuffer()).toString('base64')
  const body = { model: 'claude-test', messages: [{ role: 'user', content: [block(data)] }] }
  const first = await send(body, { maxImageBytes: 100 })
  const second = await send(body, { maxImageBytes: 100 })
  assert.equal(first.notices[0].meta.imageResizeKey, second.notices[0].meta.imageResizeKey)
  const other = { ...body, messages: [{ role: 'user', content: [block(data), block(data)] }] }
  assert.notEqual((await send(other, { maxImageBytes: 100 })).notices[0].meta.imageResizeKey, first.notices[0].meta.imageResizeKey)
})

test('the actual adapter guards SDK payloads and delivers the optimization notice', async () => {
  const previous = globalThis.fetch
  let outgoing, notice
  try {
    globalThis.fetch = async (_url, init) => {
      outgoing = JSON.parse(init.body)
      return new Response(JSON.stringify({ id: 'fixture', type: 'message', role: 'assistant', model: 'claude-test', content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } }), { headers: { 'content-type': 'application/json' } })
    }
    const bytes = await sharp(randomBytes(1800 * 1800 * 3), { raw: { width: 1800, height: 1800, channels: 3 } }).png().toBuffer()
    const model = resolveProviderAdapter('anthropic').buildModel({ apiKey: 'fixture-key', modelId: 'claude-test', onProviderWarning: value => { notice = value } })
    await model.doGenerate({ prompt: [{ role: 'user', content: [{ type: 'file', data: { type: 'data', data: bytes }, mediaType: 'image/png' }] }], maxOutputTokens: 16 })
    assert.ok(outgoing.messages[0].content[0].source.data.length <= 10_000_000)
    assert.equal(notice.meta.byteOptimized, true)
  } finally { globalThis.fetch = previous }
})
