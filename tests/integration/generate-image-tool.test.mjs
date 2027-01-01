import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { EDIT_IMAGE_MODEL, GENERATE_IMAGE_MODEL, generateImage, generatedImageAttachmentIds } from '../../src/main/tools/generate-image-tool.mjs'
import { toAISDKTools } from '../../src/main/tools/tool-definitions.mjs'
import { stageTurnFileArtifacts } from '../../src/main/chat/turn-file-artifacts.mjs'
import { hasProviderGeneratedArtifacts } from '../../src/main/chat/generated-artifact-contract.mjs'
import {
  clearApprovalTurnGrants, recordApprovalGrant, resolveApprovalGrantOptions, resolveApprovalGrantSource,
} from '../../src/main/chat/approval-grants.mjs'
import { resolveToolApprovalPromptDecision } from '../../src/main/chat/tool-approval-rules.mjs'
import { resolveModeCapability } from '../../src/main/chat/turn-mode.mjs'

// A complete 1x1 PNG, so the decoder accepts it as an image.
const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
let projectRoot = ''

before(() => { projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-generate-image-')) })
after(() => fs.rmSync(projectRoot, { recursive: true, force: true }))

function harness({ key = 'sk-test', format = 'webp', response = null } = {}) {
  const requests = []
  const staged = []
  return {
    requests,
    staged,
    deps: {
      getKey: (providerId) => (providerId === 'openai' ? key : ''),
      readSettings: () => ({ providerRuntimeSettings: { openai: { imageGenerationOutputFormat: format, imageGenerationQuality: 'low' } } }),
      resolveProjectId: () => 'project-1',
      fetchImpl: async (url, init) => {
        requests.push({ url, headers: init.headers, body: JSON.parse(init.body) })
        return response || new Response(JSON.stringify({ data: [{ b64_json: PNG_BASE64 }] }), { status: 200 })
      },
      readAttachment: async (attachmentId, scope) => (attachmentId === 'att_src'
        ? { ok: true, mediaType: 'image/png', base64: PNG_BASE64, scope }
        : attachmentId === 'att_pdf' ? { ok: true, mediaType: 'application/pdf', base64: 'JVBERi0=' } : { ok: false, error: 'attachment_not_found' }),
      stageBytes: async (entry) => {
        staged.push(entry)
        return { ok: true, descriptor: { attachmentId: 'att_1_abc', fileName: entry.fileName } }
      },
    },
  }
}

test('generate_image calls the Images API on the saved API key and caches the image in the thread', async () => {
  const { requests, staged, deps } = harness()
  const result = await generateImage(projectRoot, { prompt: 'A red skateboard', size: '1536x1024' },
    { threadId: 'thread-1', turnId: 'turn-1' }, deps)
  assert.equal(requests.length, 1)
  assert.equal(requests[0].url, 'https://api.openai.com/v1/images/generations')
  assert.equal(requests[0].headers.Authorization, 'Bearer sk-test')
  assert.deepEqual(requests[0].body, {
    model: GENERATE_IMAGE_MODEL, prompt: 'A red skateboard', n: 1, size: '1536x1024',
    quality: 'low', output_format: 'webp', background: 'auto',
  })
  assert.equal(staged.length, 1)
  assert.deepEqual([staged[0].projectId, staged[0].threadId, staged[0].turnId, staged[0].mediaType, staged[0].fileName],
    ['project-1', 'thread-1', 'turn-1', 'image/png', 'generated-image.png'])
  assert.match(result, /attachment_id="att_1_abc"/)
  assert.doesNotMatch(result, /sk-test/)
  assert.deepEqual(generatedImageAttachmentIds([{ toolName: 'generate_image', result }]), ['att_1_abc'])
})

test('a transparent background asks for png when the image format setting is jpeg', async () => {
  const { requests, deps } = harness({ format: 'jpeg' })
  await generateImage(projectRoot, { prompt: 'A logo', background: 'transparent' }, { threadId: 'thread-1' }, deps)
  assert.equal(requests[0].body.output_format, 'png')
  assert.equal(requests[0].body.background, 'transparent')
})

test('generate_image without a saved key says so and sends nothing', async () => {
  const { requests, deps } = harness({ key: '' })
  await assert.rejects(generateImage(projectRoot, { prompt: 'x' }, { threadId: 'thread-1' }, deps), /needs an OpenAI API key/)
  assert.equal(requests.length, 0)
})

test('an Images API refusal reaches the model with OpenAI\'s message', async () => {
  const { deps } = harness({
    response: new Response(JSON.stringify({ error: { message: 'Your organization must be verified to use this model.' } }), { status: 403 }),
  })
  await assert.rejects(generateImage(projectRoot, { prompt: 'x' }, { threadId: 'thread-1' }, deps),
    /\(403\): Your organization must be verified/)
})

test('an image request that outlasts its 5-minute limit says so; a cancel by the user stays a cancel', async (t) => {
  const limit = new AbortController()
  t.mock.method(AbortSignal, 'timeout', (ms) => { assert.equal(ms, 5 * 60 * 1000); return limit.signal })
  const { deps } = harness()
  deps.fetchImpl = (_url, init) => new Promise((_resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true })
  })
  const waiting = generateImage(projectRoot, { prompt: 'x' }, { threadId: 'thread-1' }, deps)
  limit.abort(new DOMException('The operation was aborted due to timeout', 'TimeoutError'))
  await assert.rejects(waiting, { message: 'OpenAI did not return the image within 5 minutes.' })

  const fresh = new AbortController()
  t.mock.method(AbortSignal, 'timeout', () => fresh.signal)
  const turn = new AbortController()
  const cancelled = generateImage(projectRoot, { prompt: 'x' }, { threadId: 'thread-1', signal: turn.signal }, deps)
  turn.abort(new DOMException('Stopped', 'AbortError'))
  await assert.rejects(cancelled, { name: 'AbortError', message: 'Stopped' })
})

test('generate_image is offered only when the turn asks for it', () => {
  assert.equal('generate_image' in toAISDKTools('ask', false), false)
  assert.equal('generate_image' in toAISDKTools('ask', false, { imageGeneration: true }), true)
})

test('generate_image asks only in Ask mode, and is refused in Plan and Thinking', () => {
  const decide = (permissionMode) => resolveToolApprovalPromptDecision({ toolName: 'generate_image', permissionMode }).action
  assert.deepEqual(['ask', 'autonomy', 'full_access'].map(decide), ['prompt', 'approve', 'approve'])
  assert.equal(resolveModeCapability('generate_image', 'execute').allowed, true)
  assert.equal(resolveModeCapability('generate_image', 'plan').allowed, false)
  assert.equal(resolveModeCapability('generate_image', 'thinking').allowed, false)
})

test('allowing images for the turn covers later images in that turn only', async () => {
  const call = { threadId: 'thread-image', turnId: 'turn-1', toolName: 'generate_image', toolInput: { prompt: 'A comet' }, settings: {} }
  assert.deepEqual(resolveApprovalGrantOptions(call), { restOfTurn: true, alwaysAllowCommand: false })
  assert.equal(await recordApprovalGrant(call), '')
  assert.equal(resolveApprovalGrantSource(call), '')
  assert.equal(await recordApprovalGrant({ ...call, approvalMeta: { grant: { scope: 'rest_of_turn' } } }), 'turn_grant')
  assert.equal(resolveApprovalGrantSource({ ...call, toolInput: { prompt: 'Another comet' } }), 'turn_grant')
  assert.equal(resolveApprovalGrantSource({ ...call, turnId: 'turn-2' }), '')
  assert.equal(resolveApprovalGrantSource({ ...call, toolName: 'fetch_page', toolInput: { url: 'https://example.com' } }), '')
  clearApprovalTurnGrants('thread-image', 'turn-1')
})

test('the turn shows the images generate_image cached, and skips failed calls', async () => {
  const looked = []
  const artifacts = await stageTurnFileArtifacts({
    projectFolder: projectRoot, projectId: 'project-1', threadId: 'thread-1', turnId: 'turn-1',
    turnToolResults: [
      { toolName: 'generate_image', result: 'Image generated: "generated-image.png", attachment_id="att_9_xyz". ...' },
      { toolName: 'generate_image', result: 'Tool error: attachment_id="att_bad"', isError: true },
    ],
    stageFile: async () => assert.fail('nothing to stage from disk'),
    statAttachment: async (attachmentId, scope) => {
      looked.push([attachmentId, scope.threadId])
      return { ok: true, attachment: {
        attachmentId, kind: 'image', mediaType: 'image/png', fileName: 'generated-image.png', sizeBytes: 70,
        previewUrl: `addom-attachment://attachment/${attachmentId}`,
      } }
    },
  })
  assert.deepEqual(looked, [['att_9_xyz', 'thread-1']])
  assert.deepEqual(artifacts.map((artifact) => [artifact.attachmentId, artifact.toolName, artifact.artifactId]),
    [['att_9_xyz', 'generate_image', 'generated:att_9_xyz']])
  assert.equal(hasProviderGeneratedArtifacts(artifacts), true)
})

test('the model can pick quality, format and complexity per image; the settings stay the defaults', async () => {
  const { requests, deps } = harness()
  await generateImage(projectRoot, { prompt: 'A poster', quality: 'high', format: 'png', complexity: 'medium' }, { threadId: 'thread-1' }, deps)
  assert.equal(requests[0].body.quality, 'high')
  assert.equal(requests[0].body.output_format, 'png')
  assert.equal(requests[0].body.complexity, 'medium')
})

test('source images make an edit on the edits endpoint with the model meant for precise edits', async () => {
  const { requests, staged, deps } = harness()
  const result = await generateImage(projectRoot, { prompt: 'Make the sky purple', images: ['att_src', 'att_src'] },
    { threadId: 'thread-1', turnId: 'turn-2' }, deps)
  assert.equal(requests[0].url, 'https://api.openai.com/v1/images/edits')
  assert.equal(requests[0].body.model, EDIT_IMAGE_MODEL)
  assert.deepEqual(requests[0].body.images, [{ image_url: `data:image/png;base64,${PNG_BASE64}` }])
  assert.equal(staged[0].fileName, 'edited-image.png')
  assert.match(result, /^Image edited with gpt-image-2\.6-sunburst/)
})

test('an edit names a missing or non-image source and sends nothing', async () => {
  const { requests, deps } = harness()
  await assert.rejects(generateImage(projectRoot, { prompt: 'x', images: ['att_gone'] }, { threadId: 'thread-1' }, deps),
    /att_gone is not available in this thread/)
  await assert.rejects(generateImage(projectRoot, { prompt: 'x', images: ['att_pdf'] }, { threadId: 'thread-1' }, deps),
    /application\/pdf; generate_image edits png, jpeg and webp/)
  await assert.rejects(generateImage(projectRoot, { prompt: 'x', images: Array.from({ length: 17 }, (_, i) => `att_${i}`) }, { threadId: 'thread-1' }, deps),
    /at most 16 source images/)
  assert.equal(requests.length, 0)
})
