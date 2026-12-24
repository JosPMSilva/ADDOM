import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { buildAssistantToolUseMessage } from '../../src/main/api-clients/ai-provider.mjs'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-native-image-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath

const { executeProviderModelStream, finalizeProviderModelRound } = await import('../../src/main/chat/chat-stream-model-step.mjs')
const { decodeNativeImageResult, describeNativeImageForHistory, redactProviderToolOutput } = await import('../../src/main/chat/generated-artifact-contract.mjs')
const { resolveCachedAttachmentFilePath } = await import('../../src/main/attachments/attachment-cache.mjs')
const { closeDb } = await import('../../src/main/memory/db.mjs')

const PNG_BYTES = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')
const JPEG_BYTES = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32, 1), Buffer.from([0xff, 0xd9])])
const SCOPE = { projectId: 'project-native', threadId: 'thread-native' }
let MessageBubble = null

before(async () => {
  const mod = await ssrLoadRendererModule('/components/chat/MessageBubble.jsx')
  MessageBubble = mod?.MessageBubble || null
})

after(async () => {
  try { closeDb() } catch { /* best-effort cleanup */ }
  try { fs.rmSync(userDataPath, { recursive: true, force: true }) } catch { /* best-effort cleanup */ }
  await closeViteSsrLoader()
})

// The WebSocket transport passes the raw image_generation_call item; the AI SDK passes { result }.
function websocketItem(result, id = 'ig_1') {
  return { id, type: 'image_generation_call', status: 'completed', action: 'generate', background: 'opaque', output_format: 'png', quality: 'low', result, revised_prompt: 'A blue cube.', size: '1024x1024' }
}

async function runStream(outputs, turnId) {
  const sent = []
  const persisted = []
  const streamResult = await executeProviderModelStream({
    providerId: 'openai',
    apiKey: 'test',
    history: [{ role: 'user', content: 'Generate an image.' }],
    options: { model: 'gpt-6-luna', tools: {} },
    activeProjectId: SCOPE.projectId,
    activeThreadId: SCOPE.threadId,
    activeTurnId: turnId,
    tools: {},
    round: 1,
    model: 'gpt-6-luna',
    send: (channel, payload) => sent.push({ channel, payload }),
    persistTimelineEvent: (kind, payload) => persisted.push({ kind, payload }),
    sendNotice: () => {},
    createStreamWithTools: async (_providerId, _apiKey, _history, options) => {
      for (const [index, output] of outputs.entries()) {
        options.onProviderToolOutput({ type: 'tool-output-available', toolCallId: `ig_${index + 1}`, toolName: 'image_generation', output, providerExecuted: true })
      }
      return { stopReason: 'stop', text: '', toolCalls: [], usage: null, reasoning: '' }
    },
  })
  return { streamResult, sent, persisted }
}

test('a native OpenAI image from the WebSocket item is cached as an attachment and its data is never sent or persisted', async () => {
  const base64 = PNG_BYTES.toString('base64')
  const { streamResult, sent, persisted } = await runStream([websocketItem(base64)], 'turn-ws')

  assert.equal(streamResult.generatedArtifacts.length, 1)
  const [artifact] = streamResult.generatedArtifacts
  assert.equal(artifact.mediaType, 'image/png')
  assert.equal(artifact.fileName, 'generated-image.png')
  assert.equal(artifact.sizeBytes, PNG_BYTES.length)
  assert.match(artifact.previewUrl, /^addom-attachment:\/\/attachment\//)
  const cached = await resolveCachedAttachmentFilePath(artifact.attachmentId, SCOPE)
  assert.equal(cached.ok, true)
  assert.deepEqual(fs.readFileSync(cached.absolutePath), PNG_BYTES)

  const event = persisted.find((entry) => entry.kind === 'provider_tool_output')
  assert.equal(event.payload.meta.generatedArtifacts[0].attachmentId, artifact.attachmentId)
  assert.equal(event.payload.meta.output.resultOmitted, true)
  assert.equal(event.payload.meta.output.resultChars, base64.length)
  assert.equal(event.payload.meta.output.revised_prompt, 'A blue cube.')
  assert.equal(JSON.stringify(persisted).includes(base64), false)
  assert.equal(JSON.stringify(sent).includes(base64), false)
})

test('the AI SDK result shape stages with its own media type, and two images stay distinct and in order', async () => {
  const { streamResult } = await runStream([
    { result: JPEG_BYTES.toString('base64') },
    websocketItem(PNG_BYTES.toString('base64'), 'ig_2'),
  ], 'turn-sdk')

  assert.deepEqual(streamResult.generatedArtifacts.map((artifact) => [artifact.toolCallId, artifact.mediaType, artifact.fileName]), [
    ['ig_1', 'image/jpeg', 'generated-image.jpg'],
    ['ig_2', 'image/png', 'generated-image.png'],
  ])
  assert.notEqual(streamResult.generatedArtifacts[0].attachmentId, streamResult.generatedArtifacts[1].attachmentId)
})

test('empty, malformed, unsupported or missing native image data makes no artifact and leaks no data', async () => {
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>').toString('base64')
  const { streamResult, persisted } = await runStream([
    websocketItem(''),
    websocketItem('not base64 ***'),
    websocketItem(svg),
    { status: 'failed' },
  ], 'turn-bad')

  assert.deepEqual(streamResult.generatedArtifacts, [])
  assert.equal(JSON.stringify(persisted).includes(svg), false)
  assert.deepEqual(decodeNativeImageResult(''), { ok: false, error: 'native_image_empty' })
  assert.deepEqual(decodeNativeImageResult('abc*'), { ok: false, error: 'native_image_malformed' })
  assert.deepEqual(decodeNativeImageResult(svg), { ok: false, error: 'native_image_unsupported_format' })
  assert.deepEqual(decodeNativeImageResult(123), { ok: false, error: 'native_image_empty' })
})

test('native image data over the attachment limit is refused before it is decoded', () => {
  assert.deepEqual(decodeNativeImageResult('A'.repeat(Math.ceil((20 * 1024 * 1024) / 3) * 4 + 4)), { ok: false, error: 'native_image_too_large' })
})

test('a cached native image resolves only in its own project and thread', async () => {
  const { streamResult } = await runStream([websocketItem(PNG_BYTES.toString('base64'))], 'turn-scope')
  const [artifact] = streamResult.generatedArtifacts
  assert.equal((await resolveCachedAttachmentFilePath(artifact.attachmentId, SCOPE)).ok, true)
  assert.equal((await resolveCachedAttachmentFilePath(artifact.attachmentId, { ...SCOPE, threadId: 'thread-other' })).ok, false)
  assert.equal((await resolveCachedAttachmentFilePath(artifact.attachmentId, { ...SCOPE, projectId: 'project-other' })).ok, false)
})

test('redaction leaves other provider outputs unchanged', () => {
  const output = { toolName: 'web_search', output: { result: 'kept' } }
  assert.equal(redactProviderToolOutput(output), output)
})

test('a round whose only answer is a generated image completes instead of failing with no output', () => {
  let finalized = null
  let failure = null
  const result = finalizeProviderModelRound({
    streamResult: {
      stopReason: 'stop', text: '', toolCalls: [], usage: null, reasoning: '', providerResponseMeta: null, reasoningBuffer: '',
      generatedArtifacts: [{ attachmentId: 'att-1', mediaType: 'image/png', previewUrl: 'addom-attachment://attachment/att-1', toolName: 'image_generation' }],
    },
    errorDiagnostics: { guardrailFailures: [] },
    loop: { cancelled: false },
    finalizeRoundWithoutTools: (payload) => { finalized = payload },
    commitFailureTurn: (payload) => { failure = payload },
  })
  assert.equal(result.shouldBreakRoundLoop, true)
  assert.equal(failure, null)
  assert.ok(finalized)
})

test('an answer with a generated image and no text shows the image', () => {
  assert.equal(typeof MessageBubble, 'function')
  const html = renderToStaticMarkup(React.createElement(MessageBubble, {
    message: {
      id: 'assistant-native-image',
      role: 'assistant',
      status: 'done',
      content: '',
      generatedArtifacts: [{ attachmentId: 'att-native', mediaType: 'image/png', fileName: 'generated-image.png', previewUrl: 'addom-attachment://attachment/att-native' }],
    },
  }))
  assert.match(html, /src="addom-attachment:\/\/attachment\/att-native"/)
})

function renderTurnImages(count, extra = []) {
  const generatedArtifacts = Array.from({ length: count }, (_, index) => ({
    attachmentId: `att-${index + 1}`,
    mediaType: 'image/png',
    fileName: `generated-image-${index + 1}.png`,
    previewUrl: `addom-attachment://attachment/att-${index + 1}`,
  }))
  const html = renderToStaticMarkup(React.createElement(MessageBubble, {
    message: { id: `assistant-images-${count}`, role: 'assistant', status: 'done', content: '', generatedArtifacts: [...generatedArtifacts, ...extra] },
  }))
  return html.slice(html.indexOf('data-chat-render="assistant-turn-files"'))
}

test('one image under the answer uses the answer width without a frame', () => {
  const strip = renderTurnImages(1)
  assert.doesNotMatch(strip, /turn-image-grid/)
  assert.match(strip, /max-h-\[min\(60vh,32rem\)\][^"]*max-w-full/)
  assert.doesNotMatch(strip, /bg-surface-panel|border-surface-border/)
})

test('several images share the answer width in rows of at most five', () => {
  for (const [count, columns, rows] of [[2, 2, 1], [3, 3, 1], [4, 2, 2], [5, 5, 1], [7, 4, 2]]) {
    const strip = renderTurnImages(count)
    assert.match(strip, new RegExp(`class="turn-image-grid" data-turn-image-columns="${columns}"`), `${count} images`)
    assert.equal(strip.match(/class="turn-image-row"/g)?.length, rows, `${count} images`)
    assert.equal(strip.match(/data-generated-image-thumbnail="true"/g)?.length, count)
    // Square until an image loads and gives its tile its own shape.
    assert.equal(strip.match(/aspect-ratio:1"/g)?.length, count)
    assert.doesNotMatch(strip, /aspect-square/)
  }
  const pdf = { attachmentId: 'att-pdf', mediaType: 'application/pdf', fileName: 'report.pdf', relativePath: 'report.pdf', source: 'named' }
  const mixed = renderTurnImages(2, [pdf])
  assert.ok(mixed.indexOf('turn-image-grid') < mixed.indexOf('data-chat-render="assistant-turn-pdf"'), 'PDF cards follow the images')
  const css = fs.readFileSync(path.resolve('src/renderer/styles/final-answer-document.css'), 'utf8')
  assert.match(css, /\.turn-image-tile \{[^}]*flex: var\(--turn-image-aspect, 1\) 1 0%;[^}]*min-width: 0;/)
  // Every row shares the height at which the fullest row fits the answer, so a short row never stretches.
  assert.match(css, /\.turn-image-grid \{[^}]*--turn-image-row-height: min\(20rem, 45vh, calc\(\(100cqw - \(var\(--turn-image-fit-count, 1\) - 1\) \* var\(--turn-image-gap\)\) \/ var\(--turn-image-fit-ratio, 1\)\)\);[^}]*container-type: inline-size;/)
  assert.doesNotMatch(css, /\.turn-image-row \{[^}]*flex-wrap/)
  assert.match(css, /\.turn-image-row \{[^}]*max-width: calc\(var\(--turn-image-row-ratio, 1\) \* var\(--turn-image-row-height\)/)
})

test('tiles take their image shape within 1:2 and 3:1, and a row shares one height', async () => {
  const { turnTileAspect, turnImageRows } = await ssrLoadRendererModule('/components/chat/final-document/turn-image-layout.mjs')
  assert.equal(turnTileAspect(16 / 9), 16 / 9)
  assert.equal(turnTileAspect(1440 / 9000), 0.5, 'a full-page capture shows its top in a 1:2 tile')
  assert.equal(turnTileAspect(8), 3, 'a panorama is contained in a 3:1 tile')
  assert.equal(turnTileAspect(0), 1)
  assert.equal(turnTileAspect(NaN), 1)
  const images = ['a', 'b', 'c', 'd'].map((id) => ({ attachmentId: id }))
  const rows = turnImageRows(images, { a: 16 / 9, b: 16 / 9, c: 0.1 })
  assert.deepEqual(rows.map((row) => row.tiles.map((tile) => tile.artifact.attachmentId)), [['a', 'b'], ['c', 'd']])
  assert.equal(rows[0].ratio, 32 / 9)
  assert.equal(rows[1].ratio, 1.5)
  const split = (count, widthRem) => turnImageRows(Array.from({ length: count }, (_, i) => ({ attachmentId: `i${i}` })),
    Object.fromEntries(Array.from({ length: count }, (_, i) => [`i${i}`, 1.6])), widthRem).map((row) => row.tiles.length)
  assert.deepEqual(split(7), [4, 3], 'rows split evenly')
  assert.deepEqual(split(3, 30), [3], 'tiles stay at least 6rem tall')
  assert.deepEqual(split(3, 28), [2, 1], 'a narrow answer gives up a column before a tile gets too small')
  assert.deepEqual(split(5, 40), [3, 2])
  assert.deepEqual(split(3, 5), [1, 1, 1])
})

test('tile captions wrap to two lines and keep the whole text on hover', () => {
  const generatedArtifacts = [1, 2].map((index) => ({
    attachmentId: `att-${index}`, mediaType: 'image/png', fileName: `shot-${index}.png`,
    previewUrl: `addom-attachment://attachment/att-${index}`,
    caption: 'Top of the page at 1440px: header, then the hero banner above the menu',
  }))
  const html = renderToStaticMarkup(React.createElement(MessageBubble, {
    message: { id: 'assistant-captions', role: 'assistant', status: 'done', content: '', generatedArtifacts },
  }))
  assert.equal(html.match(/<figcaption class="line-clamp-2 [^"]*" title="Top of the page at 1440px: header, then the hero banner above the menu">/g)?.length, 2)
  assert.doesNotMatch(html, /line-clamp-1/)
})

test('the next round of the turn is told which images were already made, without their data', async () => {
  const base64 = PNG_BYTES.toString('base64')
  const { streamResult } = await runStream([websocketItem(base64), websocketItem('not base64', 'ig_2')], 'turn-history')
  const notes = streamResult.providerToolHistoryText.split('\n')
  assert.equal(notes.length, 2)
  assert.ok(notes[0].includes(streamResult.generatedArtifacts[0].attachmentId))
  assert.match(notes[0], /already shown to the user.*generated-image\.png.*save_attachment/)
  assert.match(notes[0], /Prompt used: "A blue cube\." Background: "opaque"; the image tool does not guarantee transparency\./)
  assert.match(notes[1], /image_generation ig_2\): the image could not be shown \(native_image_malformed\)/)
  assert.equal(streamResult.providerToolHistoryText.includes(base64), false)
  assert.equal(describeNativeImageForHistory({ toolName: 'web_search', output: { result: 'x' } }), '')

  let historyText = null
  const sent = []
  finalizeProviderModelRound({
    streamResult: { ...streamResult, stopReason: 'tool_calls', text: 'Showing the PDF next.', toolCalls: [{ id: 'call_1', name: 'show_file', input: { path: 'docs/a.pdf' } }] },
    errorDiagnostics: { guardrailFailures: [], toolCallCount: 0, usedTools: [] },
    loop: { cancelled: false },
    send: (channel, payload) => sent.push({ channel, payload }),
    buildAssistantToolUseMessage: (text, calls, options) => { historyText = text; return buildAssistantToolUseMessage(text, calls, options) },
  })
  assert.equal(historyText, `Showing the PDF next.\n\n${streamResult.providerToolHistoryText}`)
  const commentary = sent.filter((entry) => entry.channel === 'chat:assistant-commentary')
  assert.equal(JSON.stringify(commentary).includes('Recorded provider tool result'), false, 'the note stays out of what the user sees')
})

test('a later turn is told which images an earlier reply made, in order, even when the reply had no text', async () => {
  const { sanitizeHistoryMessageForModel } = await import('../../src/renderer/components/chat/chat-panel-attachment-utils.mjs')
  const base64 = PNG_BYTES.toString('base64')
  const otherImage = Buffer.concat([PNG_BYTES, Buffer.from('different image')]).toString('base64')
  const { streamResult } = await runStream([websocketItem(base64), { ...websocketItem(otherImage, 'ig_2'), revised_prompt: 'A red sphere.' }], 'turn-follow')
  assert.deepEqual(streamResult.generatedArtifacts.map((artifact) => artifact.prompt), ['A blue cube.', 'A red sphere.'])
  const shownPdf = { attachmentId: 'pdf-1', kind: 'file', mediaType: 'application/pdf', fileName: 'report.pdf', source: 'shown' }
  const reply = { role: 'assistant', status: 'done', content: '', generatedArtifacts: [...streamResult.generatedArtifacts, shownPdf] }

  const history = sanitizeHistoryMessageForModel(reply)
  assert.ok(history, 'an image-only reply stays in the history')
  assert.equal(history.content, '')
  const context = history.addomHistory.contextNotes.join('\n')
  assert.match(context, /generated 2 images with the image tool, shown to the user in this order:\n1\. generated-image\.png, attachment_id=.*prompt used: A blue cube\.\n2\. generated-image\.png, attachment_id=.*prompt used: A red sphere\./)
  for (const artifact of streamResult.generatedArtifacts) assert.ok(context.includes(artifact.attachmentId))
  assert.equal(context.includes('report.pdf'), false, 'files the turn only showed are not images it made')
  assert.equal(context.includes(base64), false)
  assert.equal(context.includes('addom-attachment://'), false)

  const withText = sanitizeHistoryMessageForModel({ ...reply, content: 'Here they are.' })
  assert.equal(withText.content, 'Here they are.')
  assert.match(withText.addomHistory.contextNotes.join('\n'), /generated 2 images/)
  assert.equal(sanitizeHistoryMessageForModel({ role: 'assistant', status: 'done', content: '', generatedArtifacts: [shownPdf] }), null)
})
