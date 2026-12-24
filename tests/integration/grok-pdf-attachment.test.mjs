import '../helpers/network-guard.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'

import { createSharedStreamWithTools, resolveProviderAdapter } from '../../src/main/api-clients/ai-provider-adapter-core.mjs'
import { resolveProviderModelAdapter } from '../../src/common/api-clients/provider-model-adapters.mjs'
import {
  supportsNativeFileAttachmentForSelection, supportsNativeFileMediaTypeForProvider,
} from '../../src/common/attachments/attachment-support-policy.mjs'

const PDF_PART = { type: 'file', mediaType: 'application/pdf', data: Buffer.from('%PDF-1.4\n').toString('base64'), filename: 'brief.pdf' }
const stop = () => Response.json({ error: { message: 'Local wire capture complete', type: 'invalid_request_error' } }, { status: 400 })

// xAI Responses takes non-image files only as a URL or an xAI Files reference; ADDOM holds local bytes.
test('a local PDF on a Grok route is named in text instead of failing the request', async () => {
  for (const model of ['grok-4.3']) {
    // The model reads PDFs; this route cannot carry local bytes, so selection and dispatch say no.
    assert.equal(resolveProviderModelAdapter('grok', model).attachment.supportsPdf, true, model)
    const manifest = { attachment: { supportsPdf: true } }
    assert.equal(supportsNativeFileAttachmentForSelection({ providerId: 'openai', modelManifest: manifest }), true)
    assert.equal(supportsNativeFileAttachmentForSelection({ providerId: 'grok', modelManifest: manifest }), false)
    assert.equal(supportsNativeFileMediaTypeForProvider({ providerId: 'grok', modelAttachmentSupport: { supportsPdf: true },
      mediaType: 'application/pdf', fileName: 'brief.pdf' }), false)
    const previousFetch = globalThis.fetch
    let body
    globalThis.fetch = async (_url, init) => { body = JSON.parse(init.body); return stop() }
    try {
      await createSharedStreamWithTools({ adapter: resolveProviderAdapter('grok'), providerId: 'grok', apiKey: 'local-capture-only',
        messages: [{ role: 'user', content: [{ type: 'text', text: 'Read this PDF' }, PDF_PART] }],
        options: { model, streamTimeoutMs: 5000 } }).catch(() => {})
    } finally { globalThis.fetch = previousFetch }
    assert.ok(body, `${model}: the request reached the transport`)
    const wire = JSON.stringify(body)
    assert.equal(wire.includes(PDF_PART.data), false, model)
    assert.match(wire, /brief\.pdf/, model)
  }
})
