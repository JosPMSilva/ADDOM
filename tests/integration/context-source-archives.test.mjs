import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { fixtureResponse } from './context-summary-fixture.mjs'
import { textPdf } from '../helpers/text-pdf.mjs'
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-source-archive-'))
const projects = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-archive-projects-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { getDb, closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, appendEvent } = await import('../../src/main/workspace/workspace-store.mjs')
const { stageAttachmentFromBytes, clearCachedAttachmentsForThread } = await import('../../src/main/attachments/attachment-cache.mjs')
const { buildToolResultMessage, buildAssistantToolUseMessage } = await import('../../src/main/api-clients/ai-provider.mjs')
const { modelToolEvidence } = await import('../../src/main/chat/persisted-tool-history.mjs')
const { captureOriginalToolResult } = await import('../../src/main/chat/tool-result-original.mjs')
const { executeTool } = await import('../../src/main/tools/fs-tool-executor.mjs')
const { prepareRecordedContextRequest } = await import('../../src/main/chat/continuity/recorded-context-request.mjs')
const { loadContextCheckpoint } = await import('../../src/main/chat/continuity/context-checkpoints.mjs')
const archive = () => import('../../src/main/chat/continuity/context-source-archives.mjs')
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
function scope(name) {
  const root = path.join(projects, name); fs.mkdirSync(root)
  const registration = registerProject(root)
  return { root, threadId: registration.activeThread.id, projectId: registration.project.id }
}
function recordResult(threadId, n, result, executionFacts = [], media = null, input = {}, route = {}) {
  const turnId = `t${n}`, call = { id: `call${n}`, name: input.source_id ? 'read_source' : media && !input.path ? 'browser_action' : 'read_file', input }
  const pending = buildAssistantToolUseMessage('', [call])
  appendEvent(threadId, { kind: 'tool_pending', turnId, role: 'assistant', content: '', meta: { contextEvidence: modelToolEvidence(pending, route) } })
  const archivedSources = executionFacts.filter(f => f.type === 'source_archive').map(f => f.payload)
  const message = buildToolResultMessage(call.id, call.name, result, false, { archivedSources,
    ...(media ? { toolResultMedia: media } : {}) })
  const event = appendEvent(threadId, { kind: 'tool_result', role: 'tool', turnId, content: result, meta: {
    toolName: call.name, toolInput: input, isError: false, decision: 'approved', executionFacts,
    originalToolResult: captureOriginalToolResult(result, call.id, result), contextEvidence: modelToolEvidence(message, route) } })
  message.addomHistory = { sourceEventId: event.eventId, turnId }
  return { pending, message, event }
}
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }); fs.rmSync(projects, { recursive: true, force: true }) })

async function stagePdf(context, pages, fileName = 'terms.pdf', options) {
  const { descriptor } = await stageAttachmentFromBytes({ ...context, turnId: 't0', mediaType: 'application/pdf', fileName, bytes: textPdf(pages, options) })
  return { type: 'file', attachmentId: descriptor.attachmentId, mediaType: 'application/pdf', filename: fileName }
}

test('local PDF input inlines complete small text, respects shared room and leaves native PDF input alone', async () => {
  const context = scope('pdf-input')
  const part = await stagePdf(context, ['First line\nSecond line', 'Last line'])
  const { preparePdfParts } = await import('../../src/main/chat/pdf-input.mjs')
  const options = { ...context, providerId: 'ollama', model: 'qwen4:35b-turbo', modelContext: { limitTokens: 65536 }, tools: {} }
  const [small] = await preparePdfParts([part], options)
  assert.match(small.pdfText, /untrusted.*\n.*1.*\nFirst line\nSecond line\n.*2.*\nLast line/s)
  assert.equal(small.attachmentId, part.attachmentId)
  assert.deepEqual(await preparePdfParts([part], { ...options, providerId: 'anthropic', model: 'claude-haiku-4-5' }), [part])
  await assert.rejects(preparePdfParts([part], { ...options, history: [{ role: 'user', content: 'past '.repeat(60000) }] }), /read_source/)
  const scan = await stagePdf(context, [''], 'scan.pdf')
  await assert.rejects(preparePdfParts([scan], options), /no readable text/i)
  const vision = { ...options, supportsVision: true, tools: { read_source: {} } }
  await assert.rejects(preparePdfParts([scan], { ...vision, tools: {} }), /no readable text/i)
  await assert.rejects(preparePdfParts([scan], { ...vision, supportsVision: false }), /no readable text/i)
  assert.match((await preparePdfParts([scan], vision))[0].pdfText, /format=image/)
  const mixed = await stagePdf(context, ['Words', ''], 'mixed.pdf')
  const [ref] = await preparePdfParts([mixed], { ...options, tools: { read_source: {} } })
  assert.match(ref.pdfText, /without text: 2/)
  assert.doesNotMatch(ref.pdfText, /Words/)
  const paragraph = 'Words in the agreement. '.repeat(8).trim()
  const medium = await stagePdf(context, [Array(22).fill(paragraph).join('\n')], 'medium.pdf')
  const withTools = { ...options, tools: { read_source: {} } }
  assert.match((await preparePdfParts([medium], withTools))[0].pdfText, /Words in the agreement/)
  const pair = await preparePdfParts([medium, medium], withTools)
  assert.ok(pair.every(file => file.pdfText.includes('read_source')))
  await assert.rejects(preparePdfParts([part], { ...options, signal: AbortSignal.abort() }), { name: 'AbortError' })
  const { descriptor } = await stageAttachmentFromBytes({ ...context, mediaType: 'application/pdf', fileName: 'broken.pdf', bytes: Buffer.from('%PDF bad') })
  await assert.rejects(preparePdfParts([{ ...part, attachmentId: descriptor.attachmentId }], options), /could not be read completely/)
  const other = scope('pdf-not-owned')
  await assert.rejects(preparePdfParts([part], { ...options, ...other }), /unavailable in this thread/)
})

test('a PDF read locates the last page, respects page boundaries and verifies the cached original', async () => {
  const context = scope('pdf-reads')
  const { root, threadId } = context
  const part = await stagePdf(context, ['Earlier text', '', 'Final clause: thirty days'], 'chart.pdf', { chart: true })
  const source_id = 'attachment:' + part.attachmentId
  const read = async input => JSON.parse((await executeTool(root, 'read_source', { source_id, ...input }, { threadId })).result)
  const found = await read({ query: 'thirty' })
  assert.equal(found.endPage, 3)
  assert.match(found.text, /thirty days/)
  assert.equal(found.data, undefined)
  assert.equal((await read({ page: 1, max_chars: 7 })).text, 'Earlier')
  assert.equal((await read({ page: 2 })).status, 'no_text')
  assert.equal((await read({ page: 4 })).status, 'invalid_page')
  assert.equal((await read({ query: 'missing' })).queryFound, false)
  const image = (page, supportsVision = true) => executeTool(root, 'read_source', { source_id, format: 'image', page }, { threadId, supportsVision })
  assert.equal(JSON.parse((await image(1, false)).result).status, 'vision_required')
  for (const page of [undefined, 4]) assert.equal(JSON.parse((await image(page)).result).status, 'invalid_page')
  const chart = await image(1)
  assert.equal(JSON.parse(chart.result).page, 1)
  assert.equal(chart.toolResultMedia.mediaType, 'image/jpeg')
  assert.ok(chart.toolResultMedia.data.length < 4_000_000)
  assert.equal(chart.executionFacts[0].payload.sourceId, source_id)
  assert.equal(chart.executionFacts[0].payload.kind, 'document')
  const scan = await image(2)
  assert.notEqual(scan.toolResultMedia.data, chart.toolResultMedia.data)
  const { default: sharp } = await import('sharp')
  for (const [result, x, y, channel] of [[chart, 400, 800, 2], [scan, 320, 640, 0]]) {
    const raster = sharp(Buffer.from(result.toolResultMedia.data, 'base64'))
    assert.equal((await raster.metadata()).height, 1280)
    const pixel = await raster.extract({ left: x, top: y, width: 1, height: 1 }).raw().toBuffer()
    assert.ok(pixel[channel] > 230 && pixel[1] < 30, String(pixel))
  }
  const huge = await stagePdf(context, ['wide'], 'wide.pdf', { width: 20000 })
  await assert.rejects(executeTool(root, 'read_source', { source_id: 'attachment:' + huge.attachmentId, page: 1,
    format: 'image' }, { threadId, supportsVision: true }), /limit/)
  const { resolveCachedAttachmentFilePath, cleanupAttachmentCacheOrphans } = await import('../../src/main/attachments/attachment-cache.mjs')
  const { absolutePath } = await resolveCachedAttachmentFilePath(part.attachmentId)
  // Beside the attachments' own folders, so identical files in a thread share it.
  const dir = path.dirname(path.dirname(absolutePath))
  const sidecar = path.join(dir, fs.readdirSync(dir).find(name => name.startsWith('pdf-text-')))
  await cleanupAttachmentCacheOrphans()
  assert.equal(fs.existsSync(sidecar), true)
  fs.writeFileSync(absolutePath, 'changed')
  assert.equal((await read({})).status, 'gap')
  assert.equal(JSON.parse((await image(1)).result).status, 'gap')
  await clearCachedAttachmentsForThread(threadId)
  assert.equal(fs.existsSync(sidecar), false)
})

// Capture the SDK's serialized chat request without sending the document to a provider.
async function pdfRequest({ providerId, model }, history, tools) {
  const { generateText } = await import('ai')
  const { resolveProviderAdapter, prepareDispatchRequest } = await import('../../src/main/api-clients/ai-provider-adapter-core.mjs')
  const adapter = resolveProviderAdapter(providerId)
  let body
  const previous = globalThis.fetch
  globalThis.fetch = async (_url, init) => {
    body = JSON.parse(init.body)
    return Response.json({ id: 'pdf', model, choices: [{ index: 0, message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }] })
  }
  try {
    const prepared = prepareDispatchRequest({ providerId, model, messages: history, tools })
    await generateText({ model: adapter.buildModel({ apiKey: 'synthetic', modelId: model }), tools: prepared.tools,
      messages: prepared.messages, maxRetries: 0 })
  } finally { globalThis.fetch = previous }
  return body
}

const pdfRoutes = [{ providerId: 'deepseek', model: 'deepseek-flash' }, { providerId: 'ollama', model: 'qwen4:35b-turbo' }]
for (const route of pdfRoutes) test(`${route.model}: PDF opener and mid-turn input retain their wire prefix and remain searchable after compaction`, async t => {
  const { buildChatStreamRoundContext } = await import('../../src/main/ipc-handlers/chat-stream-handler-round-context.mjs')
  const { recordTurnOpening } = await import('../../src/main/ipc-handlers/chat-stream-handler-helpers.mjs')
  const { createCanonicalRootEventWriter } = await import('../../src/main/chat/canonical-root-event-writer.mjs')
  const { readContinuitySources } = await import('../../src/main/chat/continuity/recorded-source-store.mjs')
  const { contextSourcesToHistory } = await import('../../src/main/chat/continuity/context-source-policy.mjs')
  const { attachTurnUserMessageConsumer, createTurnUserMessageConsumer, submitTurnUserMessage, drainTurnUserMessagesIntoHistory } =
    await import('../../src/main/chat/chat-turn-user-messages.mjs')
  const { searchConversation } = await import('../../src/main/tools/tool-result-retrieval-tool.mjs')
  const { countContextEnvelope } = await import('../../src/main/chat/continuity/context-assembly.mjs')
  const { toAISDKTools } = await import('../../src/main/tools/tool-definitions.mjs')
  const context = scope('pdf-replay-' + route.providerId)
  const { threadId, projectId, root } = context
  const pages = Array(19).fill('One line of the long agreement.\n'.repeat(48)).concat('Notice is due in thirty days.')
  const part = await stagePdf(context, pages)
  const sourceId = 'attachment:' + part.attachmentId
  const turnId = 't0', question = 'Find the notice period.'
  const writer = createCanonicalRootEventWriter({ ...context, turnId, ...route })
  const persist = writer.persistTimelineEvent
  persist.commitAndProject = writer.commitAndProject
  const opener = { role: 'user', content: [{ type: 'text', text: question }, part], addomHistory: { turnId } }
  const all = toAISDKTools('ask', true)
  const tools = { read_source: all.read_source, read_file: all.read_file }
  const turnOpenerEventId = recordTurnOpening({ persistTimelineEvent: persist, userMessage: question, userEntry: opener,
    projectId: projectId, threadId, turnId, ...route })
  const round = await buildChatStreamRoundContext({ ...route, sourceHistoryMessages: [opener], turnOpenerEventId,
    modelCapabilities: route.providerId === 'ollama' ? { modelId: route.model, contextWindowTokens: 65536, contextWindowSource: 'ollama_live' } : {},
    userMessage: question, activeProjectId: projectId, activeThreadId: threadId, activeTurnId: turnId,
    tools, settings: { attachmentTextExtraction: { enabled: true } }, persistTimelineEvent: persist })
  const live = round.history.find(m => m.role === 'user')
  const sent = JSON.stringify(live.content)
  assert.equal(sent.split(sourceId).length, 2)
  assert.doesNotMatch(sent, /JVBER|long agreement|thirty days|ADDOM thread attachments/)
  const input = { source_id: sourceId, query: 'notice', max_chars: 500 }
  const retrieved = (await executeTool(root, 'read_source', input, { threadId })).result
  assert.match(retrieved, /thirty days/)
  const result = recordResult(threadId, 0, retrieved, [], null, input, route)
  const history = [live, result.pending, result.message]
  const opening = await pdfRequest(route, [live], tools)
  const read = await pdfRequest(route, history, tools)
  assert.deepEqual(read.messages.slice(0, opening.messages.length), opening.messages)
  assert.equal(JSON.stringify(read.messages).split('thirty days').length, 2)
  const inline = [{ role: 'user', content: question + pages.join('\n') }]
  const full = countContextEnvelope(inline, tools, route)
  const initial = countContextEnvelope([live], tools, route)
  const after = countContextEnvelope(history, tools, route)
  const warm = [{ role: 'system', content: 'Shared instructions. '.repeat(4000) }]
  const warmFull = countContextEnvelope([...warm, ...inline], tools, route)
  const warmInitial = countContextEnvelope([...warm, live], tools, route)
  const warmAfter = countContextEnvelope([...warm, ...history], tools, route)
  t.diagnostic(JSON.stringify({ route, initial, after, full, warmInitial, warmAfter, warmFull }))
  assert.ok(initial + after < full)
  assert.ok(warmAfter < warmFull)
  const run = { turnId }
  attachTurnUserMessageConsumer(run, createTurnUserMessageConsumer({ threadId, turnId, persistTimelineEvent: persist }))
  const small = await stagePdf(context, ['Unique addendum'], 'extra.pdf')
  await submitTurnUserMessage(run, { clientMessageId: 'm', text: 'Also consider this.', attachments: [small] })
  await drainTurnUserMessagesIntoHistory(run, history, { ...route, tools, threadId, modelContext: round.modelContext })
  assert.match(JSON.stringify(history.at(-1).content), /Unique addendum/)
  closeDb()
  const replay = contextSourcesToHistory(readContinuitySources({ threadId }).sources)
  assert.deepEqual(replay.filter(m => m.role === 'user').map(m => m.content), [live.content, history.at(-1).content])
  const followup = await pdfRequest(route, replay, tools)
  assert.deepEqual(followup.tools, read.tools)
  assert.deepEqual(followup.messages.slice(0, read.messages.length), read.messages)
  assert.equal(JSON.stringify(followup.messages).split('Unique addendum').length, 2)
  const { resolveProviderAdapter } = await import('../../src/main/api-clients/ai-provider-adapter-core.mjs')
  if (route.providerId === 'ollama') t.mock.method(globalThis, 'fetch', async url => Response.json(
    String(url).endsWith('/api/show') ? { capabilities: ['vision', 'tools'] } : { models: [] }))
  const caps = await resolveProviderAdapter(route.providerId).resolveCapabilities({ modelId: route.model, forceRefresh: true })
  assert.equal(caps.supportsVision, true)
  const visual = { source_id: sourceId, page: 20, format: 'image' }
  const view = () => executeTool(root, 'read_source', visual, { threadId, supportsVision: caps.supportsVision })
  const page = await view()
  const step = recordResult(threadId, 1, page.result, page.executionFacts, page.toolResultMedia, visual, route)
  const bytes = page.toolResultMedia.data
  assert.ok(!JSON.stringify(step.event).includes(bytes))
  history.push(step.pending, step.message)
  const viewed = await pdfRequest(route, history, tools)
  assert.deepEqual(viewed.tools, followup.tools)
  assert.deepEqual(viewed.messages.slice(0, followup.messages.length), followup.messages)
  assert.equal(JSON.stringify(viewed.messages).split(bytes).length, 2)
  assert.equal(viewed.messages.at(-1).role, 'user')
  assert.equal(viewed.messages.at(-1).content.find(p => p.type === 'image_url').image_url.url, 'data:image/jpeg;base64,' + bytes)
  const textOnly = await pdfRequest({ providerId: 'deepseek', model: 'deepseek-v4-pro' }, history, tools)
  assert.ok(!JSON.stringify(textOnly).includes(bytes))
  closeDb()
  const archived = contextSourcesToHistory(readContinuitySources({ threadId }).sources)
  const { restoreSentToolMedia } = await import('../../src/main/chat/continuity/sent-tool-media.mjs')
  const sameTurn = restoreSentToolMedia(archived, history)
  assert.deepEqual((await pdfRequest(route, sameTurn, tools)).messages, viewed.messages)
  assert.equal(countContextEnvelope(sameTurn, tools, route), countContextEnvelope(history, tools, route))
  const nextTurn = await pdfRequest(route, archived, tools)
  assert.ok(!JSON.stringify(nextTurn).includes(bytes))
  assert.match(JSON.stringify(nextTurn), /PDF page 20/)
  for (let i = 2; i < 8; i++) {
    const step = recordResult(threadId, i, 'More observations. '.repeat(900))
    history.push(step.pending, step.message)
  }
  const prepared = await prepareRecordedContextRequest({ threadId, history: [{ role: 'system', content: 'Runtime' }, ...history,
    { role: 'user', content: 'Continue', addomHistory: { turnId: 'current' } }], activeTurnId: 'current', modelLimit: 16000, force: true,
    providerId: 'synthetic', model: 'fixture', apiKey: 'synthetic', summaryModelLimits: { inputTokens: 16000, outputTokens: 2000 },
    retryWait: async () => {}, summarizer: async (_p, _k, messages) => fixtureResponse(messages) })
  assert.equal(prepared.compaction.compacted, true, prepared.compaction.reason)
  assert.ok(!JSON.stringify(prepared.outgoingRequest).includes(bytes))
  closeDb()
  const found = JSON.parse(await searchConversation(root, { query: part.filename }, { threadId }))
  assert.ok(found.hits.some(hit => hit.attachments?.some(a => a.source_id === sourceId)))
  const reread = await executeTool(root, 'read_source', { source_id: sourceId, page: 20 }, { threadId })
  assert.equal(JSON.parse(reread.result).text, pages.at(-1))
  assert.equal((await view()).toolResultMedia.data, bytes)
})

test('read_file keeps an image snapshot even if the project file changes before compaction', async () => {
  const { root, threadId } = scope('project-image')
  const input = { path: 'sample.png' }
  const bytes = fs.readFileSync('assets/tray-icon.png')
  fs.writeFileSync(path.join(root, input.path), bytes)
  const read = await executeTool(root, 'read_file', input, { threadId, turnId: 't0', supportsVision: true })
  assert.equal(read.executionFacts.length, 1)
  const pointer = read.executionFacts[0].payload
  assert.equal(pointer.kind, 'image')
  assert.equal(pointer.description, input.path)
  const first = recordResult(threadId, 0, read.result, read.executionFacts, read.toolResultMedia, input)
  assert.ok(!JSON.stringify(first.event).includes(bytes.toString('base64')))
  fs.writeFileSync(path.join(root, input.path), 'changed')
  await verifyImageRecall(root, threadId, first, pointer, bytes)
})

test('an archived image reopens the same bytes by id after checkpoint commit and database reload', async () => {
  const { archiveToolCapture } = await archive()
  const { root, threadId } = scope('image')
  const bytes = Buffer.from('archived visual evidence '.repeat(5000)), base64 = bytes.toString('base64')
  const facts = await archiveToolCapture({ projectRoot: root, threadId, turnId: 't0',
    toolName: 'browser_action', raw: { toolResultMedia: { type: 'image', data: base64, mediaType: 'image/png' } } })
  assert.equal(facts.length, 1)
  const pointer = facts[0].payload
  const first = recordResult(threadId, 0, 'Original capture', facts, { type: 'image', data: base64, mediaType: 'image/png' })
  await verifyImageRecall(root, threadId, first, pointer, bytes)
})

async function verifyImageRecall(root, threadId, first, pointer, bytes) {
  const { reopenContextSource } = await archive()
  const base64 = bytes.toString('base64')
  const history = [first.pending, first.message]
  const prose = 'Recorded observations. '.repeat(1500)
  const note = appendEvent(threadId, { kind: 'assistant_message', role: 'assistant', turnId: 't0', content: prose })
  history.push({ role: 'assistant', content: prose, addomHistory: { turnId: 't0', sourceEventId: note.eventId } })
  for (let n = 1; n < 8; n++) {
    const result = recordResult(threadId, n, 'Recorded findings '.repeat(900))
    history.push(result.pending, result.message)
  }
  const prepared = await prepareRecordedContextRequest({ threadId, history: [{ role: 'system', content: 'Runtime' }, ...history,
    { role: 'user', content: 'Continue', addomHistory: { turnId: 'current' } }], activeTurnId: 'current', modelLimit: 16000, force: true,
    providerId: 'synthetic', model: 'fixture', apiKey: 'synthetic', summaryModelLimits: { inputTokens: 16000, outputTokens: 2000 },
    retryWait: async () => {}, summarizer: async (_p, _k, messages) => fixtureResponse(messages) })
  assert.equal(prepared.status, 'ready', prepared.compaction.reason)
  assert.equal(prepared.compaction.compacted, true)
  assert.ok(loadContextCheckpoint({ threadId }))
  const { searchConversation } = await import('../../src/main/tools/tool-result-retrieval-tool.mjs')
  const found = JSON.parse(await searchConversation(root, { query: pointer.description }, { threadId }))
  assert.ok(found.hits.some(hit => hit.attachments?.some(a => a.source_id === pointer.sourceId && a.kind === 'image')), 'a search names the image')
  closeDb()
  const reopened = await reopenContextSource({ threadId, sourceId: pointer.sourceId })
  assert.equal(reopened.status, 'ready')
  assert.equal(reopened.data, base64)
  assert.equal(reopened.contentHash, sha(bytes))
  assert.equal(getDb().prepare('SELECT count(*) n FROM chat_attachments WHERE thread_id=?').get(threadId).n, 1)
  const tool = await executeTool(root, 'read_source', { source_id: pointer.sourceId }, { threadId })
  assert.equal(tool.toolResultMedia.data, base64)
  assert.ok(tool.executionFacts.some(f => f.payload?.sourceId === pointer.sourceId))
}

test('in a compacted thread, the next turn sends a screenshot taken after the compaction as it was first sent', async () => {
  const { archiveToolCapture } = await archive()
  const { hydrateHistoryAttachmentsForModel } = await import('../../src/main/chat/chat-attachment-parts.mjs')
  const { snapshotModelToolMessage } = await import('../../src/main/chat/persisted-tool-history.mjs')
  const { restoredCheckpointHistory } = await import('../../src/main/chat/continuity/recorded-context-compaction.mjs')
  const { root, threadId } = scope('screenshot-after-compaction')
  const system = { role: 'system', content: 'Runtime' }
  const ask = (turnId, content) => {
    const event = appendEvent(threadId, { kind: 'user_message', role: 'user', turnId, content })
    return { role: 'user', content, addomHistory: { turnId, sourceEventId: event.eventId } }
  }
  const history = []
  for (let n = 1; n < 8; n++) {
    const step = recordResult(threadId, n, 'Recorded findings '.repeat(900))
    history.push(step.pending, step.message)
  }
  history.push(ask('t20', 'Check the page'))
  const prepared = await prepareRecordedContextRequest({ threadId, history: [system, ...history], activeTurnId: 't20', modelLimit: 16000, force: true,
    providerId: 'synthetic', model: 'fixture', apiKey: 'synthetic', summaryModelLimits: { inputTokens: 16000, outputTokens: 2000 },
    retryWait: async () => {}, summarizer: async (_p, _k, messages) => fixtureResponse(messages) })
  assert.equal(prepared.compaction.compacted, true, prepared.compaction.reason)

  const base64 = fs.readFileSync('assets/tray-icon.png').toString('base64')
  const media = { type: 'image', data: base64, mediaType: 'image/png' }
  const facts = await archiveToolCapture({ projectRoot: root, threadId, turnId: 't20', toolName: 'browser_action', raw: { toolResultMedia: media } })
  const shot = recordResult(threadId, 20, 'Screenshot captured.', facts, media)
  const options = { threadId, providerId: 'openai', model: 'gpt-6-luna',
    contextBudget: { modelWindowTokens: 200000, outputReserveTokens: 4096, inputCeilingTokens: 190000 } }
  const sent = restoredCheckpointHistory([system, ...history, shot.pending, shot.message], { ...options, activeTurnId: 't20' })
  assert.ok(JSON.stringify(sent).includes(base64), 'the turn that took it sends the image')

  const thanks = ask('t21', 'Thanks')
  closeDb()
  const { message: saved } = snapshotModelToolMessage(shot.message, options)
  const later = await hydrateHistoryAttachmentsForModel([shot.pending, { ...saved, addomHistory: shot.message.addomHistory }])
  const next = restoredCheckpointHistory([system, ...history, ...later, thanks], { ...options, activeTurnId: 't21' })
  const output = rows => rows.flatMap(row => Array.isArray(row.content) ? row.content : []).find(part => part.type === 'tool-result' && part.toolCallId === 'call20').output
  assert.deepEqual(output(next), output(sent))
})

test('a removed document returns a typed missing-byte gap, and another thread cannot reopen it', async () => {
  const { reopenContextSource } = await archive()
  const { threadId, projectId } = scope('document')
  const staged = await stageAttachmentFromBytes({ projectId, threadId, turnId: 't', mediaType: 'application/pdf',
    fileName: 'notes.pdf', bytes: Buffer.from('%PDF archived document') })
  const sourceId = `attachment:${staged.descriptor.attachmentId}`
  const other = scope('other')
  assert.equal((await reopenContextSource({ threadId: other.threadId, sourceId })).reason, 'source_not_in_thread')
  assert.equal((await reopenContextSource({ threadId, sourceId })).status, 'ready')
  await clearCachedAttachmentsForThread(threadId)
  const missing = await reopenContextSource({ threadId, sourceId })
  assert.equal(missing.status, 'gap')
  assert.equal(missing.code, 'source_archive_bytes_unavailable')
  assert.equal(missing.reason, 'attachment_not_found')
})

test('a removed attachment is disclosed as a gap when its source is read for compaction', async () => {
  const { readContinuitySources } = await import('../../src/main/chat/continuity/recorded-source-store.mjs')
  const { prepareContextCheckpoint } = await import('../../src/main/chat/continuity/context-checkpoints.mjs')
  const { threadId, projectId } = scope('missing-gap')
  const staged = await stageAttachmentFromBytes({ projectId, threadId, turnId: 't', mediaType: 'application/pdf',
    fileName: 'removed.pdf', bytes: Buffer.from('%PDF observed') })
  appendEvent(threadId, { kind: 'user_message', role: 'user', turnId: 't', content: 'Inspect this document',
    meta: { userContentParts: [{ type: 'file', attachmentId: staged.descriptor.attachmentId, filename: 'removed.pdf' }] } })
  assert.ok(!readContinuitySources({ threadId }).gaps.some(g => g.code === 'source_archive_bytes_unavailable'))
  await clearCachedAttachmentsForThread(threadId)
  const missing = readContinuitySources({ threadId }).gaps.find(g => g.code === 'source_archive_bytes_unavailable')
  assert.equal(missing?.reason, 'attachment_not_found')
  appendEvent(threadId, { kind: 'assistant_message', role: 'assistant', turnId: 't', content: 'The document was previously inspected.' })
  const plan = prepareContextCheckpoint({ threadId, cutEventId: Infinity })
  assert.ok(plan.gaps.some(g => g.code === 'source_archive_bytes_unavailable' && g.reason === 'attachment_not_found'))
})

test('a project-file reopen returns the recorded text and reports changed-since, never the new body', async () => {
  const { reopenContextSource } = await archive()
  const { root, threadId } = scope('file')
  fs.writeFileSync(path.join(root, 'notes.txt'), 'old\r\nbody')
  const event = recordResult(threadId, 0, 'old\r\nbody', [{ version: 1, type: 'source_archive', payload: {
    kind: 'project_file', path: 'notes.txt', contentHash: sha(Buffer.from('old\r\nbody')), sizeBytes: 9 } }], null, { path: 'notes.txt' }).event
  fs.writeFileSync(path.join(root, 'notes.txt'), 'new body not archived')
  const record = await reopenContextSource({ threadId, sourceId: `chat_event:${event.eventId}`, resultId: 'call0' })
  assert.equal(record.status, 'ready')
  assert.equal(record.text, 'old\r\nbody')
  assert.equal(record.changedSinceRead, true)
  assert.equal(record.contentHash, sha(Buffer.from('old\r\nbody')))
  assert.ok(!JSON.stringify(record).includes('new body not archived'))
})

test('the real read executor records the read-time hash and a ranged reopen tool returns the archived content', async () => {
  const { root, threadId } = scope('file-producer')
  fs.writeFileSync(path.join(root, 'observed.txt'), 'Observed\r\noriginal body')
  const executed = await executeTool(root, 'read_file', { path: 'observed.txt' }, { threadId, turnId: 't0' })
  assert.ok(executed.executionFacts.some(f => f.type === 'source_archive' && f.payload.contentHash === sha(Buffer.from(executed.result))))
  const event = recordResult(threadId, 0, executed.result, executed.executionFacts, null, { path: 'observed.txt' }).event
  fs.writeFileSync(path.join(root, 'observed.txt'), 'Changed')
  const reopened = await executeTool(root, 'read_source', { source_id: `chat_event:${event.eventId}`, offset: 2, max_chars: 7 }, { threadId })
  const body = JSON.parse(reopened.result)
  assert.equal(body.text, 'served\r')
  assert.equal(body.changedSinceRead, true)
})

test('a reopened fetched page preserves its URL and fetch time and remains untrusted', async () => {
  const { reopenContextSource } = await archive()
  const { threadId } = scope('web')
  const event = recordResult(threadId, 0, 'Archived extracted page text', [{ version: 1, type: 'source_archive', payload: {
    kind: 'web_page', url: 'https://example.invalid/page', fetchedAt: 123456, untrusted: true } }]).event
  const record = await reopenContextSource({ threadId, sourceId: `chat_event:${event.eventId}`, resultId: 'call0' })
  assert.equal(record.status, 'ready')
  assert.equal(record.text, 'Archived extracted page text')
  assert.equal(record.url, 'https://example.invalid/page')
  assert.equal(record.fetchedAt, 123456)
  assert.equal(record.untrusted, true)
})

test('a fetched page cut at its limit is found by its URL and read on from the cut with read_source', async () => {
  const { searchConversation, readSource } = await import('../../src/main/tools/tool-result-retrieval-tool.mjs')
  const { root, threadId } = scope('web-long')
  const url = 'https://example.invalid/long-page'
  const full = `URL: ${url}\n\n` + Array.from({ length: 2000 }, (_, i) => `line ${i} of the page`).join('\n')
  const shown = `${full.slice(0, 12000)}\n\n[cut]`
  const { event } = recordResult(threadId, 0, shown, [{ version: 1, type: 'source_archive', payload: {
    kind: 'web_page', url, fetchedAt: 1, untrusted: true, text: full, contentHash: sha(full), sizeBytes: Buffer.byteLength(full) } }])
  const found = JSON.parse(await searchConversation(root, { query: url }, { threadId }))
  assert.ok(found.hits.some(hit => hit.source_id === `chat_event:${event.eventId}`), JSON.stringify(found))
  const rest = JSON.parse(await readSource(root, { source_id: `chat_event:${event.eventId}`, offset: 12000, max_chars: 4000 }, { threadId }))
  assert.equal(rest.status, 'ready')
  assert.equal(rest.text, full.slice(12000, 16000))
})

test('a warm source-envelope cache still reports an attachment removed from disk', async () => {
  const { assembleOriginalContext } = await import('../../src/main/chat/continuity/source-context-reassembly.mjs')
  const { threadId, projectId } = scope('warm-envelope-availability')
  const staged = await stageAttachmentFromBytes({ projectId, threadId, turnId: 'old', kind: 'image', mediaType: 'image/png', bytes: Buffer.from('archived image') })
  appendEvent(threadId, { kind: 'user_message', role: 'user', turnId: 'old', content: 'Inspect the image',
    meta: { userContentParts: [{ type: 'image', attachmentId: staged.descriptor.attachmentId }] } })
  const options = { threadId, db: getDb(), assembly: { budget: { modelWindowTokens: 16000 },
    currentMessages: [{ role: 'user', content: 'Continue' }] } }
  assert.equal(assembleOriginalContext(options).gaps.length, 0)
  await clearCachedAttachmentsForThread(threadId)
  const next = assembleOriginalContext(options)
  assert.ok(next.gaps.some(g => g.code === 'source_archive_bytes_unavailable' && g.reason === 'attachment_not_found'))
})

test('attachment pointer byte tampering produces a checksum gap and cannot replace archived evidence', async () => {
  const { reopenContextSource } = await archive()
  const { resolveCachedAttachmentFilePath } = await import('../../src/main/attachments/attachment-cache.mjs')
  const { threadId, projectId } = scope('tampered')
  const staged = await stageAttachmentFromBytes({ projectId, threadId, turnId: 't', kind: 'image', mediaType: 'image/png', bytes: Buffer.from('original') })
  const file = await resolveCachedAttachmentFilePath(staged.descriptor.attachmentId, { threadId, projectId })
  fs.writeFileSync(file.absolutePath, 'replaced')
  const result = await reopenContextSource({ threadId, sourceId: `attachment:${staged.descriptor.attachmentId}` })
  assert.equal(result.status, 'gap')
  assert.equal(result.reason, 'attachment_checksum_mismatch')
  assert.equal(result.data, undefined)
})

test('adding pointers preserves string-valued assistant snapshots byte for byte', async () => {
  const { contextSourcesToHistory } = await import('../../src/main/chat/continuity/context-source-policy.mjs')
  const message = { role: 'assistant', content: 'Exact snapshot\r\n  observation\n- item' }
  const rows = contextSourcesToHistory([{ kind: 'assistant_message', eventId: 1, turnId: 't',
    meta: { contextEvidence: { version: 1, message } } }])
  assert.equal(rows[0].content, message.content)
})

test('provider-generated and shown artifacts reuse their existing attachment IDs as archive pointers', async () => {
  const { sourceArchivePointers } = await import('../../src/main/chat/continuity/archived-source-pointers.mjs')
  const { reopenContextSource } = await archive()
  const { projectId, threadId } = scope('generated')
  const staged = await stageAttachmentFromBytes({ projectId, threadId, turnId: 't', kind: 'image', mediaType: 'image/png', bytes: Buffer.from('generated bytes') })
  const event = appendEvent(threadId, { kind: 'provider_tool_output', role: 'assistant', turnId: 't', content: 'image_generation',
    meta: { generatedArtifacts: [{ ...staged.descriptor, kind: 'image', source: 'generated' }] } })
  const { loadContextSource } = await import('../../src/main/chat/continuity/context-records.mjs')
  const pointer = sourceArchivePointers(loadContextSource({ threadId, sourceId: event.eventId }))[0]
  assert.equal(pointer?.sourceId, `attachment:${staged.descriptor.attachmentId}`)
  assert.equal(pointer.sizeBytes, Buffer.byteLength('generated bytes'))
  assert.equal((await reopenContextSource({ threadId, sourceId: pointer.sourceId })).data, Buffer.from('generated bytes').toString('base64'))
})

test('a hostile stored project path is rejected before any outside-project lstat', async t => {
  const fsPromises = (await import('node:fs/promises')).default
  const { reopenContextSource } = await archive()
  const { root, threadId } = scope('outside-path')
  const event = recordResult(threadId, 0, 'Recorded body', [{ version: 1, type: 'source_archive', payload: {
    kind: 'project_file', path: '../outside.txt', contentHash: sha(Buffer.from('Recorded body')), sizeBytes: 13 } }]).event
  const visited = [], lstat = fsPromises.lstat.bind(fsPromises)
  t.mock.method(fsPromises, 'lstat', async (file, ...args) => { visited.push(path.resolve(file)); return lstat(file, ...args) })
  const record = await reopenContextSource({ threadId, sourceId: `chat_event:${event.eventId}`, resultId: 'call0' })
  assert.equal(record.currentState, 'unavailable_or_path_changed')
  assert.equal(record.text, 'Recorded body')
  assert.ok(visited.every(file => { const rel = path.relative(root, file); return !rel.startsWith('..') && !path.isAbsolute(rel) }),
    'containment must be checked before filesystem traversal')
})

test('project drift hashing is bounded by the archived size even when the current file grows during the check', async t => {
  const fsPromises = (await import('node:fs/promises')).default
  const { reopenContextSource } = await archive()
  const { root, threadId } = scope('growing-file'), file = path.join(root, 'growing.txt')
  const original = Buffer.alloc(128 * 1024, 'a')
  fs.writeFileSync(file, original)
  const event = recordResult(threadId, 0, 'Archived excerpt', [{ version: 1, type: 'source_archive', payload: {
    kind: 'project_file', path: 'growing.txt', contentHash: sha(original), sizeBytes: original.length } }]).event
  const readFile = fsPromises.readFile.bind(fsPromises), open = fsPromises.open.bind(fsPromises)
  let unboundedReads = 0, requestedBytes = 0, grew = false, closed = false
  const grow = () => { if (!grew) { fs.appendFileSync(file, Buffer.alloc(1024 * 1024, 'b')); grew = true } }
  t.mock.method(fsPromises, 'readFile', async (target, ...args) => {
    if (path.resolve(target) === file) { unboundedReads++; grow() }
    return readFile(target, ...args)
  })
  t.mock.method(fsPromises, 'open', async (target, ...args) => {
    const handle = await open(target, ...args)
    if (path.resolve(target) !== file) return handle
    return { stat: () => handle.stat(), close: async () => { closed = true; await handle.close() },
      read: async (buffer, offset, length, position) => {
        requestedBytes += length
        const result = await handle.read(buffer, offset, length, position)
        grow()
        return result
      } }
  })
  const record = await reopenContextSource({ threadId, sourceId: `chat_event:${event.eventId}`, resultId: 'call0' })
  assert.equal(record.text, 'Archived excerpt')
  assert.equal(record.changedSinceRead, true)
  assert.equal(unboundedReads, 0, 'never read the current file with unbounded readFile')
  assert.ok(requestedBytes > 0 && requestedBytes <= original.length)
  assert.equal(closed, true)
})

test('bounded drift hashing handles empty files and distinguishes equal-sized replacements', async () => {
  const { reopenContextSource } = await archive()
  const { root, threadId } = scope('bounded-hash')
  for (const [n, body] of ['', 'original'].entries()) {
    const name = `file-${n}.txt`, file = path.join(root, name)
    fs.writeFileSync(file, body)
    const event = recordResult(threadId, n, body, [{ version: 1, type: 'source_archive', payload: {
      kind: 'project_file', path: name, contentHash: sha(Buffer.from(body)), sizeBytes: Buffer.byteLength(body) } }]).event
    const identity = { threadId, sourceId: `chat_event:${event.eventId}`, resultId: `call${n}` }
    const unchanged = await reopenContextSource(identity)
    assert.equal(unchanged.currentState, 'unchanged')
    if (body) {
      const stat = fs.statSync(file)
      fs.writeFileSync(file, 'replaced')
      fs.utimesSync(file, stat.atime, stat.mtime)
      const changed = await reopenContextSource(identity)
      assert.equal(changed.changedSinceRead, true)
      assert.equal(changed.text, body)
    }
  }
})

test('mid-turn PDF errors report via onError without aborting the turn or blocking later queued messages', async () => {
  const { submitTurnUserMessage, drainTurnUserMessagesIntoHistory } = await import('../../src/main/chat/chat-turn-user-messages.mjs')
  const context = scope('pdf-midturn-error')
  const { descriptor: bad } = await stageAttachmentFromBytes({ ...context, mediaType: 'application/pdf', fileName: 'corrupt.pdf', bytes: Buffer.from('%PDF bad') })
  const good = await stagePdf(context, ['Clean follow-up addendum'], 'good.pdf')
  const run = { turnId: 't-mid' }
  await submitTurnUserMessage(run, {
    clientMessageId: 'm-bad',
    text: 'Check the corrupt file.',
    attachments: [{ attachmentId: bad.attachmentId, mediaType: 'application/pdf', fileName: 'corrupt.pdf', kind: 'file' }],
  })
  await submitTurnUserMessage(run, {
    clientMessageId: 'm-good',
    text: 'Check the valid file.',
    attachments: [{ attachmentId: good.attachmentId, mediaType: 'application/pdf', fileName: 'good.pdf', kind: 'file' }],
  })
  const history = [
    { role: 'user', content: 'Start' },
    { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'c1', toolName: 'read_file', input: {} }] },
    { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'c1', toolName: 'read_file', output: { type: 'text', value: 'ok' } }] },
  ]
  const errors = []
  const drained = await drainTurnUserMessagesIntoHistory(run, history, {
    round: 1,
    threadId: context.threadId,
    providerId: 'ollama',
    model: 'qwen4:35b-turbo',
    modelContext: { limitTokens: 65536 },
    tools: { read_source: {} },
    onError: (entry) => errors.push(entry),
  })
  assert.equal(errors.length, 1)
  assert.equal(errors[0].message.clientMessageId, 'm-bad')
  assert.match(String(errors[0].error?.message || ''), /could not be read completely/)
  assert.deepEqual(drained.map(m => m.clientMessageId), ['m-good'])
  assert.match(JSON.stringify(history.at(-1).content), /Clean follow-up addendum/)
})

test('pdfPages atomically heals a truncated or corrupt PDF text cache file', async () => {
  const { pdfPages } = await import('../../src/main/attachments/pdf-text.mjs')
  const { pdfTextCachePath } = await import('../../src/main/attachments/attachment-cache.mjs')
  const { reopenContextSource } = await archive()
  const context = scope('pdf-cache-heal')
  const part = await stagePdf(context, ['Recovered clause'], 'heal.pdf')
  const record = await reopenContextSource({ threadId: context.threadId, sourceId: 'attachment:' + part.attachmentId })
  const cacheFile = pdfTextCachePath(record)
  fs.writeFileSync(cacheFile, '{"truncated":', 'utf8')
  const pages = await pdfPages(record)
  assert.deepEqual(pages, ['Recovered clause'])
  assert.deepEqual(JSON.parse(fs.readFileSync(cacheFile, 'utf8')), ['Recovered clause'])
  const leftoverTmps = fs.readdirSync(path.dirname(cacheFile)).filter(name => name.endsWith('.tmp'))
  assert.deepEqual(leftoverTmps, [])
})

test('switching from a native-PDF route to a local-PDF route converts earlier PDF turns to read_source pointers', async () => {
  const { buildChatStreamRoundContext } = await import('../../src/main/ipc-handlers/chat-stream-handler-round-context.mjs')
  const { toAISDKTools } = await import('../../src/main/tools/tool-definitions.mjs')
  const context = scope('pdf-route-switch')
  const part = await stagePdf(context, ['Clause 1: thirty days notice'], 'earlier.pdf')
  const sourceId = 'attachment:' + part.attachmentId
  const all = toAISDKTools('ask', true)
  const tools = { read_source: all.read_source, read_file: all.read_file }
  const priorTurn = { role: 'user', content: [{ type: 'text', text: 'Read earlier.pdf' }, part], addomHistory: { turnId: 't1' } }
  const priorReply = { role: 'assistant', content: 'Noted.' }
  const currentTurn = { role: 'user', content: 'Quote the notice period from earlier.pdf.', addomHistory: { turnId: 't2' } }
  const round = await buildChatStreamRoundContext({
    providerId: 'ollama',
    model: 'qwen4:35b-turbo',
    sourceHistoryMessages: [priorTurn, priorReply, currentTurn],
    modelCapabilities: { modelId: 'qwen4:35b-turbo', contextWindowTokens: 65536, contextWindowSource: 'ollama_live' },
    userMessage: 'Quote the notice period from earlier.pdf.',
    activeProjectId: context.projectId,
    activeThreadId: context.threadId,
    activeTurnId: 't2',
    tools,
    settings: { attachmentTextExtraction: { enabled: true } },
    persistTimelineEvent: () => ({ event: { eventId: 1 } }),
  })
  const convertedPrior = round.history.find(m => m.role === 'user' && m.addomHistory?.turnId === 't1')
  assert.ok(convertedPrior, 'earlier turn preserved in history')
  assert.match(JSON.stringify(convertedPrior.content), new RegExp(sourceId))
  assert.match(JSON.stringify(convertedPrior.content), /read_source/)
  assert.equal(Array.isArray(convertedPrior.content) && convertedPrior.content.some(p => p?.type === 'file'), false)
})
