import test from 'node:test'
import assert from 'node:assert/strict'
import { createRendererTranslator } from '../../src/renderer/i18n/index.mjs'
import { formatRequestImageNotice } from '../../src/renderer/components/chat/request-image-notice-copy.mjs'
import { createNoticeActions } from '../../src/renderer/store/chat/use-chat-store-notice-actions.mjs'
import * as noticeCopy from '../../src/renderer/components/chat/request-image-notice-copy.mjs'
import * as lifetime from '../../src/renderer/components/chat/chat-notice-lifetime.mjs'

const meta = { noticeType: 'image_request_resized', imageResizeKey: 'set-one', providerId: 'anthropic', model: 'claude-haiku-5-5', turnId: 'turn-one',
  resized: Array.from({ length: 21 }, (_, index) => ({ fileName: `image-${index}.jpg`, width: 3000, height: 500, toWidth: 2000, toHeight: 333, limit: 2000 })) }

test('request resize copy is one localized summary using the model label', () => {
  for (const locale of ['en', 'pt-BR']) {
    const text = formatRequestImageNotice(meta, createRendererTranslator({ locale }))
    assert.match(text, /21/)
    assert.match(text, /2[.,]?000/)
    assert.match(text, /Claude Haiku 5\.5/)
    assert.doesNotMatch(text, /image-\d+|claude-haiku-5-5/)
    assert.ok(text.length < 180, text)
  }
})

test('byte optimization is one translated persistent summary without a false pixel limit', () => {
  for (const locale of ['en', 'pt-BR', 'de', 'es', 'fr', 'id', 'it', 'ja', 'ko', 'nl', 'pl', 'tr', 'uk', 'vi', 'zh-CN', 'en-XA']) {
    const t = createRendererTranslator({ locale })
    const text = formatRequestImageNotice({ ...meta, byteOptimized: true, resized: [{ byteLimit: 10_000_000 }] }, t)
    assert.match(text, /Claude Haiku 5\.5/)
    assert.doesNotMatch(text, /composerReferences|0 px|claude-haiku-5-5/)
    assert.ok(text.length > 20)
    const rejected = formatRequestImageNotice({ noticeType: 'image_request_rejected', rejected: [
      { reason: 'image_byte_limit', limit: 10_000_000 }, { reason: 'request_byte_limit', limit: 32_000_000 },
    ] }, t)
    assert.match(rejected, /10/)
    assert.match(rejected, /32/)
    assert.doesNotMatch(rejected, /composerReferences|\?/)
  }
})

test('byte optimization uses the same turn placement and deduplication as pixel resizing', () => {
  const notice = { id: 'optimized', text: 'optimized', meta: { ...meta, byteOptimized: true, resized: [{ byteLimit: 10_000_000 }] } }
  assert.deepEqual(noticeCopy.withRequestImageNoticeBlocks([{ kind: 'entry', id: 'reply', turnId: 'turn-one' }], [notice]).map(row => row.id), ['reply', 'image-resize:optimized'])
  assert.equal(lifetime.getExpiringChatNotice([notice]), undefined)
})

test('request resize notice is kept once per image change, even after dismissal', () => {
  let state = { notices: [], suppressedNoticeKeys: [] }
  const api = createNoticeActions({ get: () => state, set: update => { state = { ...state, ...update(state) } }, now: () => 1,
    appendCappedItem: (rows, item, max) => [...rows, item].slice(-max), maxNotices: 20, maxSuppressedNoticeKeys: 100 })
  const send = (imageResizeKey) => api.pushNotice({ text: 'resized', meta: { ...meta, imageResizeKey } })
  send('set-one');send('set-one')
  assert.equal(state.notices.length, 1)
  api.dismissNotice(state.notices[0].id)
  send('set-one')
  assert.equal(state.notices.length, 0)
  send('set-two')
  assert.equal(state.notices.length, 1)
})

test('resize notices sit after their turn and do not auto-expire or block other notices', () => {
  assert.equal(typeof noticeCopy.withRequestImageNoticeBlocks, 'function')
  assert.equal(typeof lifetime.getExpiringChatNotice, 'function')
  const notice = { id: 'resize-one', text: 'resized', meta }
  const blocks = [{ kind: 'entry', id: 'one', entry: { kind: 'message', message: { streamMeta: { turnId: 'turn-one' } } } },
    { kind: 'entry', id: 'two', entry: { kind: 'message', message: { streamMeta: { turnId: 'turn-two' } } } }]
  const result = noticeCopy.withRequestImageNoticeBlocks(blocks, [notice])
  assert.deepEqual(result.map(row => row.id), ['one', 'image-resize:resize-one', 'two'])
  const transient = { id: 'other', text: 'other' }
  assert.equal(lifetime.getExpiringChatNotice([notice, transient]), transient)
})
