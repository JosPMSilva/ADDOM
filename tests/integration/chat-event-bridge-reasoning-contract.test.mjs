import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

function readRepoSource(relativePath) {
  return fs.readFileSync(
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', relativePath),
    'utf8',
  )
}

const bridgeSource = readRepoSource('src/renderer/components/ChatEventBridge.jsx')

test('token usage metadata is not synthesized into a visible reasoning item', () => {
  assert.doesNotMatch(bridgeSource, /reasoning tokens:/i)
  assert.doesNotMatch(bridgeSource, /shouldRouteReasoningDetailToLiveExecution/)
})

test('text-backed reasoning summaries stay on the persisted reasoning activity path', () => {
  assert.doesNotMatch(
    bridgeSource,
    /if \(String\(reasoningDetail \|\| ''\)\.trim\(\)\) \{\s*useChatStore\.getState\(\)\.pushToolActivity\?\.\(reasoningActivity\)\s*\}/,
  )
})

test('reasoning done delivers only the round\'s own thought to the store', () => {
  const handler = bridgeSource.match(/const unReasoningDone = safeSub\([\s\S]*?\}, 'onReasoningDone'\)/)?.[0] || ''
  assert.ok(handler)
  assert.doesNotMatch(handler, /\bfull\b/)
  assert.match(handler, /finalizeReasoning\(\s*id,\s*currentText,/)
})

test('execution commentary forwards the provider round as stable message identity', () => {
  assert.match(bridgeSource, /const appendExecutionStreamCommentary = \(\{[\s\S]*?round,[\s\S]*?\} = \{\}\) => \{/)
  assert.match(bridgeSource, /appendExecutionCommentary\?\.\(\{[\s\S]*?round,[\s\S]*?streamMeta:/)
})

test('terminal error and cancellation paths finalize live reasoning after flushing buffered chunks', () => {
  assert.match(
    bridgeSource,
    /const unError =[\s\S]*?flushBufferedAllForMessage\(id, 'error'\)\s*useChatStore\.getState\(\)\.markReasoningDone\(\s*id,\s*targetThreadId \? \{ threadId: targetThreadId \} : undefined,\s*\)/,
  )
  assert.match(
    bridgeSource,
    /const unCancelled =[\s\S]*?flushBufferedAllForMessage\(id, 'cancelled'\)\s*useChatStore\.getState\(\)\.markReasoningDone\(\s*id,\s*targetThreadId \? \{ threadId: targetThreadId \} : undefined,\s*\)/,
  )
})
