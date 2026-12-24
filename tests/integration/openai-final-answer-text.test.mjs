import test from 'node:test'
import assert from 'node:assert/strict'
import { createOpenAIRawStreamMetaCollector } from '../../src/main/api-clients/ai-provider-openai-runtime.mjs'
import { createOpenAIResponsesWebSocketResponseState } from '../../src/main/api-clients/experimental/openai-websocket/openai-websocket-response-state.mjs'
import { buildOpenAIBackgroundResponsePayload } from '../../src/main/api-clients/openai-background-runtime.mjs'

const message = (phase, text) => ({ type: 'message', id: `msg_${phase}`, role: 'assistant', phase, content: [{ type: 'output_text', text }] })
const progress = message('commentary', 'I will check the catalogue.')
const final = message('final_answer', '## Result\n\nM45')
const joined = 'I will check the catalogue.## Result\n\nM45'

test('a streamed answer leaves out the progress message sent in the same response', () => {
  const collector = createOpenAIRawStreamMetaCollector()
  for (const item of [progress, final]) collector.handleRawChunk({ type: 'response.output_item.done', item })
  assert.equal(collector.stripNonAnswerText(joined), '## Result\n\nM45')
})

test('text without a final answer message stays as it is', () => {
  const collector = createOpenAIRawStreamMetaCollector()
  collector.handleRawChunk({ type: 'response.output_item.done', item: progress })
  assert.equal(collector.stripNonAnswerText('I will check the catalogue.'), 'I will check the catalogue.')
})

test('a WebSocket answer leaves out the progress message sent in the same response', () => {
  const state = createOpenAIResponsesWebSocketResponseState({ modelId: 'gpt-6-luna' })
  for (const item of [progress, final]) {
    state.handleEvent({ type: 'response.output_text.delta', item_id: item.id, delta: item.content[0].text })
    state.handleEvent({ type: 'response.output_item.done', item })
  }
  state.handleEvent({ type: 'response.completed', response: { id: 'r1', status: 'completed', output: [progress, final] } })
  assert.equal(state.buildResult().text, '## Result\n\nM45')
})

test('a background answer leaves out the progress message sent in the same response', () => {
  const payload = buildOpenAIBackgroundResponsePayload({ id: 'r1', status: 'completed', output_text: joined, output: [progress, final] })
  assert.equal(payload.text, '## Result\n\nM45')
})
