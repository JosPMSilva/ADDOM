import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-generated-artifact-stream-'))
const projectFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-generated-artifact-project-'))
// A 1x1 PNG, as a provider's native image_generation result carries it.
const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
process.env.ADDOM_USER_DATA_PATH = userDataPath

const { executeProviderModelStream } = await import('../../src/main/chat/chat-stream-model-step.mjs')
const { resolveCachedAttachmentFilePath } = await import('../../src/main/attachments/attachment-cache.mjs')
const { closeDb } = await import('../../src/main/memory/db.mjs')

test.after(() => {
  try { closeDb() } catch { /* best-effort cleanup */ }
  try { fs.rmSync(projectFolder, { recursive: true, force: true }) } catch { /* best-effort cleanup */ }
  try { fs.rmSync(userDataPath, { recursive: true, force: true }) } catch { /* best-effort cleanup */ }
})

test('provider image output is cached before the final stream result is returned', async () => {
  const sent = []
  const persisted = []
  const streamResult = await executeProviderModelStream({
    providerId: 'provider-a',
    apiKey: 'test',
    history: [{ role: 'user', content: 'Generate and show an image.' }],
    options: { model: 'model-a', tools: {} },
    projectFolder,
    activeProjectId: 'project-generated',
    activeThreadId: 'thread-generated',
    activeTurnId: 'turn-generated',
    tools: {},
    round: 1,
    model: 'model-a',
    send: (channel, payload) => sent.push({ channel, payload }),
    persistTimelineEvent: (kind, payload) => persisted.push({ kind, payload }),
    sendNotice: () => {},
    createStreamWithTools: async (_providerId, _apiKey, _history, options) => {
      options.onProviderToolOutput({
        type: 'tool-output-available',
        toolCallId: 'image-call-1',
        toolName: 'image_generation',
        output: {
          status: 'completed',
          result: PNG_BASE64,
        },
        providerExecuted: true,
      })
      return {
        stopReason: 'stop',
        text: 'Here is the hero image.',
        toolCalls: [],
        usage: null,
        reasoning: '',
      }
    },
  })

  assert.equal(streamResult.generatedArtifacts.length, 1)
  const [artifact] = streamResult.generatedArtifacts
  assert.ok(streamResult.providerToolHistoryText.includes(artifact.attachmentId))
  assert.match(streamResult.providerToolHistoryText, /save_attachment/)
  assert.match(artifact.previewUrl, /^addom-attachment:\/\/attachment\//)
  const cached = await resolveCachedAttachmentFilePath(artifact.attachmentId, {
    projectId: 'project-generated',
    threadId: 'thread-generated',
  })
  assert.equal(cached.ok, true)
  assert.equal(
    sent.some((entry) => (
      entry.channel === 'chat:provider-tool-output'
      && entry.payload?.generatedArtifacts?.[0]?.attachmentId === artifact.attachmentId
    )),
    true,
  )
  assert.equal(
    persisted.some((entry) => (
      entry.kind === 'provider_tool_output'
      && entry.payload?.meta?.generatedArtifacts?.[0]?.attachmentId === artifact.attachmentId
    )),
    true,
  )
})
