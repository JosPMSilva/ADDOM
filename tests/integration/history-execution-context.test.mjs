import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveProviderModelTransform } from '../../src/main/api-clients/provider-model-transform.mjs'
import { sanitizeHistoryMessageForModel } from '../../src/renderer/components/chat/chat-panel-attachment-utils.mjs'
import { executeSendMessage } from '../../src/renderer/components/chat/chat-panel-helpers.mjs'
import { resolveEffectiveTurnUserMessage } from '../../src/main/ipc-handlers/chat-stream-handler-helpers.mjs'
import { withHistoryExecutionContext } from '../../src/common/chat/history-execution-context.mjs'
import { trimHistoryToPromptBudget } from '../../src/main/chat/chat-stream-precall-budget.mjs'
import { bootstrapTurnHistory } from '../../src/main/chat/chat-turn-bootstrap.mjs'

const content = '  Authored reply.\r\n(Recorded actions for this previous turn; existing copied text stays.)  '
const context = 'Stopped previous turn. Recorded command: npm test (stopped, may have partly run).'
const history = [
  { role: 'user', content: 'Test the project.', addomHistory: { turnId: 'prior' } },
  { role: 'assistant', content, addomHistory: { turnId: 'prior', executionNote: context } },
  { role: 'user', content: 'What happened?', addomHistory: { turnId: 'current' } },
]

for (const providerId of ['openai', 'anthropic', 'deepseek', 'openrouter', 'gemini', 'moonshot', 'grok', 'groq', 'mistral', 'perplexity', 'ollama', 'lmstudio']) {
  test(`${providerId} receives history evidence outside assistant content`, () => {
    const transform = resolveProviderModelTransform({ providerId, modelId: 'fixture' })
    const normalized = transform.normalizeMessages({ messages: history })
    assert.equal(normalized.find(message => message.role === 'assistant').content, content)
    assert.equal(normalized.filter(message => message.role === 'assistant').length, 1)
    assert.ok(normalized.some(message => message.role === 'system' && message.content.includes(context)))
    assert.deepEqual(transform.normalizeMessages({ messages: normalized }), normalized)
    assert.equal(history[1].content, content)
  })
}

test('failed and stopped sanitizer preserves original reply bytes and carries owned annotations separately', () => {
  for (const status of ['done', 'cancelled', 'interrupted', 'error', 'failed']) {
    const message = { role: 'assistant', status, content, partialAssistantText: content }
    const normalized = sanitizeHistoryMessageForModel(message)
    assert.equal(normalized.content, content)
    if (status !== 'done') assert.ok(normalized.addomHistory.contextNotes.length)
  }
})

test('failed empty replies and generated-image records are context, never fabricated assistant speech', () => {
  const failed = sanitizeHistoryMessageForModel({ role: 'assistant', status: 'error', content: 'Error: provider unavailable.' })
  assert.equal(failed.content, '')
  assert.match(failed.addomHistory.contextNotes.join('\n'), /failed before replying/)
  const image = sanitizeHistoryMessageForModel({ role: 'assistant', status: 'done', content,
    generatedArtifacts: [{ kind: 'image', path: 'output/example.png', fileName: 'example.png' }] })
  assert.equal(image.content, content)
  assert.match(image.addomHistory.contextNotes.join('\n'), /example\.png/)
})

test('renderer and request preparation preserve authored history and materialize annotations exactly once', () => {
  let request
  executeSendMessage({ rawContent: 'Explain the results.', selectedProvider: 'deepseek', activeThreadId: 'thread',
    getChatState: () => ({ messages: [
      { role: 'assistant', content: 'Application error card', partialAssistantText: content, status: 'failed', streamMeta: { turnId: 'failed' } },
      { role: 'assistant', content: '', status: 'done', streamMeta: { turnId: 'image' },
        generatedArtifacts: [{ kind: 'image', fileName: 'example.png' }] },
    ] }),
    chatStream: (_provider, _model, messages) => { request = messages },
  })
  assert.equal(request[0].content, content)
  assert.match(request[0].addomHistory.contextNotes.join('\n'), /interrupted/)
  assert.match(request[1].addomHistory.contextNotes.join('\n'), /example\.png/)
  const prepared = resolveEffectiveTurnUserMessage({ messages: request })
  assert.equal(prepared.userMessage, 'Explain the results.')
  assert.deepEqual(prepared.sourceHistoryMessages.filter(message => message.role === 'assistant').map(message => message.content), [content])
  assert.equal(prepared.sourceHistoryMessages.filter(message => message.role === 'system').length, 2)
  const normalized = resolveProviderModelTransform({ providerId: 'deepseek', modelId: 'fixture' }).normalizeMessages({ messages: prepared.sourceHistoryMessages })
  assert.deepEqual(normalized, prepared.sourceHistoryMessages)
})

test('budget trimming removes historical execution evidence together with its message', () => {
  const source = [{ role: 'system', content: 'Actual instructions' }, ...Array.from({ length: 5 }, (_, index) => ({
    role: 'assistant', content: 'old answer', addomHistory: { turnId: `old-${index}`, executionNote: 'x'.repeat(200) },
  })), { role: 'user', content: 'Current request', addomHistory: { turnId: 'current' } }]
  const estimateHistoryTokens = rows => rows.reduce((total, row) => total + Math.ceil(row.content.length / 4), 0)
  const trimmed = trimHistoryToPromptBudget(withHistoryExecutionContext(source), { activeTurnId: 'current', effectivePromptBudgetTokens: 100, estimateHistoryTokens })
  assert.ok(estimateHistoryTokens(trimmed.history) <= 100)
  assert.deepEqual(trimmed.history, [source[0], source.at(-1)])
})

test('history beginning with an empty failed reply cannot make its note the base instructions', async () => {
  const rows = withHistoryExecutionContext([
    { role: 'assistant', content: '', addomHistory: { turnId: 'old', executionNote: context } },
    { role: 'user', content: 'Current request' },
  ])
  const history = await bootstrapTurnHistory({ history: rows, modeSystemPrompt: 'You are ADDOM, real instructions.' })
  assert.equal(history[0].addomHistory?.contextKind, undefined)
  assert.match(history[0].content, /^You are ADDOM/)
  assert.equal(history[1].addomHistory.contextKind, 'execution_evidence')
  assert.ok(history[1].content.includes(context))
})
