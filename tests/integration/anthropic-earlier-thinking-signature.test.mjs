// An earlier turn's thinking is kept when it carries an Anthropic signature, wherever the SDK put it:
// an empty providerOptions.anthropic must not hide a signature in providerMetadata.
import test from 'node:test'
import assert from 'node:assert/strict'
import { dropAnthropicEarlierTurnReasoning } from '../../src/main/api-clients/anthropic-prompt-cache.mjs'

const reasoning = extra => ({ type: 'reasoning', text: 'Plan.', ...extra })
const history = part => [{ role: 'user', content: 'First.' }, { role: 'assistant', content: [part, { type: 'text', text: 'Done.' }] },
  { role: 'user', content: 'Second.' }]
const keeps = part => dropAnthropicEarlierTurnReasoning(history(part))[1].content.some(row => row.type === 'reasoning')

test('signed thinking is kept when the signature sits in providerMetadata under an empty providerOptions entry', () => {
  assert.equal(keeps(reasoning({ providerOptions: { anthropic: {} }, providerMetadata: { anthropic: { signature: 'sig' } } })), true)
  assert.equal(keeps(reasoning({ providerOptions: { anthropic: {} }, providerMetadata: { anthropic: { redactedData: 'enc' } } })), true)
})

test('unsigned thinking from an earlier turn is still dropped', () => {
  assert.equal(keeps(reasoning({ providerOptions: { anthropic: {} } })), false)
  assert.equal(keeps(reasoning({})), false)
})
