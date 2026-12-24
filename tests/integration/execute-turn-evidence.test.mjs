import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { finalizeProviderModelRound } from '../../src/main/chat/chat-stream-model-step.mjs'
import { finalizeRoundWithoutTools } from '../../src/main/chat/chat-turn-events.mjs'
import { mapTimelineFromPersistedEvents } from '../../src/renderer/store/chat/timeline-hydration.mjs'
import { toToolEventInput } from '../../src/main/chat/tool-event-mapper.mjs'
import { validateToolInput } from '../../src/main/tools/tool-input-validator.mjs'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'
after(closeViteSsrLoader)

test('fetch and read event inputs retain their target for live and stored labels', () => {
  assert.deepEqual(toToolEventInput('fetch_page', { url: 'https://example.com/docs' }), { url: 'https://example.com/docs' })
  assert.deepEqual(toToolEventInput('read_file', { path: 'README.md' }), { path: 'README.md' })
  assert.deepEqual(toToolEventInput('rename_file', { old_path: 'old.js', new_path: 'new.js' }), { old_path: 'old.js', new_path: 'new.js' })
  assert.deepEqual(toToolEventInput('delete_file', { path: 'assets/hero.png' }), { path: 'assets/hero.png' })
})

test('browser and recorded-source event inputs keep the arguments that tell repeated calls apart', () => {
  // As the model sends them: every schema field present, unused ones null.
  assert.deepEqual(toToolEventInput('browser_action', { action: 'open_file', url: null, tab: 1, selector: null, path: 'index.html',
    query: null, mode: null, limit: null, include_hidden: null }), { action: 'open_file', path: 'index.html', tab: 1 })
  assert.deepEqual(toToolEventInput('browser_action', { action: 'find', query: 'Order now', limit: 5, mode: 'Text' }),
    { action: 'find', query_preview: 'Order now', mode: 'text', limit: 5 })
  assert.deepEqual(toToolEventInput('read_source', { source_id: 'chat_event:13320', offset: 4000, max_chars: 4000, query: null }),
    { source_id: 'chat_event:13320', offset: 4000, max_chars: 4000 })
})

test('patch event inputs persist bounded target paths without patch content', () => {
  const patch = [
    '*** Begin Patch',
    '  *** Update File: src/one.mjs',
    '  *** Move to: src/four.mjs',
    '  *** Add File: src/two.mjs',
    '  *** Delete File: src/three.mjs',
    '@@ -1 +1 @@',
    '-PRIVATE_PATCH_BODY',
    '+*** Update File: src/not-a-target.mjs',
    '*** End Patch',
  ].join('\n')
  for (const toolName of ['apply_patch', 'workspace_apply_patch']) {
    const mapped = toToolEventInput(toolName, { patch })
    assert.deepEqual(mapped, {
      targetPaths: ['src/one.mjs', 'src/four.mjs', 'src/two.mjs', 'src/three.mjs'],
      targetOperations: [
        { operation: 'move', from: 'src/one.mjs', to: 'src/four.mjs' },
        { operation: 'create', path: 'src/two.mjs' },
        { operation: 'delete', path: 'src/three.mjs' },
      ],
      targetPathsTruncated: false,
    })
    assert.doesNotMatch(JSON.stringify(mapped), /PRIVATE_PATCH_BODY|not-a-target|replacement/)
  }

  const manyPaths = Array.from({ length: 35 }, (_, index) => `*** Update File: src/${index}.mjs`).join('\n')
  const bounded = toToolEventInput('apply_patch', { patch: manyPaths })
  assert.equal(bounded.targetPaths.length, 30)
  assert.equal(bounded.targetPathsTruncated, true)
  assert.equal(bounded.targetOperations.length, 30)
})

test('run_command accepts an explanatory reason while rejecting unknown fields', () => {
  assert.equal(validateToolInput('run_command', { command: 'npm test', reason: 'Check the change' }).success, true)
  assert.equal(validateToolInput('run_command', { command: 'npm test', unsupportedFlag: true }).success, false)
})

function finish(text, options = {}) {
  let completed = false, failure
  const result = finalizeProviderModelRound({
    streamResult: { text, toolCalls: [], usage: {}, reasoning: '', stopReason: 'stop' },
    rollingUsage: { inputTokens: 0, outputTokens: 0, totalTokens: 0, reasoningTokens: 0 },
    errorDiagnostics: { mode: 'execute', guardrailFailures: [] }, loop: {}, mode: 'execute',
    activeThreadId: 'thread', activeTurnId: 'turn', turnToolResults: [],
    finalizeRoundWithoutTools: () => { completed = true },
    commitFailureTurn: (value) => { failure = value }, ...options,
  })
  return { result, completed, failure }
}

test('provider prose is preserved while execution status follows tool outcomes', () => {
  for (const text of ['Done. Commit 7a09bc2. 27 passing tests.', 'I updated README.', 'All tests passed.', 'Os testes passaram.']) {
    for (const turnToolResults of [[], [{ toolName: 'read_file', decision: 'approved', isError: false }],
      [{ toolName: 'run_command', decision: 'approved', isError: true }]]) {
      const outcome = finish(text, { turnToolResults })
      assert.equal(outcome.completed, true)
      assert.equal(outcome.failure, undefined)
    }
  }
})

test('denial is not execution, but a failed executed command is still an action', () => {
  for (const [turnToolResults, noActionsRan] of [
    [[], true],
    [[{ toolName: 'run_command', decision: 'denied', isError: true }], true],
    [[{ toolName: 'run_command', decision: 'approved', toolExecutionPath: 'pre_execution' }], true],
    [[{ toolName: 'run_command', decision: 'approved', toolExecutionPath: 'approval' }], true],
    [[{ toolName: 'run_command', decision: 'approved', isError: true }], false],
    [[{ toolName: 'read_file', decision: 'approved', isError: false }], false],
  ]) {
    const states = []
    finalizeRoundWithoutTools({ mode: 'execute', threadId: 'thread', turnId: 'turn', assistantText: 'I ran it. Result: denied.',
      turnToolResults, sendTurnState: (_state, meta) => states.push(meta),
    })
    assert.equal(states.at(-1).noActionsRan, noActionsRan)
  }
})

test('a tool-free Execute reply records and displays No actions were run after reload', async () => {
  const events = []
  finalizeRoundWithoutTools({ mode: 'execute', threadId: 'thread', turnId: 'turn', assistantText: 'Here is an explanation.',
    persistTimelineEvent: (kind, value) => events.push({ eventId: events.length + 1, kind, turnId: 'turn', ...value }),
    sendTurnState: (_state, meta) => events.push({ eventId: events.length + 1, kind: 'turn_completed', turnId: 'turn', meta }),
  })
  assert.equal(events.find((event) => event.kind === 'turn_completed').meta.noActionsRan, true)
  const { default: Block } = await ssrLoadRendererModule('/components/chat/LiveExecutionStreamBlock.jsx')
  const state = mapTimelineFromPersistedEvents(events)
  const html = renderToStaticMarkup(React.createElement(Block, { turn: state.liveExecution.turnsById.turn }))
  assert.match(html, /No actions were run/)
  assert.match(html, /data-quiet="true"/)
  assert.doesNotMatch(html.slice(0, html.indexOf('data-ui="live-execution-header-shell"')), /bg-surface-panel-alt/)
})

test('provider raw errors are disclosed under details beneath a readable summary', async () => {
  const { MessageBubble } = await ssrLoadRendererModule('/components/chat/MessageBubble.jsx')
  const raw = 'messages.0.content.0: unexpected tool_use_id found in tool_result blocks'
  const html = renderToStaticMarkup(React.createElement(MessageBubble, { message: {
    id: 'failed', role: 'assistant', status: 'error', content: raw,
  } }))
  assert.match(html, /The model could not finish this turn/)
  assert.match(html, /<button [^>]*data-ui="turn-notice-details-toggle"[^>]*aria-expanded="false"/)
  assert.ok(html.indexOf(raw) > html.indexOf('data-ui="turn-error-details"'))
  assert.equal(html.split(raw).length, 2)
})

test('legacy rejected-claim failures retain their original reload behavior', async () => {
  const { default: store } = await ssrLoadRendererModule('/store/useChatStore.js')
  const threadId = 'unverified-claim'
  store.getState().setActiveThread(threadId, { clear: true })
  const id = store.getState().addAssistantPlaceholder({ threadId })
  store.getState().markStreamStarted(id, { threadId, turnId: 'turn' })
  store.getState().appendChunk(id, 'Done. Commit 7a09bc2. 27 passing tests.', { threadId })
  store.getState().markError(id, 'The claimed actions could not be verified.', {
    threadId, failureReason: 'unsupported_execution_claim', partialAssistantText: 'Done. Commit 7a09bc2. 27 passing tests.',
  })
  const message = store.getState().messages.find(value => value.id === id)
  assert.equal(message.partialAssistantText, '')
  assert.doesNotMatch(message.content, /7a09bc2/)
})

test('native account actions prevent a false no-actions completion label', () => {
  const outcome = finish('Done. Commit 7a09bc2.', {
    streamResult: { text: 'Done. Commit 7a09bc2.', toolCalls: [], usage: {}, reasoning: '', nativeActionsRan: true },
  })
  assert.equal(outcome.completed, true)
  const states = []
  finalizeRoundWithoutTools({ mode: 'execute', threadId: 'thread', turnId: 'turn', assistantText: 'Done.',
    loop: { nativeActionsRan: true }, sendTurnState: (_state, meta) => states.push(meta),
  })
  assert.equal(states.at(-1).noActionsRan, false)
})

test('denied and blocked tool attempts preserve the provider final independently of wording or locale', () => {
  for (const turnToolResults of [
    [{ toolName: 'run_command', decision: 'denied', isError: true, toolExecutionPath: 'approval' }],
    [{ toolName: 'run_command', decision: 'denied', isError: true, toolExecutionPath: 'pre_execution' }],
  ]) for (const text of [
    'I ran the command exactly once, unchanged. Result: denied.',
    'Ran it exactly once. Result: denied.',
    'Tentei executar o comando uma vez. Resultado: negado.',
    'I verified that approval was denied. No command executed.',
  ]) {
    const outcome = finish(text, { turnToolResults })
    assert.equal(outcome.completed, true, text)
    assert.equal(outcome.failure, undefined, text)
  }
})

test('declined and blocked calls are counted from outcomes, and only when nothing ran', () => {
  const summarize = (turnToolResults, context = {}) => {
    const states = []
    finalizeRoundWithoutTools({ mode: 'execute', threadId: 'thread', turnId: 'turn', assistantText: 'Removed it successfully.',
      turnToolResults, sendTurnState: (_state, meta) => states.push(meta), ...context,
    })
    return states.at(-1).declinedActions
  }
  assert.deepEqual(summarize([{ toolName: 'run_command', decision: 'denied', denyReason: 'user_denied' }]), { declined: 1, blocked: 0 })
  assert.deepEqual(summarize([{ toolName: 'run_command', decision: 'denied', denyReason: 'timeout' }]), { declined: 1, blocked: 0 })
  assert.deepEqual(summarize([{ toolName: 'run_command', decision: 'denied', denyReason: 'policy_denied' }]), { declined: 0, blocked: 1 })
  assert.deepEqual(summarize([{ toolName: 'run_command', decision: 'approved', toolExecutionPath: 'pre_execution' }]), { declined: 0, blocked: 1 })
  assert.deepEqual(summarize([
    { toolName: 'run_command', decision: 'denied', denyReason: 'user_denied' },
    { toolName: 'write_file', decision: 'denied', denyReason: 'policy_denied' },
  ]), { declined: 1, blocked: 1 })
  const invalidInput = { toolName: 'terminal_session_list', decision: 'approved', toolExecutionPath: 'pre_execution', failureStage: 'input_validation' }
  assert.deepEqual(summarize([invalidInput]), { declined: 0, blocked: 0, invalid: 1 })
  assert.deepEqual(summarize([invalidInput, { toolName: 'run_command', decision: 'approved', toolExecutionPath: 'pre_execution' }]),
    { declined: 0, blocked: 1, invalid: 1 })
  assert.equal(summarize([]), undefined)
  const denied = [{ toolName: 'run_command', decision: 'denied', denyReason: 'user_denied' }]
  for (const mode of ['plan', 'thinking']) assert.equal(summarize(denied, { mode }), undefined)
  assert.equal(summarize(denied, { loop: { nativeActionsRan: true } }), undefined)
  assert.equal(summarize([
    { toolName: 'run_command', decision: 'denied', denyReason: 'user_denied' },
    { toolName: 'read_file', decision: 'approved', isError: false },
  ]), undefined)
})

test('a reply after a declined call shows ADDOM’s no-action line, also after reload', async () => {
  const { MessageBubble } = await ssrLoadRendererModule('/components/chat/MessageBubble.jsx')
  const render = (message) => renderToStaticMarkup(React.createElement(MessageBubble, { message }))
  const hydrated = (turnToolResults) => {
    const events = []
    finalizeRoundWithoutTools({ mode: 'execute', threadId: 'thread', turnId: 'turn', assistantText: 'Removed it successfully.',
      turnToolResults,
      persistTimelineEvent: (kind, value) => events.push({ eventId: events.length + 1, kind, turnId: 'turn', ...value }),
    })
    return mapTimelineFromPersistedEvents(events).messages.find((message) => message.role === 'assistant')
  }
  const declined = render(hydrated([{ toolName: 'run_command', decision: 'denied', denyReason: 'user_denied' }]))
  assert.match(declined, /Removed it successfully\./)
  assert.match(declined, /data-ui="turn-no-action-notice"[^>]*>No action ran in this turn\. You did not approve\./)
  assert.match(render(hydrated([{ toolName: 'run_command', decision: 'denied', denyReason: 'policy_denied' }])), /ADDOM blocked the requested actions\./)
  for (const turnToolResults of [[], [{ toolName: 'read_file', decision: 'approved', isError: false }]]) {
    assert.doesNotMatch(render(hydrated(turnToolResults)), /turn-no-action-notice/)
  }
  // A live reply carries the same counts from the done payload.
  assert.match(render({ id: 'live', role: 'assistant', status: 'done', content: 'Done.', declinedActions: { declined: 1, blocked: 2 } }),
    /You did not approve some actions; ADDOM blocked the rest\./)
  assert.doesNotMatch(render({ id: 'live', role: 'assistant', status: 'streaming', content: 'Do', declinedActions: { declined: 1, blocked: 0 } }),
    /turn-no-action-notice/)
})

test('an expired approval and invalid input are described without inventing a user denial or a safety violation', async () => {
  const { MessageBubble } = await ssrLoadRendererModule('/components/chat/MessageBubble.jsx')
  for (const [toolResults, expected] of [
    [[{ decision: 'denied', denyReason: 'timeout', toolExecutionPath: 'approval' }], /You did not approve\./],
    [[{ decision: 'approved', toolExecutionPath: 'pre_execution', isError: true }], /ADDOM blocked the requested actions\./],
    // Arguments that failed the tool's schema were not blocked by a rule.
    [[{ decision: 'approved', toolExecutionPath: 'pre_execution', isError: true, failureStage: 'input_validation', failureReasonCode: 'schema_rejected' }],
      /No action ran in this turn\. The requested actions had invalid arguments\./],
  ]) {
    const events = []
    finalizeRoundWithoutTools({ mode: 'execute', threadId: 'thread', turnId: 'turn', assistantText: 'Done.',
      turnToolResults: toolResults,
      persistTimelineEvent: (kind, value) => events.push({ eventId: events.length + 1, kind, turnId: 'turn', ...value }),
    })
    const message = mapTimelineFromPersistedEvents(events).messages.find(row => row.role === 'assistant')
    const html = renderToStaticMarkup(React.createElement(MessageBubble, { message }))
    assert.match(html, expected)
    assert.doesNotMatch(html, /You declined|safety rules/)
  }
})
