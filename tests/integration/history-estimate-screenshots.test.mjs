import test from 'node:test'
import assert from 'node:assert/strict'
import { estimateHistoryTokens } from '../../src/main/chat/context-compaction.mjs'
import { buildToolResultMessage } from '../../src/main/api-clients/ai-provider.mjs'

const screenshot = (toolCallId) => buildToolResultMessage(toolCallId, 'browser_action', 'Screenshot captured.', false, {
  toolResultMedia: { type: 'image', data: 'A'.repeat(600_000), mediaType: 'image/jpeg' },
})

test('a screenshot is estimated as an image, not by the length of its encoded data', () => {
  const tokens = estimateHistoryTokens([screenshot('call_1')])
  assert.ok(tokens > 500, `an image still costs something (${tokens})`)
  assert.ok(tokens < 4_000, `one screenshot is estimated at ${tokens} tokens`)
})

test('twenty screenshots stay far below a 150k-token budget', () => {
  const history = [
    { role: 'user', content: 'verify the import screen in the browser' },
    ...Array.from({ length: 20 }, (_, index) => screenshot(`call_${index}`)),
  ]
  assert.ok(estimateHistoryTokens(history) < 60_000)
})

test('text tool results are still counted in full', () => {
  const text = buildToolResultMessage('call_t', 'read_file', 'word '.repeat(40_000), false)
  assert.ok(estimateHistoryTokens([text]) > 30_000)
})
