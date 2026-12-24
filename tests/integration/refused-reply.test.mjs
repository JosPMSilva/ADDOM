import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-refused-reply-'))
process.env.ADDOM_USER_DATA_PATH = userData
after(() => { try { fs.rmSync(userData, { recursive: true, force: true }) } catch { /* best-effort cleanup */ } })

const { finalizeProviderModelRound } = await import('../../src/main/chat/chat-stream-model-step.mjs')
const { createCanonicalRootEventWriter } = await import('../../src/main/chat/canonical-root-event-writer.mjs')
const { contextSourcesToHistory } = await import('../../src/main/chat/continuity/context-source-policy.mjs')
const { resolveOpenAIContinuationPersistence } = await import('../../src/main/api-clients/openai-continuation-context.mjs')
const { __setCreateStreamWithToolsForTests } = await import('../../src/main/api-clients/ai-provider.mjs')
const { runSingleAgent } = await import('../../src/main/moa/agent-runtime.mjs')
const { executeSendMessage } = await import('../../src/renderer/components/chat/chat-panel-helpers.mjs')
const { turnNotices } = await import('../../src/renderer/components/chat/turn-notices.mjs')

function refuse({ stopReason = 'content-filter', toolCalls = [], round = 1, earlierToolCalls = 0 } = {}) {
  const rows = [], deliveries = [], history = []
  const writer = createCanonicalRootEventWriter({ threadId: 'thread', turnId: 'turn',
    appendMany: (_id, drafts) => { rows.push(...drafts); return drafts.map(draft => ({ inserted: true, event: { canonical: { ...draft, schemaVersion: 1 } } })) },
    listRecords: () => [],
    send: (channel, payload) => deliveries.push({ channel, payload }) })
  const result = finalizeProviderModelRound({
    streamResult: { stopReason, text: 'Half an answer', toolCalls, reasoning: '', usage: null },
    errorDiagnostics: { guardrailFailures: [], usedTools: [], toolCallCount: earlierToolCalls },
    loop: { cancelled: false }, mode: 'execute', providerId: 'anthropic', round, history,
    activeThreadId: 'thread', activeTurnId: 'turn', activeAssistantMessageId: 'answer',
    finalizeRoundWithoutTools: () => assert.fail('a declined reply is not a finished answer'),
    commitFailureTurn: writer.commitFailureTurn,
  })
  return { result, rows, history, error: deliveries.find(d => d.channel === 'chat:error')?.payload,
    terminal: deliveries.find(d => d.channel === 'chat:turn-state')?.payload }
}

for (const stopReason of ['content-filter', 'content_filter', 'refusal']) {
  test(`${stopReason}: the turn fails, its text is not kept and its tool calls do not run`, () => {
    for (const toolCalls of [[], [{ id: 'call', name: 'write_file', input: { path: 'file.js' } }]]) {
      const { result, rows, history, error, terminal } = refuse({ stopReason, toolCalls })
      assert.equal(result.shouldBreakRoundLoop, true)
      assert.deepEqual(history, [])
      assert.equal(terminal.status, 'error')
      assert.equal(terminal.reason, 'reply_refused')
      assert.equal(terminal.leftOutOfHistory, true)
      assert.equal(error.leftOutOfHistory, true)
      assert.equal(JSON.stringify(rows).includes('Half an answer'), false)
    }
  })
}

test('a turn that already ran something stays in the history', () => {
  for (const options of [{ round: 2 }, { earlierToolCalls: 1 }]) {
    const { error, terminal } = refuse(options)
    assert.equal(terminal.reason, 'reply_refused')
    assert.equal(terminal.leftOutOfHistory, undefined)
    assert.equal(error.leftOutOfHistory, undefined)
  }
})

test('a recorded turn left out of the history sends neither its request nor its text, but keeps notices', () => {
  const event = (eventId, turnId, kind, content, meta = {}) => ({ eventId, turnId, kind, content, role: kind === 'user_message' ? 'user' : 'assistant', meta })
  const sources = leftOutOfHistory => [
    event(1, 'a', 'user_message', 'First'), event(2, 'a', 'assistant_message', 'Answer'), event(3, 'a', 'turn_completed', '', { status: 'ok' }),
    event(4, 'b', 'user_message', 'Declined request'), event(5, 'b', 'background_job_ended', 'Build finished', { notice: { id: 'job' } }),
    event(6, 'b', 'turn_completed', '', { status: 'error', reason: 'reply_refused', ...(leftOutOfHistory ? { leftOutOfHistory } : {}) }),
    event(7, 'c', 'user_message', 'Next'),
  ]
  assert.deepEqual(contextSourcesToHistory(sources(true)).map(row => row.content), ['First', 'Answer', 'Build finished', 'Next'])
  assert.ok(contextSourcesToHistory(sources(false)).some(row => row.content === 'Declined request'))
})

test('the next message is sent without the turn left out of the history', async () => {
  const message = (id, turnId, role, content, extra = {}) => ({ id, role, content, status: 'done', streamMeta: { turnId }, ...extra })
  const send = async (leftOutOfHistory) => {
    let sent
    await executeSendMessage({ rawContent: 'Next',
      selectedProvider: 'anthropic', selectedModel: 'fixture', activeThreadId: 'thread',
      getChatState: () => ({ messages: [message('a', 'a', 'user', 'First'), message('a2', 'a', 'assistant', 'Answer'),
        message('b', 'b', 'user', 'Declined request'), message('b2', 'b', 'assistant', 'Error', { status: 'error', failureReason: 'reply_refused', leftOutOfHistory })] }),
      addUserMessage: () => 'c', chatStream: (...args) => { sent = JSON.stringify(args) },
    })
    return sent
  }
  const without = await send(true)
  assert.match(without, /First/)
  assert.match(without, /Answer/)
  assert.doesNotMatch(without, /Declined request|previous attempt failed/)
  assert.match(await send(undefined), /Declined request/)
})

test('an OpenAI chain does not continue from a declined response', () => {
  assert.deepEqual(resolveOpenAIContinuationPersistence({ responseMeta: { responseId: 'resp' }, stopReason: 'content-filter' }),
    { chainValid: false, chainInvalidReason: 'reply_refused' })
})

test('a helper whose reply is declined fails without a retry and does not report the partial text', async () => {
  let calls = 0
  __setCreateStreamWithToolsForTests(async () => { calls++; return { stopReason: 'content-filter', text: 'Half an answer', toolCalls: [], usage: {} } })
  try {
    const result = await runSingleAgent({ task_id: 'declined', instruction: 'Review.', expected_output_format: 'summary' },
      { id: 'reviewer', name: 'Reviewer', providerId: 'anthropic', model: 'fixture' }, 'fixture', userData, () => {}, undefined, {})
    assert.equal(calls, 1)
    assert.equal(result.status, 'failed')
    assert.equal(result.retryable, false)
    assert.match(result.error, /declined/)
    assert.equal(JSON.stringify(result).includes('Half an answer'), false)
  } finally { __setCreateStreamWithToolsForTests(null) }
})

test('the notice says the reply was declined, and whether the message is left out', () => {
  const text = extra => turnNotices({ role: 'assistant', status: 'error', failureReason: 'reply_refused', content: 'Error', ...extra },
    { t: (_key, { defaultValue } = {}) => defaultValue })[0].text
  assert.match(text(), /declined this reply/)
  assert.doesNotMatch(text(), /leave this message out/)
  assert.match(text({ leftOutOfHistory: true }), /leave this message out/)
})
