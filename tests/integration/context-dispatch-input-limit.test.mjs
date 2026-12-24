import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-dispatch-input-limit-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { countContextEnvelope } = await import('../../src/main/chat/continuity/context-assembly.mjs')
const { resolveModelCapabilities, __resetDynamicModelCache } = await import('../../src/main/api-clients/ai-provider.mjs')
const { providerDispatchInputLimit } = await import('../../src/main/api-clients/provider-dispatch-context.mjs')
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })
test.afterEach(() => { __resetDynamicModelCache() })

test('the assembled envelope counts image cost rather than base64 transport bytes', () => {
  const rows = [{ role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'shot', toolName: 'browser_action', input: { action: 'screenshot' } }] },
    { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'shot', toolName: 'browser_action',
      output: { type: 'content', value: [{ type: 'media', data: 'a'.repeat(600000), mediaType: 'image/png' }] } }] }]
  assert.ok(countContextEnvelope(rows) < 5000)
  assert.equal(rows[1].content[0].output.value[0].data.length, 600000)
})

test('Ollama dispatch uses known configured num_ctx, overriding an advertised or stale window', async () => {
  const previousFetch = globalThis.fetch
  globalThis.fetch = async url => {
    assert.match(String(url), /^http:\/\/localhost:11434\/(api\/show|api\/ps)$/)
    return new Response(JSON.stringify(String(url).endsWith('/show')
      ? { capabilities: ['completion', 'tools'], parameters: { num_ctx: 4096 } } : { models: [] }), { status: 200 })
  }
  try {
    const capabilities = await resolveModelCapabilities('ollama', '', 'synthetic', { forceRefresh: true })
    assert.equal(capabilities.contextWindowTokens, 4096)
    assert.equal(providerDispatchInputLimit('ollama', { model: 'synthetic', maxOutputTokens: 512,
      resolvedModelCapabilities: { contextWindowTokens: 131072 } }), 3584)
  } finally { globalThis.fetch = previousFetch }
})
