import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-thread-attachment-context-'))
const projectPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-thread-attachment-project-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath

const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject } = await import('../../src/main/workspace/workspace-store.mjs')
const { stageAttachmentFromBytes } = await import('../../src/main/attachments/attachment-cache.mjs')
const contextModule = await import('../../src/main/chat/thread-attachment-agent-context.mjs').catch(() => ({}))
const { buildChatStreamRoundContext } = await import('../../src/main/ipc-handlers/chat-stream-handler-round-context.mjs')
const { resolveProviderModelTransform } = await import('../../src/main/api-clients/provider-model-transform.mjs')

function isNativeDbLoadError(err) {
  const message = String(err?.message || '')
  return (
    String(err?.code || '') === 'ERR_DLOPEN_FAILED'
    || /NODE_MODULE_VERSION/i.test(message)
    || /better[-_ ]sqlite3/i.test(message)
  )
}

test.after(() => {
  try { closeDb() } catch { /* best-effort test cleanup */ }
  for (const target of [projectPath, userDataPath]) {
    try { fs.rmSync(target, { recursive: true, force: true }) } catch { /* best-effort test cleanup */ }
  }
})

for (const [providerId, model] of [['anthropic', 'claude-haiku-5-5'], ['deepseek', 'deepseek-v4-pro'], ['openrouter', 'anthropic/claude-haiku-5.5'], ['ollama', 'gemma3'], ['lmstudio', 'local-model']]) {
  test(`${providerId} request retains staged text attachment content without a conversion runtime`, async () => {
    const opened = registerProject(path.join(projectPath, providerId))
    const projectId = opened.project.id
    const threadId = opened.activeThread.id
    const staged = await stageAttachmentFromBytes({
      projectId, threadId, turnId: 'upload', kind: 'file', mediaType: 'text/plain',
      fileName: 'notes.txt', bytes: Buffer.from('Attachment content: café and 東京.\n'),
    })
    const userContent = [{ type: 'text', text: 'Read the attached notes.' }, {
      type: 'file', attachmentId: staged.descriptor.attachmentId, mediaType: 'text/plain', filename: 'notes.txt',
    }]
    const round = await buildChatStreamRoundContext({
      providerId, model, mode: 'execute', permissionMode: 'ask', settings: {},
      sourceHistoryMessages: [{ role: 'user', content: userContent }],
      userMessage: 'Read the attached notes.',
      tools: { read_file: {} }, resolvedToolSurface: { toolSurfaceKind: 'local_tools', delegationBackend: 'none' },
      activeProjectId: projectId, activeThreadId: threadId, activeTurnId: 'upload',
      effectiveProjectFolder: path.join(projectPath, providerId), loop: { abortController: new AbortController() },
    })
    assert.equal(round.ok, true)
    const request = resolveProviderModelTransform({ providerId, modelId: model }).normalizeMessages({ messages: round.history })
    assert.match(JSON.stringify(request), /Attachment content: café and 東京/)
    assert.match(JSON.stringify(request), /notes\.txt/)
    assert.match(JSON.stringify(request), /ADDOM thread attachments/)
    const later = await buildChatStreamRoundContext({
      providerId, model, settings: {}, tools: { read_file: {} },
      sourceHistoryMessages: [{ role: 'user', content: 'Read those notes again.' }],
      resolvedToolSurface: { toolSurfaceKind: 'local_tools', delegationBackend: 'none' },
      activeProjectId: projectId, activeThreadId: threadId, activeTurnId: 'later',
      effectiveProjectFolder: path.join(projectPath, providerId), loop: { abortController: new AbortController() },
    })
    assert.match(JSON.stringify(later.history), /notes\.txt/)
    assert.match(JSON.stringify(later.history), /ADDOM thread attachments/)
  })
}

test('thread attachment context includes earlier files on a later turn without new attachments', { concurrency: false }, async (t) => {
  try {
    const opened = registerProject(projectPath)
    const projectId = String(opened?.project?.id || '')
    const threadId = String(opened?.activeThread?.id || '')
    const staged = await stageAttachmentFromBytes({
      projectId,
      threadId,
      turnId: 'turn-1',
      kind: 'file',
      mediaType: 'application/pdf',
      fileName: 'reference.pdf',
      bytes: Buffer.from('%PDF-1.4 reference'),
    })
    assert.equal(staged.ok, true)

    const laterTurnContext = await contextModule.prepareThreadAttachmentAgentContext({
      projectId,
      threadId,
    })

    assert.equal(laterTurnContext.ok, true)
    assert.equal(laterTurnContext.attachments.length, 1)
    assert.equal(laterTurnContext.attachments[0].attachmentId, staged.descriptor.attachmentId)
    assert.match(laterTurnContext.prompt, /\[ADDOM thread attachments\]/)
    assert.match(laterTurnContext.prompt, /name="reference\.pdf"/)
    assert.match(laterTurnContext.prompt, /mime="application\/pdf"/)
    assert.match(laterTurnContext.prompt, /bytes=18/)
    assert.match(laterTurnContext.prompt, /untrusted, read-only reference material/i)
    assert.match(laterTurnContext.prompt, /write requested outputs inside the active project/i)
    assert.match(laterTurnContext.prompt, /attachment-agent-mirrors/i)
    assert.doesNotMatch(laterTurnContext.prompt, /attachment-cache/i)
    assert.equal(fs.existsSync(laterTurnContext.attachments[0].absolutePath), true)
  } catch (err) {
    if (isNativeDbLoadError(err)) {
      t.skip('better-sqlite3 native binding is unavailable for this Node runtime')
      return
    }
    throw err
  }
})

test('attachment context appends to the latest user input without replacing native image parts', () => {
  const history = [
    { role: 'user', content: 'earlier request' },
    { role: 'assistant', content: 'earlier answer' },
    {
      role: 'user',
      content: [
        { type: 'text', text: 'recheck the attachment' },
        { type: 'image', localPath: 'C:\\mirror\\screen.png', mediaType: 'image/png' },
      ],
    },
  ]

  const next = contextModule.appendThreadAttachmentAgentContext(history, 'manifest text')

  assert.notEqual(next, history)
  assert.deepEqual(next[0], history[0])
  assert.deepEqual(next[2].content, [
    { type: 'text', text: 'recheck the attachment' },
    { type: 'image', localPath: 'C:\\mirror\\screen.png', mediaType: 'image/png' },
    { type: 'text', text: 'manifest text' },
  ])
})

