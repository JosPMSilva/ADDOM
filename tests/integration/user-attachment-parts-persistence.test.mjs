import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-user-parts-'))
process.env.ADDOM_USER_DATA_PATH = path.join(root, 'profile')
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, createThread, listTimeline } = await import('../../src/main/workspace/workspace-store.mjs')
const { stageAttachmentBatch } = await import('../../src/main/attachments/attachment-cache.mjs')
const { persistTurnUserMessage } = await import('../../src/main/ipc-handlers/chat-stream-handler-helpers.mjs')
const { createCanonicalRootEventWriter } = await import('../../src/main/chat/canonical-root-event-writer.mjs')
const { buildPersistedUserContentParts, hydrateHistoryAttachmentsForModel } = await import('../../src/main/chat/chat-attachment-parts.mjs')
const { mapTimelineFromPersistedEvents } = await import('../../src/renderer/store/chat/timeline-hydration.mjs')
after(() => { closeDb(); fs.rmSync(root, { recursive: true, force: true }) })

test('all accepted images and files survive persistence, database reopen and model replay', async () => {
  const { project } = registerProject(path.join(root, 'project'))
  const { thread } = createThread(project.id, 'Many attachments')
  const { default: sharp } = await import('sharp')
  const imageBytes = await sharp({ create: { width: 1, height: 1, channels: 3, background: '#fff' } }).png().toBuffer()
  const staged = await stageAttachmentBatch({ projectId: project.id, threadId: thread.id,
    attachments: [...Array.from({ length: 21 }, (_, index) => ({ kind: 'image', mediaType: 'image/png', fileName: `image-${index}.png`, data: imageBytes.toString('base64') })),
      { kind: 'file', mediaType: 'application/pdf', fileName: 'report.pdf', data: Buffer.from('pdf fixture').toString('base64') }] })
  assert.equal(staged.ok, true)
  assert.equal(staged.attachments.length, 22)
  const content = [{ type: 'text', text: 'Read every image.' }, ...staged.attachments.map(item => ({ type: item.kind, ...item }))]
  const writer = createCanonicalRootEventWriter({ projectId: project.id, threadId: thread.id, turnId: 'turn-images' })
  persistTurnUserMessage({ persistTimelineEvent: writer.persistTimelineEvent, turnId: 'turn-images',
    userMessage: 'Read every image.', fallbackUserEntry: { role: 'user', content } })
  assert.equal(listTimeline(thread.id)[0].meta.userContentParts.length, 23)
  closeDb()
  const rows = listTimeline(thread.id)
  const mapped = mapTimelineFromPersistedEvents(rows)
  const restored = mapped.messages.find(message => message.role === 'user').content
  assert.equal(restored.length, 23)
  assert.deepEqual(restored.filter(part => part.attachmentId).map(part => part.attachmentId), staged.attachments.map(part => part.attachmentId))
  const [replayed] = await hydrateHistoryAttachmentsForModel([{ role: 'user', content: restored }])
  const images = replayed.content.filter(part => part.type === 'image')
  assert.equal(images.length, 21)
  assert.ok(images.every(part => part.image === imageBytes.toString('base64')))
  assert.equal(replayed.content.filter(part => part.type === 'file').length, 1)
})

test('renderer hydration keeps all parts in stored metadata and legacy JSON content', () => {
  const parts = [{ type: 'text', text: 'Every image.' }, ...Array.from({ length: 40 }, (_, index) => ({ type: 'image', attachmentId: `fixture-${index}`, mediaType: 'image/png' }))]
  for (const record of [{ content: '', meta: { userContentParts: parts } }, { content: JSON.stringify(parts), meta: {} }]) {
    const mapped = mapTimelineFromPersistedEvents([{ ...record, kind: 'user_message', eventId: 1, turnId: 'turn' }])
    assert.equal(mapped.messages[0].content.length, 41)
  }
})

test('inline chunked images retain their bytes when more than sixteen parts are stored', () => {
  const parts = Array.from({ length: 21 }, (_, index) => ({ type: 'image', image: Buffer.alloc(8000, index).toString('base64'), mediaType: 'image/png' }))
  const persisted = buildPersistedUserContentParts(parts)
  assert.equal(persisted.length, 21)
  const mapped = mapTimelineFromPersistedEvents([{ kind: 'user_message', eventId: 1, turnId: 'turn', content: '', meta: { userContentParts: persisted } }])
  assert.deepEqual(mapped.messages[0].content.map(part => part.image), parts.map(part => part.image))
})

test('a recorded mid-turn image replayed from its stored parts reaches the provider with its bytes', async () => {
  const { formatTurnUserMessagePartsForModel } = await import('../../src/common/chat/turn-user-message.mjs')
  const { createStreamWithTools, __setCreateStreamWithToolsForTests, __resetCreateStreamWithToolsForTests } = await import('../../src/main/api-clients/ai-provider.mjs')
  const { project } = registerProject(path.join(root, 'project-midturn'))
  const { thread } = createThread(project.id, 'Mid-turn image')
  const { default: sharp } = await import('sharp')
  const imageBytes = await sharp({ create: { width: 1, height: 1, channels: 3, background: '#000' } }).png().toBuffer()
  const staged = await stageAttachmentBatch({ projectId: project.id, threadId: thread.id,
    attachments: [{ kind: 'image', mediaType: 'image/png', fileName: 'shot.png', data: imageBytes.toString('base64') }] })
  const [item] = staged.attachments
  // The part as a midturn_user_message row stores it: an attachment reference, no bytes.
  const stored = { type: 'image', attachmentId: item.attachmentId, kind: 'image', mediaType: 'image/png', filename: 'shot.png',
    previewUrl: `addom-attachment://attachment/${item.attachmentId}` }
  const replayed = { role: 'user', content: formatTurnUserMessagePartsForModel('FYI, a screenshot.', [stored]) }
  let sent = null
  __setCreateStreamWithToolsForTests(async (_provider, _key, messages) => { sent = messages; return { text: 'ok' } })
  try {
    await createStreamWithTools('openai', 'key', [{ role: 'system', content: 'setup' }, replayed], { model: 'gpt-6-luna' })
  } finally { __resetCreateStreamWithToolsForTests() }
  const user = sent.find(row => row.role === 'user')
  assert.equal(user.content.find(part => part.type === 'image')?.image, imageBytes.toString('base64'))
  assert.ok(user.content.every(part => !part.attachmentId))
})

test('provider-boundary attachment hydration preserves long array user prompts and hydrates chunked inline images', async () => {
  const { formatTurnUserMessagePartsForModel } = await import('../../src/common/chat/turn-user-message.mjs')
  const { createStreamWithTools, __setCreateStreamWithToolsForTests, __resetCreateStreamWithToolsForTests } = await import('../../src/main/api-clients/ai-provider.mjs')
  const { project } = registerProject(path.join(root, 'project-preserve-long'))
  const { thread } = createThread(project.id, 'Long prompt + chunked image')
  const { default: sharp } = await import('sharp')
  const imageBytes = await sharp({ create: { width: 1, height: 1, channels: 3, background: '#0f0' } }).png().toBuffer()
  const staged = await stageAttachmentBatch({ projectId: project.id, threadId: thread.id,
    attachments: [{ kind: 'image', mediaType: 'image/png', fileName: 'shot.png', data: imageBytes.toString('base64') }] })
  const [item] = staged.attachments
  const longPlanText = `Accepted plan:\n${'milestone-detail '.repeat(600)}`
  assert.ok(longPlanText.length > 9_000)
  const earlierOpener = { role: 'user', content: [{ type: 'text', text: longPlanText, providerOptions: { cache: 'keep' } }] }
  const storedRef = { type: 'image', attachmentId: item.attachmentId, kind: 'image', mediaType: 'image/png', filename: 'shot.png' }
  const replayedMidTurn = { role: 'user', content: formatTurnUserMessagePartsForModel('FYI.', [storedRef]) }

  // 1. Hydrating a mid-turn attachmentId must leave unrelated >6k-char array user rows and metadata untouched.
  let sent = null
  __setCreateStreamWithToolsForTests(async (_provider, _key, messages) => { sent = messages; return { text: 'ok' } })
  try {
    await createStreamWithTools('openai', 'key', [{ role: 'system', content: 'setup' }, earlierOpener, replayedMidTurn], { model: 'gpt-6-luna' })
  } finally { __resetCreateStreamWithToolsForTests() }
  const sentOpener = sent.find(row => row.role === 'user' && Array.isArray(row.content) && row.content[0]?.text?.startsWith('Accepted plan:'))
  assert.equal(sentOpener.content[0].text, longPlanText)
  assert.deepEqual(sentOpener.content[0].providerOptions, { cache: 'keep' })

  // 2. A replayed chunked inline image without attachmentId also hydrates at the provider boundary.
  const largeBase64 = Buffer.alloc(6_000, 0x42).toString('base64')
  const [persistedChunked] = buildPersistedUserContentParts([{ type: 'image', mediaType: 'image/png', filename: 'paste.png', image: largeBase64 }])
  assert.ok(Array.isArray(persistedChunked.imageChunks) && persistedChunked.imageChunks.length > 1)
  assert.equal(persistedChunked.attachmentId, undefined)
  const chunkedRow = { role: 'user', content: formatTurnUserMessagePartsForModel('Inline paste.', [persistedChunked]) }
  sent = null
  __setCreateStreamWithToolsForTests(async (_provider, _key, messages) => { sent = messages; return { text: 'ok' } })
  try {
    await createStreamWithTools('openai', 'key', [{ role: 'system', content: 'setup' }, chunkedRow], { model: 'gpt-6-luna' })
  } finally { __resetCreateStreamWithToolsForTests() }
  const sentChunked = sent.find(row => row.role === 'user')
  const imgPart = sentChunked.content.find(part => part.type === 'image')
  assert.equal(imgPart?.image, largeBase64)
  assert.equal(imgPart?.imageChunks, undefined)
})
