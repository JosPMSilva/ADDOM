import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createPreloadHarness } from './preload-bridge-test-helpers.mjs'

test('preload normalization stays single-sourced in the live preload entrypoint', () => {
  assert.equal(fs.existsSync(path.resolve('src/preload/preload-bridge-utils.cjs')), false)
})

test('preload exposes addom API contract and versioned IPC helpers', async () => {
  const harness = await createPreloadHarness()
  const addom = harness.addom
  assert.ok(addom && typeof addom === 'object')

  assert.equal(addom._ipcVersion, 'v1')
  assert.equal(addom._version, '1.0.0-test')
  assert.equal(addom.ipc, undefined)
  assert.equal(addom.v1, undefined)
  assert.equal(addom.admin, undefined)
  assert.equal(addom.maintenance, undefined)
  assert.equal(typeof addom.dialog?.openFiles, 'function')
  assert.equal(typeof addom.updater?.getState, 'function')
  assert.equal(typeof addom.updater?.checkForUpdates, 'function')
  assert.equal(typeof addom.updater?.downloadUpdate, 'function')
  assert.equal(typeof addom.updater?.refreshInstallReadiness, 'function')
  assert.equal(typeof addom.updater?.installUpdate, 'function')
  assert.equal(typeof addom.updater?.onStateChanged, 'function')
  assert.equal(addom.updaterDev, undefined)
  assert.equal(typeof addom.terminal?.getRuntimeHealth, 'function')
  assert.equal(typeof addom.terminal?.createSession, 'function')
  assert.equal(typeof addom.terminal?.listSessions, 'function')
  assert.equal(typeof addom.terminal?.attachSession, 'function')
  assert.equal(typeof addom.terminal?.publishVisibleSnapshot, 'function')
  assert.equal(typeof addom.terminal?.writeSession, 'function')
  assert.equal(typeof addom.terminal?.resizeSession, 'function')
  assert.equal(typeof addom.terminal?.interruptSession, 'function')
  assert.equal(typeof addom.terminal?.closeSession, 'function')
  assert.equal(typeof addom.terminal?.terminateSession, 'function')
  assert.equal(typeof addom.terminal?.renameSession, 'function')
  assert.equal(typeof addom.terminal?.takeOverSession, 'function')
  assert.equal(typeof addom.terminal?.handBackSession, 'function')
  assert.equal(typeof addom.terminal?.focusSessionSurface, 'function')
  assert.equal(typeof addom.terminal?.listArchivedSessions, 'function')
  assert.equal(typeof addom.terminal?.getArchivedSession, 'function')
  assert.equal(typeof addom.terminal?.deleteArchivedSession, 'function')
  assert.equal(typeof addom.terminal?.subscribe, 'function')
  assert.equal(typeof addom.chat?.stream, 'function')
  assert.equal(typeof addom.chat?.onNotice, 'function')
  assert.equal(typeof addom.chat?.onSourceUrl, 'function')
  assert.equal(typeof addom.chat?.onSourceDocument, 'function')
  assert.equal(typeof addom.chat?.onProviderToolOutput, 'function')
  assert.equal(typeof addom.chat?.onProviderToolStatus, 'function')
  assert.equal(typeof addom.chat?.onToolOutput, 'function')
  assert.equal(typeof addom.chat?.onRuntimeDiagnostics, 'function')
  assert.equal(typeof addom.chat?.onArtifactTracking, 'function')
  assert.equal(typeof addom.chat?.onOpenAIContinuityStatus, 'function')
  assert.equal(typeof addom.chat?.onOpenAIWebSocketReconnect, 'function')
  assert.equal(typeof addom.chat?.onBackgroundResponseQueued, 'function')
  assert.equal(typeof addom.chat?.onBackgroundResponseCompleted, 'function')
  assert.equal(typeof addom.chat?.onBackgroundResponseFailed, 'function')
  assert.equal(typeof addom.attachments?.getTextExtractionStatus, 'function')
  assert.equal(typeof addom.settings?.get, 'function')
  assert.equal(typeof addom.settings?.setProviderAuthMethod, 'function')
  assert.equal(typeof addom.settings?.setProviderRuntimeSettings, 'function')
  assert.equal(typeof addom.settings?.setMoaRoles, 'function')
  assert.equal(typeof addom.localData?.getSummary, 'function')
  assert.equal(typeof addom.localData?.deleteApiKeys, 'function')
  assert.equal(typeof addom.localData?.resetAllAndRestart, 'function')
  assert.equal(typeof addom.openaiAssets?.listProjectAssets, 'function')
  assert.equal(typeof addom.openaiAssets?.ensureProjectVectorStore, 'function')
  assert.equal(typeof addom.openaiAssets?.uploadFiles, 'function')
  assert.equal(typeof addom.openaiAssets?.attachFilesToProjectVectorStore, 'function')
  assert.equal(typeof addom.openaiAssets?.removeProjectAsset, 'function')
  assert.equal(typeof addom.openaiAssets?.deleteProjectVectorStore, 'function')
  assert.equal(typeof addom.openaiAssets?.syncProjectAssets, 'function')
  assert.equal(typeof addom.openaiMcp?.listServers, 'function')
  assert.equal(typeof addom.openaiMcp?.saveServer, 'function')
  assert.equal(typeof addom.openaiMcp?.deleteServer, 'function')
  assert.equal(typeof addom.openaiMcp?.setServerSecret, 'function')
  assert.equal(typeof addom.openaiMcp?.testServer, 'function')
  assert.equal(typeof addom.settings?.exportTheme, 'function')
  assert.equal(typeof addom.settings?.importTheme, 'function')
  assert.equal(typeof addom.settings?.takeStartupNotices, 'function')
  assert.equal(typeof addom.settings?.openNoticeFile, 'function')
  assert.equal(typeof addom.settings?.acceptSecurityChange, 'function')
  assert.equal(typeof addom.workspace?.listProjects, 'function')
  assert.equal(typeof addom.workspace?.onActiveProjectChanged, 'function')
  assert.equal(typeof addom.documents?.read, 'function')
  assert.equal(typeof addom.documents?.reveal, 'function')
  assert.equal(typeof addom.documents?.answerPlanDirection, 'function')
  assert.equal(typeof addom.documents?.changePlanDirection, 'function')
  assert.equal(typeof addom.documents?.retryPlanDirection, 'function')
  assert.equal(typeof addom.documents?.keepCurrentPlan, 'function')
  assert.equal(typeof addom.documents?.selectPlanAuthoringProfile, 'function')
  assert.equal(typeof addom.git?.getHeaderStatus, 'function')
  assert.equal(typeof addom.git?.getRepositoryStatus, 'function')
  assert.equal(typeof addom.git?.getFileDiff, 'function')
  assert.equal(typeof addom.git?.stageHunk, 'function')
  assert.equal(typeof addom.git?.discardHunk, 'function')
  assert.equal(typeof addom.git?.unstageHunk, 'function')
  assert.equal(typeof addom.git?.restoreFile, 'function')
  assert.equal(typeof addom.git?.stageFile, 'function')
  assert.equal(typeof addom.git?.unstageFile, 'function')
  assert.equal(typeof addom.git?.stageAll, 'function')
  assert.equal(typeof addom.git?.unstageAll, 'function')
  assert.equal(typeof addom.git?.stageLines, 'function')
  assert.equal(typeof addom.git?.unstageLines, 'function')
  assert.equal(typeof addom.git?.discardLines, 'function')
  assert.equal(typeof addom.git?.commitStaged, 'function')
  assert.equal(typeof addom.editor?.service?.syncDocument, 'function')
  assert.equal(typeof addom.editor?.service?.request, 'function')
  assert.equal(typeof addom.editor?.service?.refreshRuntime, 'function')
  assert.equal(typeof addom.editor?.requestInlineCompletion, 'function')
  assert.equal(typeof addom.pipeline?.list, 'function')
  assert.equal(addom.moa, undefined)
  assert.equal(typeof addom.agents?.listRoleTemplates, 'function')
  assert.equal(typeof addom.agents?.onFanoutConfirmRequest, 'function')
  assert.equal(typeof addom.agents?.respondFanoutConfirm, 'function')
})

test('preload uses the current release fallback when version inputs are unavailable', async () => {
  const harness = await createPreloadHarness({ npmPackageVersion: null, processArgv: [] })
  assert.equal(harness.addom._version, '0.3.0-beta')
})

test('preload resolves app version from additional process arguments in sandbox-safe mode', async () => {
  const harness = await createPreloadHarness({
    npmPackageVersion: null,
    processArgv: ['--inspect', '--addom-app-version=2.4.6'],
  })
  assert.equal(harness.addom._version, '2.4.6')
})

test('preload invokeVersioned rethrows genuine handler errors instead of falling back silently', async () => {
  const harness = await createPreloadHarness({
    invokeBehavior: async (channel) => {
      if (String(channel || '') === 'v1:workspace:list-projects') {
        throw new Error('workspace db unavailable')
      }
      return { ok: true, channel }
    },
  })

  await assert.rejects(
    () => harness.addom.workspace.listProjects(),
    /workspace db unavailable/,
  )
  assert.deepEqual(
    harness.invokeCalls.map((row) => row.channel),
    ['v1:workspace:list-projects'],
  )
})

test('preload missing versioned handlers reject instead of falling back to bare channels', async () => {
  const harness = await createPreloadHarness({
    invokeBehavior: async (channel) => {
      throw new Error(`No handler registered for ${channel}`)
    },
  })

  await assert.rejects(
    () => harness.addom.workspace.listProjects(),
    /No handler registered for v1:workspace:list-projects/,
  )
  assert.deepEqual(
    harness.invokeCalls.map((row) => row.channel),
    ['v1:workspace:list-projects'],
  )
})

test('preload tool.respond only sends allowlisted approval response channels', async () => {
  const harness = await createPreloadHarness()
  const addom = harness.addom

  addom.tool.respond('approval_1', 'approved', 'tool:approval-response:approval_1', '', {
    runCommand: { hostFullAccess: true },
  })
  assert.equal(harness.sent.length, 1)
  assert.equal(harness.sent[0].channel, 'v1:tool:approval-response:approval_1')

  addom.tool.respond('approval_2', 'approved', 'settings:set', '')
  assert.equal(harness.sent.length, 1)

  assert.equal(addom.tool.respond('approval_3', 'denied'), false)
  assert.equal(harness.sent.length, 1)
})

test('preload subscription helpers register and unsubscribe versioned listeners', async () => {
  const harness = await createPreloadHarness()
  const addom = harness.addom

  let chunkPayload = null
  const unsub = addom.chat.onChunk((payload) => {
    chunkPayload = payload
  })
  assert.equal(typeof unsub, 'function')
  assert.equal(harness.listenerCount('v1:chat:chunk'), 1)

  harness.emit('v1:chat:chunk', { chunk: 'hello' })
  assert.deepEqual(chunkPayload, { chunk: 'hello' })

  unsub()
  assert.equal(harness.listenerCount('v1:chat:chunk'), 0)
  harness.emit('v1:chat:chunk', { chunk: 'ignored' })
  assert.deepEqual(chunkPayload, { chunk: 'hello' })

  let workspaceActivationPayload = null
  const unsubWorkspaceActivation = addom.workspace.onActiveProjectChanged((payload) => {
    workspaceActivationPayload = payload
  })
  assert.equal(harness.listenerCount('v1:workspace:active-project-changed'), 1)

  harness.emit('v1:workspace:active-project-changed', {
    action: 'open-project',
    project: { id: 'project_1' },
    activeThread: { id: 'thread_1' },
  })
  assert.deepEqual(workspaceActivationPayload, {
    action: 'open-project',
    project: { id: 'project_1' },
    activeThread: { id: 'thread_1' },
  })

  unsubWorkspaceActivation()
  assert.equal(harness.listenerCount('v1:workspace:active-project-changed'), 0)

  let toolOutputPayload = null
  const unsubToolOutput = addom.chat.onToolOutput((payload) => {
    toolOutputPayload = payload
  })
  assert.equal(harness.listenerCount('v1:chat:tool-output'), 1)

  harness.emit('v1:chat:tool-output', { stepId: 'step-1', chunk: 'hello' })
  assert.deepEqual(toolOutputPayload, { stepId: 'step-1', chunk: 'hello' })

  unsubToolOutput()
  assert.equal(harness.listenerCount('v1:chat:tool-output'), 0)
})

test('preload terminal subscription helper stays on versioned IPC and cleans up both listener layers', async () => {
  const harness = await createPreloadHarness({
    invokeBehavior: async (channel, payload) => {
      if (channel === 'v1:terminal:session:subscribe') {
        return { ok: true, subscriptionId: 'term_sub_1', sessionId: payload?.sessionId || '' }
      }
      if (channel === 'v1:terminal:session:unsubscribe') {
        return { ok: true, subscriptionId: payload?.subscriptionId || '' }
      }
      return { ok: true, channel, payload }
    },
  })

  let received = null
  const unsubscribe = await harness.addom.terminal.subscribe({ sessionId: 'term_1' }, (payload) => {
    received = payload
  })

  assert.equal(typeof unsubscribe, 'function')
  assert.equal(harness.listenerCount('v1:terminal:session:event'), 1)
  harness.emit('v1:terminal:session:event', {
    subscriptionId: 'term_sub_1',
    event: { type: 'data', sessionId: 'term_1' },
  })
  assert.deepEqual(received, { type: 'data', sessionId: 'term_1' })

  await unsubscribe()
  assert.equal(harness.listenerCount('v1:terminal:session:event'), 0)
  assert.deepEqual(
    harness.invokeCalls.map((row) => row.channel).slice(-2),
    ['v1:terminal:session:subscribe', 'v1:terminal:session:unsubscribe'],
  )
})

test('preload terminal subscriptions share one IPC event listener across sessions', async () => {
  const harness = await createPreloadHarness({
    invokeBehavior: async (channel, payload) => {
      if (channel === 'v1:terminal:session:subscribe') {
        return { ok: true, subscriptionId: `sub:${payload?.sessionId || ''}` }
      }
      if (channel === 'v1:terminal:session:unsubscribe') {
        return { ok: true, subscriptionId: payload?.subscriptionId || '' }
      }
      return { ok: true, channel, payload }
    },
  })

  let firstReceived = null
  let secondReceived = null
  const unsubscribeFirst = await harness.addom.terminal.subscribe({ sessionId: 'term_1' }, (payload) => {
    firstReceived = payload
  })
  const unsubscribeSecond = await harness.addom.terminal.subscribe({ sessionId: 'term_2' }, (payload) => {
    secondReceived = payload
  })

  assert.equal(harness.listenerCount('v1:terminal:session:event'), 1)

  harness.emit('v1:terminal:session:event', {
    subscriptionId: 'sub:term_1',
    event: { type: 'data', sessionId: 'term_1', chunk: 'one' },
  })
  harness.emit('v1:terminal:session:event', {
    subscriptionId: 'sub:term_2',
    event: { type: 'data', sessionId: 'term_2', chunk: 'two' },
  })

  assert.deepEqual(firstReceived, { type: 'data', sessionId: 'term_1', chunk: 'one' })
  assert.deepEqual(secondReceived, { type: 'data', sessionId: 'term_2', chunk: 'two' })

  await unsubscribeFirst()
  assert.equal(harness.listenerCount('v1:terminal:session:event'), 1)

  await unsubscribeSecond()
  assert.equal(harness.listenerCount('v1:terminal:session:event'), 0)
})

test('preload subscription helpers reject non-function callbacks', async () => {
  const harness = await createPreloadHarness()

  assert.throws(
    () => harness.addom.chat.onChunk(null),
    /callback must be a function/,
  )
  assert.equal(harness.listenerCount('v1:chat:chunk'), 0)
})

test('preload exposes artifact tracking subscription on the versioned chat channel', async () => {
  const harness = await createPreloadHarness()

  const unsubscribe = harness.addom.chat.onArtifactTracking(() => {})

  assert.equal(harness.listenerCount('v1:chat:artifact-tracking'), 1)
  unsubscribe()
  assert.equal(harness.listenerCount('v1:chat:artifact-tracking'), 0)
})

test('preload chat stream forwards assistantMessageId and background response subscriptions', async () => {
  const harness = await createPreloadHarness()
  const addom = harness.addom

  addom.chat.stream(
    'openai',
    'gpt-5.2',
    [{ role: 'user', content: 'Hello' }],
    'C:\\repo',
    'execute',
    'project-1',
    'thread-1',
    'turn-1',
    'Hello',
    'assistant-1',
  )

  assert.deepEqual(harness.sent[0], {
    channel: 'v1:chat:stream',
    payload: {
      providerId: 'openai',
      model: 'gpt-5.2',
      messages: [{ role: 'user', content: 'Hello' }],
      projectFolder: 'C:\\repo',
      mode: 'execute',
      projectId: 'project-1',
      threadId: 'thread-1',
      turnId: 'turn-1',
      currentUserMessage: 'Hello',
      assistantMessageId: 'assistant-1',
    },
  })

  const unsub = addom.chat.onBackgroundResponseQueued(() => {})
  assert.equal(harness.listenerCount('v1:chat:background-response-queued'), 1)
  unsub()
  assert.equal(harness.listenerCount('v1:chat:background-response-queued'), 0)
})

test('preload chat stream forwards sanitized turn options only when present', async () => {
  const harness = await createPreloadHarness()
  const addom = harness.addom

  addom.chat.stream(
    'openai',
    'gpt-5.2',
    [{ role: 'user', content: 'Continue' }],
    'C:\\repo',
    'execute',
    'project-1',
    'thread-1',
    'turn-1',
    'Continue',
    'assistant-2',
    {
      openai: {
        forceManualCompaction: true,
        commandOnly: false,
        serverSideCompactionThresholdTokens: 180000.6,
      },
    },
  )

  assert.deepEqual(harness.sent[0], {
    channel: 'v1:chat:stream',
    payload: {
      providerId: 'openai',
      model: 'gpt-5.2',
      messages: [{ role: 'user', content: 'Continue' }],
      projectFolder: 'C:\\repo',
      mode: 'execute',
      projectId: 'project-1',
      threadId: 'thread-1',
      turnId: 'turn-1',
      currentUserMessage: 'Continue',
      assistantMessageId: 'assistant-2',
      turnOptions: {
        openai: {
          forceManualCompaction: true,
        },
      },
    },
  })
})

test('preload chat stream preserves command tool-disable turn options', async () => {
  const harness = await createPreloadHarness()
  const addom = harness.addom

  addom.chat.stream(
    'anthropic',
    'claude-haiku-5-5',
    [{ role: 'user', content: 'Create an agent role for: codebase analyzer' }],
    'C:\\repo',
    'execute',
    'project-1',
    'thread-1',
    'turn-1',
    'Create an agent role for: codebase analyzer',
    'assistant-3b',
    {
      command: {
        disableTools: true,
        preserveHistory: false,
      },
    },
  )

  assert.deepEqual(harness.sent[0], {
    channel: 'v1:chat:stream',
    payload: {
      providerId: 'anthropic',
      model: 'claude-haiku-5-5',
      messages: [{ role: 'user', content: 'Create an agent role for: codebase analyzer' }],
      projectFolder: 'C:\\repo',
      mode: 'execute',
      projectId: 'project-1',
      threadId: 'thread-1',
      turnId: 'turn-1',
      currentUserMessage: 'Create an agent role for: codebase analyzer',
      assistantMessageId: 'assistant-3b',
      turnOptions: {
        command: {
          disableTools: true,
        },
      },
    },
  })
})

test('preload chat stream discards obsolete renderer-owned plan-state turn options', async () => {
  const harness = await createPreloadHarness()
  const addom = harness.addom

  addom.chat.stream(
    'openai',
    'gpt-5.2',
    [{ role: 'user', content: 'Implement it.' }],
    'C:\\repo',
    'execute',
    'project-1',
    'thread-1',
    'turn-1',
    'Implement it.',
    'assistant-4',
    {
      planState: {
        mode: 'execute_from_plan',
        summary: '  Preserve OpenAI first.  ',
        decisions: [' msg_1: opt_a '],
        questionsResolved: [' q_scope: keep OpenAI '],
        questionsOpen: [' request:msg_1:req_1 '],
        steps: [{
          id: ' msg_1:req_1 ',
          text: ' Inspect compaction modules ',
          status: 'pending',
        }],
        immediateNextStep: ' Inspect compaction modules ',
        canonicalPlan: {
          messageId: ' msg_1 ',
          summary: ' Preserve OpenAI first. ',
          selectedOptionId: ' opt_a ',
          customDirection: ' ',
          questions: [{
            id: ' q_scope ',
            text: ' What provider should lead? ',
            choices: [' keep OpenAI ', ' stay provider agnostic '],
            answer: ' keep OpenAI ',
          }],
          options: [{
            id: ' opt_a ',
            title: ' OpenAI first ',
            description: ' Start with OpenAI continuity surfaces. ',
            recommended: true,
            selected: true,
          }],
          requests: [{
            id: ' req_1 ',
            type: ' artifact_review ',
            reason: ' Inspect compaction modules ',
            trackedRequestId: ' msg_1:req_1 ',
            status: ' pending ',
            traceSummary: ' Inspect compaction modules ',
            filePaths: [' src\\main\\chat\\chat-stream-precall-round.mjs '],
          }],
        },
      },
    },
  )

  assert.equal(harness.sent[0].payload.turnOptions?.planState, undefined)
})

test('preload subscription helpers enforce a per-channel listener cap', async () => {
  const harness = await createPreloadHarness()
  const addom = harness.addom
  const unsubscribers = []

  for (let i = 0; i < 10; i += 1) {
    unsubscribers.push(addom.chat.onChunk(() => {}))
  }
  assert.equal(harness.listenerCount('v1:chat:chunk'), 10)

  const noOpUnsub = addom.chat.onChunk(() => {})
  assert.equal(typeof noOpUnsub, 'function')
  assert.equal(harness.listenerCount('v1:chat:chunk'), 10)

  noOpUnsub()
  assert.equal(harness.listenerCount('v1:chat:chunk'), 10)

  const firstUnsub = unsubscribers[0]
  firstUnsub()
  firstUnsub()
  assert.equal(harness.listenerCount('v1:chat:chunk'), 9)

  for (const unsub of unsubscribers.slice(1)) {
    unsub()
  }
  assert.equal(harness.listenerCount('v1:chat:chunk'), 0)
})
