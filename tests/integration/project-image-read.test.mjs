import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-project-image-'))
const project = path.join(root, 'project')
process.env.ADDOM_USER_DATA_PATH = path.join(root, 'profile')
fs.mkdirSync(project)
fs.mkdirSync(process.env.ADDOM_USER_DATA_PATH)
test.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }))

const { executeTool } = await import('../../src/main/tools/fs-tool-executor.mjs')
const { executeApprovedToolStep } = await import('../../src/main/chat/chat-stream-tool-execution.mjs')
const { buildToolResultMessage } = await import('../../src/main/api-clients/ai-provider.mjs')
const { prepareDispatchRequest, prepareProviderCallArgs, resolveProviderAdapter } = await import('../../src/main/api-clients/ai-provider-adapter-core.mjs')
const png = fs.readFileSync('assets/tray-icon.png')
fs.writeFileSync(path.join(project, 'sample.png'), png)
const read = (file, options) => executeTool(project, 'read_file', { path: file }, { supportsVision: true, ...options })

test('the Ollama probe carries a project image through the tool and dispatch adapters', async t => {
  t.mock.method(globalThis, 'fetch', async url => Response.json(String(url).endsWith('/api/show')
    ? { capabilities: ['completion', 'tools', 'vision'] } : { models: [] }))
  const providerId = 'ollama', model = 'fixture-local-vision'
  const adapter = resolveProviderAdapter(providerId)
  const caps = await adapter.resolveCapabilities({ modelId: model, forceRefresh: true })
  const input = { path: 'sample.png' }
  const step = await executeApprovedToolStep({
    tc: { name: 'read_file', id: 'read1' }, toolInput: input, projectFolder: project,
    providerId, model, supportsVision: caps.supportsVision,
    loop: { abortController: new AbortController(), fileRevisionContext: new Map() },
    helpers: { executeTool, isAbortError: () => false, resolveToolWriteArtifactMeta: async () => null },
  })
  assert.equal(step.isError, false, step.result)
  assert.deepEqual(step.toolResultMedia, { type: 'image', data: png.toString('base64'), mediaType: 'image/png' })
  const messages = [
    { role: 'assistant', content: [{ type: 'tool-call', toolName: 'read_file', toolCallId: 'read1', input }] },
    buildToolResultMessage('read1', 'read_file', step.result, false, { toolResultMedia: step.toolResultMedia }),
  ]
  const { resolvedAdapterProfile } = await prepareProviderCallArgs({ adapter, providerId, messages,
    options: { model, resolvedModelCapabilities: caps } })
  const prepared = adapter.normalizeMessages({ messages, modelId: model, adapterProfile: resolvedAdapterProfile })
  assert.deepEqual(prepared.map(row => row.role), ['assistant', 'tool', 'user'])
  assert.equal(prepared[2].content[1].data, png.toString('base64'))
  assert.ok(!JSON.stringify(prepared[1]).includes(png.toString('base64')))
  assert.deepEqual(prepareDispatchRequest({ providerId, model, messages }).messages, prepared)
  assert.equal(prepareDispatchRequest({ providerId, model: 'other-model', messages }).messages.length, 2)
  const textOnly = { ...caps, supportsVision: false }
  assert.equal(prepareDispatchRequest({ providerId, model, messages, resolvedModelCapabilities: textOnly }).messages.length, 2)
})

test('the text limit does not block a valid project image within the tool budget', async () => {
  const bytes = await sharp({ create: { width: 800, height: 600, channels: 3, background: 'white' } })
    .png({ compressionLevel: 0 }).toBuffer()
  assert.ok(bytes.length > 1_048_576)
  fs.writeFileSync(path.join(project, 'full-size.png'), bytes)
  const result = await read('full-size.png')
  assert.equal(result.toolResultMedia.data, bytes.toString('base64'))
})

test('all supported image formats preserve their bytes and grant no text edit revision', async () => {
  const fileRevisionContext = new Map()
  for (const ext of ['PNG', 'jpeg', 'jpg', 'webp', 'gif']) {
    const format = ext === 'jpg' ? 'jpeg' : ext.toLowerCase()
    const bytes = await sharp(png).toFormat(format).toBuffer()
    const file = 'photo.' + ext
    fs.writeFileSync(path.join(project, file), bytes)
    const result = await read(file, { fileRevisionContext })
    assert.deepEqual(result.toolResultMedia, { type: 'image', mediaType: 'image/' + format, data: bytes.toString('base64') })
  }
  assert.equal(fileRevisionContext.size, 0)
})

test('text-only, corrupt, oversize and protected image reads produce no media', async () => {
  const plain = await read('sample.png', { supportsVision: false })
  assert.match(plain.result, /model cannot view images/i)
  assert.equal(plain.toolResultMedia, undefined)
  assert.deepEqual(plain.executionFacts, [])
  fs.writeFileSync(path.join(project, 'bad.png'), png.subarray(0, 40))
  fs.writeFileSync(path.join(project, 'wrong.jpg'), png)
  for (const name of ['bad.png', 'wrong.jpg']) await assert.rejects(read(name), /invalid|corrupt|format/i)
  fs.writeFileSync(path.join(project, 'large.png'), Buffer.alloc(3_000_001))
  await assert.rejects(read('large.png'), { code: 'file_too_large' })
  const protectedFile = path.join(process.env.ADDOM_USER_DATA_PATH, 'sample.png')
  fs.writeFileSync(protectedFile, png)
  await assert.rejects(read(protectedFile, { fileSystemHostFullAccess: true }), { code: 'addom_data_protected' })
  fs.mkdirSync(path.join(project, 'sub'))
  fs.symlinkSync(path.join(project, 'sub'), path.join(project, 'link'), 'junction')
  fs.writeFileSync(path.join(project, 'sub', 'sample.png'), png)
  await assert.rejects(read('link/sample.png'), { code: 'symlink_refused' })
})

test('ranged or symbol read_file calls on project images still read the image instead of failing as binary text', async () => {
  const ranged = await executeTool(project, 'read_file', { path: 'sample.png', start_line: 1, end_line: 100 }, { supportsVision: true })
  assert.deepEqual(ranged.toolResultMedia, { type: 'image', data: png.toString('base64'), mediaType: 'image/png' })
  const bySymbol = await executeTool(project, 'read_file', { path: 'sample.png', symbol: 'Logo' }, { supportsVision: true })
  assert.deepEqual(bySymbol.toolResultMedia, { type: 'image', data: png.toString('base64'), mediaType: 'image/png' })
})

test('placeholder unknown modelCapabilities does not short-circuit cached vision lookup in resolveDispatchRoute', async t => {
  t.mock.method(globalThis, 'fetch', async url => Response.json(String(url).endsWith('/api/show')
    ? { capabilities: ['completion', 'tools', 'vision'] } : { models: [] }))
  const providerId = 'ollama', model = 'fixture-cached-vision-placeholder'
  const adapter = resolveProviderAdapter(providerId)
  await adapter.resolveCapabilities({ modelId: model, forceRefresh: true })
  const { resolveDispatchRoute } = await import('../../src/main/api-clients/provider-dispatch-preparation.mjs')
  const route = resolveDispatchRoute(providerId, model, null, {
    resolvedModelCapabilities: { supportsTools: null, source: 'unknown' },
  })
  assert.equal(route.adapterProfile.attachment.supportsVision, true)
})
