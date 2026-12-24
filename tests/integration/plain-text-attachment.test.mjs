import assert from 'node:assert/strict'
import test from 'node:test'
import { inlinePlainTextAttachment } from '../../src/main/chat/plain-text-attachment.mjs'

test('UTF-8 source files inline as untrusted reference text, preserving exact contents', () => {
  const text = 'const greeting = "Olá 東京"\n'
  const result = inlinePlainTextAttachment({ filename: 'example.ts', mediaType: 'application/octet-stream', data: Buffer.from(text).toString('base64') })
  assert.equal(result.type, 'text')
  assert.ok(result.text.includes(text))
  assert.match(result.text, /untrusted reference material/)
})

test('binary, invalid UTF-8 and oversized data retain the file path instead of silently truncating', () => {
  for (const part of [
    { filename: 'example.pdf', mediaType: 'application/pdf', data: Buffer.from('%PDF').toString('base64') },
    { filename: 'example.txt', mediaType: 'text/plain', data: Buffer.from([0x61, 0, 0x62]).toString('base64') },
    { filename: 'example.txt', mediaType: 'text/plain', data: Buffer.from([0xff]).toString('base64') },
    { filename: 'example.txt', mediaType: 'text/plain', data: Buffer.alloc(64 * 1024 + 1, 0x61).toString('base64') },
  ]) assert.equal(inlinePlainTextAttachment(part), part)
})
