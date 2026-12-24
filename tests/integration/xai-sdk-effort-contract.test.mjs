import test from 'node:test'
import assert from 'node:assert/strict'
import { createXai } from '@ai-sdk/xai'

// Grok runs on xAI Responses. This pins what the installed serializer sends for
// the options ADDOM sets: the effort vocabulary, store off and encrypted reasoning.
test('installed xAI Responses serializer carries the effort vocabulary, store off and encrypted reasoning', async () => {
  const previousFetch = globalThis.fetch
  const requests = []
  globalThis.fetch = async (url, init) => {
    requests.push({ url: String(url), body: JSON.parse(init.body) })
    return Response.json({ error: { message: 'synthetic stop' } }, { status: 400 })
  }
  const sdk = createXai({ apiKey: 'synthetic' })
  const prompt = [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }]
  const send = async (id, xai) => {
    await sdk(id).doGenerate({ prompt, providerOptions: { xai } }).catch(() => {})
    return requests.at(-1)
  }
  try {
    for (const id of ['grok-4.6', 'grok-4.7']) {
      assert.equal(sdk(id).constructor, sdk.responses(id).constructor, 'the default model is the Responses model')
      for (const effort of ['none', 'low', 'medium', 'high', 'xhigh']) {
        const { url, body } = await send(id, { reasoningEffort: effort, store: false })
        assert.match(url, /\/responses$/)
        assert.deepEqual(body.reasoning, { effort })
        assert.equal(body.store, false)
        assert.deepEqual(body.include, ['reasoning.encrypted_content'])
        assert.equal('reasoning_effort' in body, false)
      }
      const unchecked = await send(id, { reasoning_effort: 'xhigh', store: false })
      assert.equal('reasoning_effort' in unchecked.body, false, 'an unchecked spelling is dropped, not forwarded')
      assert.equal('reasoning' in unchecked.body, false)
      const stored = await send(id, { reasoningEffort: 'low' })
      assert.equal('store' in stored.body, false, 'the SDK sends store only when it is off')
      assert.equal('include' in stored.body, false)
    }
  } finally { globalThis.fetch = previousFetch }
})

test('installed xAI Responses serializer replays encrypted reasoning and sends tool-result images as input images', async () => {
  const previousFetch = globalThis.fetch
  let body = null
  globalThis.fetch = async (_url, init) => {
    body = JSON.parse(init.body)
    return Response.json({ error: { message: 'synthetic stop' } }, { status: 400 })
  }
  const prompt = [
    { role: 'user', content: [{ type: 'text', text: 'Look.' }] },
    { role: 'assistant', content: [
      { type: 'reasoning', text: 'Summary.', providerOptions: { xai: { itemId: 'rs_fixture', reasoningEncryptedContent: 'ENCRYPTED' } } },
      { type: 'tool-call', toolCallId: 'call_1', toolName: 'screenshot', input: {} },
    ] },
    { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'call_1', toolName: 'screenshot', output: { type: 'content', value: [
      { type: 'text', text: 'Captured.' },
      { type: 'file', mediaType: 'image/png', data: { type: 'data', data: 'SU1BR0U=' } },
    ] } }] },
  ]
  try {
    await createXai({ apiKey: 'synthetic' })('grok-4.6').doGenerate({ prompt, providerOptions: { xai: { store: false } } }).catch(() => {})
    assert.deepEqual(body.input.filter(item => item.type === 'reasoning'), [
      { type: 'reasoning', id: 'rs_fixture', summary: [{ type: 'summary_text', text: 'Summary.' }], status: 'completed', encrypted_content: 'ENCRYPTED' },
    ])
    const output = body.input.find(item => item.type === 'function_call_output')
    assert.equal(output.call_id, 'call_1')
    assert.deepEqual(output.output, [
      { type: 'input_text', text: 'Captured.' },
      { type: 'input_image', image_url: 'data:image/png;base64,SU1BR0U=' },
    ])
  } finally { globalThis.fetch = previousFetch }
})
