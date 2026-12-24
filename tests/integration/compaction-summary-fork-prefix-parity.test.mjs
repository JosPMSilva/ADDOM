import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { jsonSchema } from 'ai'
import { buildToolResultMessage, createStreamWithTools } from '../../src/main/api-clients/ai-provider.mjs'
import { recordToolStepOutcome } from '../../src/main/chat/chat-turn-events.mjs'
import { createCanonicalRootEventWriter } from '../../src/main/chat/canonical-root-event-writer.mjs'
import { capturedToolMessage } from '../../src/main/chat/native-tool-capture.mjs'
import { modelToolEvidence } from '../../src/main/chat/tool-message-capture.mjs'
import { applyOpenAIPlanRequestRules } from '../../src/main/openai-plan/openai-plan-fetch.mjs'
import { preparePreCallRoundContext } from '../../src/main/chat/chat-stream-precall-round.mjs'
import { createBaseArgs } from './chat-stream-precall-round-test-helpers.mjs'
import { fixtureResponse } from './context-summary-fixture.mjs'
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-fork-prefix-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject } = await import('../../src/main/workspace/workspace-store.mjs')
const { compactHistoryForContextWindow } = await import('../../src/main/chat/context-compaction.mjs')
const { resolveCompactionRoute } = await import('../../src/main/chat/continuity/compaction-route.mjs')
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })

// A compaction summary on the chat's own route is the chat's request plus the summary prompt, so
// the provider reads the whole conversation from its prompt cache. These tests compare the wire
// bodies the real dispatch sends: the round before the compaction and the forked summary call.
const STATE = '[ADDOM Turn State]\nMode: execute.\n[ADDOM Turn State END]'
const call = (n, providerOptions) => ({ type: 'tool-call', toolCallId: `call_${n}`, toolName: 'read_file',
  input: { path: `f${n}.txt` }, ...(providerOptions ? { providerOptions } : {}) })
const reasoning = (n, providerOptions) => ({ type: 'reasoning', text: `Reasoning ${n}.`, ...(providerOptions ? { providerOptions } : {}) })
const ROUTES = [
  { label: 'OpenAI API key', providerId: 'openai', model: 'gpt-6-luna', authMethod: 'api_key',
    parts: n => [reasoning(n, { openai: { itemId: `rs_${n}`, reasoningEncryptedContent: null } }), call(n, { openai: { itemId: `fc_${n}` } })] },
  { label: 'OpenAI ChatGPT plan', providerId: 'openai', model: 'gpt-6-luna', authMethod: 'chatgpt_plan',
    parts: n => [reasoning(n, { openai: { itemId: `rs_${n}`, reasoningEncryptedContent: `ENC_${n}` } }), call(n, { openai: { itemId: `fc_${n}` } })] },
  { label: 'Anthropic', providerId: 'anthropic', model: 'claude-sonnet-5-5', authMethod: 'api_key',
    parts: n => [reasoning(n, { anthropic: { signature: `sig_${n}` } }), call(n)] },
  { label: 'Gemini', providerId: 'gemini', model: 'gemini-3-pro', authMethod: 'api_key',
    parts: n => [call(n, { google: { thoughtSignature: `ts_${n}` } })] },
  { label: 'DeepSeek', providerId: 'deepseek', model: 'deepseek-flash', authMethod: 'api_key', parts: n => [reasoning(n), call(n)] },
  { label: 'DeepSeek with PDF', providerId: 'deepseek', model: 'deepseek-flash', authMethod: 'api_key', pdf: true, parts: n => [reasoning(n), call(n)] },
]
const fileTools = { read_file: { description: 'Read a file.', inputSchema: jsonSchema({ type: 'object', properties: { path: { type: 'string' } } }) } }
const settingsFor = route => route.providerId === 'openai' ? { transportMode: 'responses_stream', reasoningEffort: 'high' } : {}

// The first request body a dispatch sends; the capturing fetch stops it there.
async function wire(dispatch) {
  const real = globalThis.fetch
  let body = null
  globalThis.fetch = async (_url, init = {}) => {
    body ??= JSON.parse(init.body)
    throw Object.assign(new Error('Request captured.'), { name: 'AbortError' })
  }
  try { await dispatch() } catch (error) { if (body === null) throw error } finally { globalThis.fetch = real }
  // The plan route's own request rules apply to every request it sends alike.
  return body
}
const planRules = (route, body) => route.authMethod === 'chatgpt_plan' ? applyOpenAIPlanRequestRules(body) : body
const rowsOf = body => body.input || body.messages || body.contents

// The request context the round hands to a forked summary, as the precall builds it.
async function forkContextFor(route, threadId, turnId, epoch) {
  let forkRequestContext = null
  const renderTurnState = Object.assign(() => STATE, { lastChangeKey: STATE, lastEpoch: epoch })
  const { args } = createBaseArgs({ providerId: route.providerId, model: route.model, activeThreadId: threadId, activeTurnId: turnId,
    providerRuntimeSettings: { [route.providerId]: settingsFor(route) }, openAIExecutionAuthContext: { authMethod: route.authMethod },
    renderTurnState, continuityRuntime: { async applyBeforeModelCall(options) { forkRequestContext = options.forkRequestContext; return { history: args.history } } } })
  await preparePreCallRoundContext(args)
  return forkRequestContext
}

// Anthropic caches the prefix that ends at a cache_control block and reads it back from a later
// breakpoint up to 20 positions on (platform.claude.com/docs/en/build-with-claude/prompt-caching,
// read 2026-12-03). The marker is no prefix content: the rolling breakpoint moves to the newest row.
const unmarked = value => JSON.stringify(value, (key, field) => key === 'cache_control' ? undefined : field)
const markedBlocks = rows => rows.flatMap(row => Array.isArray(row.content) ? row.content : [row])
  .flatMap((block, index) => block?.cache_control ? [index] : [])

function assertPrefixParity(route, chat, summary, label) {
  const chatRows = rowsOf(chat), summaryRows = rowsOf(summary)
  assert.ok(summaryRows.length > chatRows.length, `${label}: the summary adds its prompt after the chat's request`)
  chatRows.forEach((row, index) => assert.ok(unmarked(summaryRows[index]) === unmarked(row), `${label}: request item ${index} differs`))
  if (route.providerId === 'anthropic') {
    const written = markedBlocks(chatRows).at(-1), read = markedBlocks(summaryRows).at(-1)
    assert.ok(written >= 0 && read - written < 20, `${label}: the summary's breakpoint reads back to the round's (${written} -> ${read})`)
  }
  // Everything ahead of the conversation (instructions, tools, cache key, stored state, effort,
  // thinking) is the round's; only the output cap is the summary's own.
  const head = body => unmarked(Object.fromEntries(Object.entries(body)
    .filter(([key]) => !['input', 'messages', 'contents', 'max_output_tokens', 'max_tokens', 'max_completion_tokens'].includes(key))
    .map(([key, value]) => key === 'generationConfig' ? [key, { ...value, maxOutputTokens: undefined }] : [key, value])))
  assert.equal(head(summary), head(chat), `${label}: request fields outside the conversation`)
  if (route.providerId === 'openai') {
    assert.equal(summary.previous_response_id, undefined, `${label}: a summary never continues the chat's response chain`)
    assert.equal(summary.conversation, undefined, `${label}: a summary never continues the chat's conversation`)
  }
}

for (const route of ROUTES) test(`${route.label}: the forked summary sends the round's request byte for byte, before and after a checkpoint`, async () => {
  const tools = route.pdf ? { ...fileTools, read_source: (await import('../../src/main/tools/tool-definitions.mjs')).toAISDKTools('ask', true).read_source } : fileTools
  const { activeThread, project } = registerProject(path.join(scratch, route.label.replace(/\W+/g, '-')))
  const threadId = activeThread.id, turnId = `turn-${route.label}`
  const routeIds = { providerId: route.providerId, model: route.model }
  const writer = createCanonicalRootEventWriter({ projectId: project.id, threadId, turnId, ...routeIds })
  const scoped = settingsFor(route)
  let epoch = ''
  const chatContext = () => ({ threadId, turnId, projectId: project.id, mode: 'execute', turnState: STATE, turnStateChangeKey: STATE,
    ...(epoch ? { turnStateEpoch: epoch } : {}),
    ...(route.providerId === 'openai' ? { openai: { store: route.authMethod !== 'chatgpt_plan', previousResponseId: '', conversationId: '' } } : {}) })
  const dispatch = messages => wire(() => createStreamWithTools(route.providerId, 'synthetic', messages,
    { model: route.model, tools, providerRuntimeSettings: scoped, requestContext: chatContext() }, () => {}, () => {}))
  let history
  if (route.pdf) {
    const { textPdf } = await import('../helpers/text-pdf.mjs')
    const { stageAttachmentFromBytes } = await import('../../src/main/attachments/attachment-cache.mjs')
    const { buildChatStreamRoundContext } = await import('../../src/main/ipc-handlers/chat-stream-handler-round-context.mjs')
    const { descriptor } = await stageAttachmentFromBytes({ projectId: project.id, threadId, turnId,
      fileName: 'short.pdf', mediaType: 'application/pdf', bytes: textPdf(['PDF prefix evidence']) })
    const opener = { role: 'user', content: [{ type: 'text', text: 'Read the files and report.' },
      { type: 'file', attachmentId: descriptor.attachmentId, mediaType: 'application/pdf', filename: 'short.pdf' }], addomHistory: { turnId } }
    const context = await buildChatStreamRoundContext({ ...routeIds, tools, settings: {}, activeThreadId: threadId,
      activeProjectId: project.id, activeTurnId: turnId, sourceHistoryMessages: [opener],
      userMessage: opener.content[0].text, persistTimelineEvent: writer.persistTimelineEvent })
    history = context.history
    assert.equal(JSON.stringify((await dispatch(history)).messages).split('PDF prefix evidence').length, 2)
    const { executeTool } = await import('../../src/main/tools/fs-tool-executor.mjs')
    const input = { source_id: 'attachment:' + descriptor.attachmentId, page: 1, format: 'image' }
    const view = await executeTool(project.path, 'read_source', input, { threadId, turnId, supportsVision: true })
    const part = { type: 'tool-call', toolName: 'read_source', toolCallId: 'page1', input }
    const evidence = modelToolEvidence({ role: 'assistant', content: [reasoning(0), part] }, routeIds)
    writer.persistTimelineEvent('tool_pending', { role: 'assistant', meta: { captureProducer: 'root_provider_batch', contextEvidence: evidence } })
    history.push(capturedToolMessage(evidence))
    recordToolStepOutcome({ tc: { id: 'page1', name: 'read_source', input }, toolInput: input, ...view, decision: 'approved',
      history, threadId, turnId, ...routeIds, persistTimelineEvent: writer.persistTimelineEvent, buildToolResultMessage })
    assert.equal(JSON.stringify((await dispatch(history)).messages).split(view.toolResultMedia.data).length, 2)
  } else {
    writer.persistTimelineEvent('user_message', { role: 'user', content: 'Read the files and report.' })
    history = [{ role: 'system', content: 'You are ADDOM.' }, { role: 'user', content: 'Read the files and report.', addomHistory: { turnId } }]
  }
  const round = n => {
    const evidence = modelToolEvidence({ role: 'assistant', content: route.parts(n) }, routeIds)
    writer.persistTimelineEvent('tool_pending', { role: 'assistant', meta: { captureProducer: 'root_provider_batch', contextEvidence: evidence } })
    history.push(capturedToolMessage(evidence))
    recordToolStepOutcome({ tc: { id: `call_${n}`, name: 'read_file', input: { path: `f${n}.txt` } }, result: `RESULT_${n} ${"Observed line. ".repeat(600)}`, decision: 'approved',
      history, threadId, turnId, ...routeIds, persistTimelineEvent: writer.persistTimelineEvent, buildToolResultMessage })
  }
  const compact = async () => {
    let summary = null
    const providerRuntimeSettings = { [route.providerId]: scoped }
    const result = await compactHistoryForContextWindow(history, { threadId, projectId: project.id, activeTurnId: turnId, force: true,
      ...routeIds, apiKey: 'synthetic', authMethod: route.authMethod, modelLimit: 200_000, activeToolDefinitions: tools, retryWait: async () => {},
      summaryModelLimits: { inputTokens: 200_000, outputTokens: 16_000 }, providerRuntimeSettings,
      // The chat's own route, as the chat handler resolves it with no summary model set.
      compactionRoute: await resolveCompactionRoute({ settings: {}, chatRoute: { ...routeIds, authMethod: route.authMethod }, providerRuntimeSettings }),
      requestContext: { threadId, turnId, turnState: STATE, turnStateChangeKey: STATE, ...(epoch ? { turnStateEpoch: epoch } : {}) },
      forkRequestContext: await forkContextFor(route, threadId, turnId, epoch),
      summarizer: async (providerId, apiKey, messages, options) => {
        summary ??= await wire(() => createStreamWithTools(providerId, apiKey, messages, options, () => {}, () => {}))
        return fixtureResponse(messages)
      } })
    assert.equal(result.checkpointCommitted, true, JSON.stringify({ reason: result.reason, status: result.status, ledger: result.summaryLedger || result.compactionLedger }).slice(0, 1500))
    assert.equal(result.summaryLedger?.forked, true, 'the summary is forked from the chat request')
    return { result, summary }
  }

  // Comp #1: the live history of the turn.
  for (const n of [1, 2]) { await dispatch(history); round(n) }
  const chat1 = await dispatch(history)
  round(3)
  const first = await compact()
  assertPrefixParity(route, planRules(route, chat1), planRules(route, first.summary), 'Comp #1')

  // Comp #2: the request the checkpoint assembles, with the copies sent since that checkpoint.
  history = first.result.history
  epoch = 'post-compact:1'
  for (const n of [4, 5]) { await dispatch(history); round(n) }
  const chat2 = await dispatch(history)
  round(6)
  const second = await compact()
  assertPrefixParity(route, planRules(route, chat2), planRules(route, second.summary), 'Comp #2')
})

test('the round hands a forked summary its stored state and tier, never its response chain; counts keep their own context', async () => {
  for (const [authMethod, store] of [['api_key', true], ['chatgpt_plan', false]]) {
    let seen = null
    const { args } = createBaseArgs({ providerRuntimeSettings: { openai: {} }, openAIExecutionAuthContext: { authMethod },
      turnOptions: { processingMode: 'standard' },
      resolveOpenAIThreadContinuation: () => ({ previousResponseId: 'resp_chat', conversationId: '', invalidReason: '' }),
      continuityRuntime: { async applyBeforeModelCall(options) { seen = options; return { history: args.history } } } })
    await preparePreCallRoundContext(args)
    assert.deepEqual(seen.forkRequestContext.openai, { store }, authMethod)
    assert.equal(seen.forkRequestContext.processingMode, 'standard')
    assert.equal(seen.requestContext.openai, undefined, 'a count is of the whole conversation, without stored state')
  }
})
