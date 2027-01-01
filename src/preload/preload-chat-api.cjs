function normalizeAttachmentActionDescriptor(attachment = {}) {
  const source = attachment && typeof attachment === 'object' ? attachment : {}
  const descriptor = {}
  const addString = (key, value) => {
    const normalized = typeof value === 'string' ? value.trim() : ''
    if (normalized) descriptor[key] = normalized
  }
  addString('attachmentId', source.attachmentId)
  addString('kind', source.kind || source.type)
  addString('mediaType', source.mediaType || source.mimeType)
  addString('fileName', source.fileName || source.filename)
  return descriptor
}

function normalizeAttachmentActionScope(scope = {}) {
  return {
    projectId: String(scope?.projectId || '').trim(),
    threadId: String(scope?.threadId || '').trim(),
  }
}

function createAttachmentsApi({ invokeVersioned }) {
  return {
    stage: (projectId, threadId, attachments = [], turnId = '') => invokeVersioned('attachments:stage', {
      projectId: String(projectId || ''),
      threadId: String(threadId || ''),
      turnId: String(turnId || ''),
      attachments: Array.isArray(attachments) ? attachments : [],
    }),
    stat: (attachmentId, scope = {}) => invokeVersioned('attachments:stat', {
      attachmentId: String(attachmentId || ''),
      projectId: String(scope?.projectId || ''),
      threadId: String(scope?.threadId || ''),
    }),
    open: (attachmentId, scope = {}) => invokeVersioned('attachments:open', {
      attachmentId: String(attachmentId || ''),
      projectId: String(scope?.projectId || ''),
      threadId: String(scope?.threadId || ''),
    }),
    copy: (attachment, scope = {}) => invokeVersioned('attachments:copy', {
      attachment: normalizeAttachmentActionDescriptor(attachment),
      ...normalizeAttachmentActionScope(scope),
    }),
    reveal: (attachment, scope = {}) => invokeVersioned('attachments:reveal', {
      attachment: normalizeAttachmentActionDescriptor(attachment),
      ...normalizeAttachmentActionScope(scope),
    }),
    saveAs: (attachment, scope = {}) => invokeVersioned('attachments:save-as', {
      attachment: normalizeAttachmentActionDescriptor(attachment),
      ...normalizeAttachmentActionScope(scope),
    }),
    listOpenWith: (attachment, scope = {}) => invokeVersioned('attachments:list-open-with', {
      attachment: normalizeAttachmentActionDescriptor(attachment),
      ...normalizeAttachmentActionScope(scope),
    }),
    openWith: (attachment, applicationId, scope = {}) => invokeVersioned('attachments:open-with', {
      attachment: normalizeAttachmentActionDescriptor(attachment),
      applicationId: String(applicationId || '').trim(),
      ...normalizeAttachmentActionScope(scope),
    }),
    getTextExtractionStatus: (options = {}) => invokeVersioned('attachments:text-extraction-status', {
      forceRefresh: options?.forceRefresh === true,
      timeoutMs: Number(options?.timeoutMs || 0) || 0,
    }),
  }
}

function createVaultApi({ invokeVersioned }) {
  return {
    getProviders: (forceRefresh = false) =>
      invokeVersioned('vault:getProviders', { forceRefresh: !!forceRefresh }),
    getProviderModels: (providerId, forceRefresh = false) =>
      invokeVersioned('vault:getProviderModels', {
        providerId: String(providerId || ''),
        forceRefresh: !!forceRefresh,
      }),
    getLocalProviders: () => invokeVersioned('vault:getLocalProviders', {}),
    getModelCapabilities: (providerId, modelId, forceRefresh = false) =>
      invokeVersioned('vault:getModelCapabilities', {
        providerId: String(providerId || ''),
        modelId: String(modelId || ''),
        forceRefresh: !!forceRefresh,
      }),
    setKey: (id, key) => invokeVersioned('vault:setKey', { providerId: id, apiKey: key }),
    deleteKey: (id) => invokeVersioned('vault:deleteKey', { providerId: id }),
    checkKey: (id, force = false) => invokeVersioned('vault:checkKey', { providerId: id, force: !!force }),
  }
}

function createChatApi(deps) {
  const {
    sendVersioned,
    invokeVersioned,
    subVersioned,
    asTrimmedString,
    asPlainObject,
    asString,
    asOptionalRoundedNumber,
    normalizeChatTurnOptions,
  } = deps

  return {
    stream: (
      providerId,
      model,
      messages,
      projectFolder,
      mode = 'execute',
      projectId = '',
      threadId = '',
      turnId = '',
      currentUserMessage = null,
      assistantMessageId = '',
      turnOptions = {},
    ) => sendVersioned('chat:stream', {
      providerId,
      model,
      messages,
      projectFolder,
      mode,
      projectId,
      threadId,
      turnId,
      currentUserMessage,
      assistantMessageId: asTrimmedString(assistantMessageId),
      ...(Object.keys(normalizeChatTurnOptions(turnOptions)).length > 0
        ? { turnOptions: normalizeChatTurnOptions(turnOptions) }
        : {}),
    }),
    cancel: (threadId = '', turnId = '') => sendVersioned('chat:cancel', {
      threadId: asTrimmedString(threadId),
      turnId: asTrimmedString(turnId),
    }),
    sendTurnMessage: (payload = {}) => {
      const source = asPlainObject(payload)
      const rawAttachments = Array.isArray(source.attachments) ? source.attachments : []
      const attachments = rawAttachments
        .filter((entry) => entry && typeof entry === 'object' && !Array.isArray(entry))
        .slice(0, 16)
        .map((entry) => ({
          id: asTrimmedString(entry.id),
          ...(asTrimmedString(entry.attachmentId) ? { attachmentId: asTrimmedString(entry.attachmentId) } : {}),
          kind: asTrimmedString(entry.kind || entry.type),
          mediaType: asTrimmedString(entry.mediaType || entry.mimeType),
          ...(asTrimmedString(entry.fileName || entry.filename) ? { fileName: asTrimmedString(entry.fileName || entry.filename) } : {}),
          ...(asTrimmedString(entry.previewUrl) ? { previewUrl: asTrimmedString(entry.previewUrl) } : {}),
          ...(entry.inlineTextValid === true ? { inlineTextValid: true } : {}),
          ...(!asTrimmedString(entry.attachmentId) && asString(entry.dataUrl) ? { dataUrl: asString(entry.dataUrl) } : {}),
        }))
      return invokeVersioned('chat:sendTurnMessage', {
        threadId: asTrimmedString(source.threadId),
        turnId: asTrimmedString(source.turnId),
        clientMessageId: asTrimmedString(source.clientMessageId),
        text: asString(source.text),
        ...(attachments.length > 0 ? { attachments } : {}),
      })
    },
    withdrawTurnMessage: (payload = {}) => {
      const source = asPlainObject(payload)
      return invokeVersioned('chat:withdrawTurnMessage', {
        threadId: asTrimmedString(source.threadId),
        turnId: asTrimmedString(source.turnId),
        clientMessageId: asTrimmedString(source.clientMessageId),
      })
    },
    loadTurnMessageQueue: () => invokeVersioned('chat:loadTurnMessageQueue', {}),
    reattachLiveTurns: (payload = {}) => invokeVersioned('chat:reattachLiveTurns', {
      threadId: asTrimmedString(asPlainObject(payload).threadId),
    }),
    getBackgroundHelperSnapshot: () => invokeVersioned('chat:backgroundHelperSnapshot', {}),
    stopWakeBackgroundCommands: (threadId) => invokeVersioned('chat:stopWakeBackgroundCommands', {
      threadId: asTrimmedString(threadId),
    }),
    getTaskList: (payload = {}) => invokeVersioned('chat:getTaskList', {
      threadId: asTrimmedString(payload?.threadId),
      projectFolder: asTrimmedString(payload?.projectFolder),
    }),
    removeTaskNotes: (payload = {}) => invokeVersioned('chat:removeTaskNotes', {
      threadId: asTrimmedString(payload?.threadId),
      projectFolder: asTrimmedString(payload?.projectFolder),
      text: asTrimmedString(payload?.text),
      all: payload?.all === true,
    }),
    saveTurnMessageQueue: (payload = {}) => invokeVersioned('chat:saveTurnMessageQueue', {
      threads: asPlainObject(asPlainObject(payload).threads),
    }),
    logComplianceEvent: (payload = {}) => {
      const source = asPlainObject(payload)
      sendVersioned('chat:compliance-event', {
        noticeAction: asTrimmedString(source.noticeAction),
        noticeType: asTrimmedString(source.noticeType),
        threadId: asTrimmedString(source.threadId),
        turnId: asTrimmedString(source.turnId),
        providerId: asTrimmedString(source.providerId),
        toProviderId: asTrimmedString(source.toProviderId),
        model: asString(source.model),
        toModelId: asString(source.toModelId),
        termsVersion: asTrimmedString(source.termsVersion),
        summary: asString(source.summary),
        message: asString(source.message),
        content: asString(source.content),
        source: asTrimmedString(source.source),
        sessionSuppressKey: asTrimmedString(source.sessionSuppressKey),
        repeatedCount: asOptionalRoundedNumber(source.repeatedCount),
        preserveCitations: typeof source.preserveCitations === 'boolean'
          ? source.preserveCitations
          : undefined,
      })
    },
    onChunk: (cb) => subVersioned('chat:chunk', cb),
    onAssistantCommentary: (cb) => subVersioned('chat:assistant-commentary', cb),
    onDone: (cb) => subVersioned('chat:done', cb),
    onError: (cb) => subVersioned('chat:error', cb),
    onToolsPending: (cb) => subVersioned('chat:tools-pending', cb),
    onToolExecuting: (cb) => subVersioned('chat:tool-executing', cb),
    onToolOutput: (cb) => subVersioned('chat:tool-output', cb),
    onToolResult: (cb) => subVersioned('chat:tool-result', cb),
    onPlanDocumentReady: (cb) => subVersioned('chat:plan-document-ready', cb),
    onPlanLifecycleEvent: (cb) => subVersioned('chat:plan-lifecycle-event', cb),
    onReasoningChunk: (cb) => subVersioned('chat:reasoning-chunk', cb),
    onReasoningDone: (cb) => subVersioned('chat:reasoning-done', cb),
    onCancelled: (cb) => subVersioned('chat:cancelled', cb),
    onUsage: (cb) => subVersioned('chat:usage', cb),
    onSourceUrl: (cb) => subVersioned('chat:source-url', cb),
    onSourceDocument: (cb) => subVersioned('chat:source-document', cb),
    onProviderToolOutput: (cb) => subVersioned('chat:provider-tool-output', cb),
    onFileWriteProgress: (cb) => subVersioned('chat:file-write-progress', cb),
    onProviderToolStatus: (cb) => subVersioned('chat:provider-tool-status', cb),
    onRuntimeDiagnostics: (cb) => subVersioned('chat:runtime-diagnostics', cb),
    onCostEstimate: (cb) => subVersioned('chat:cost-estimate', cb),
    onPromptComposition: (cb) => subVersioned('chat:prompt-composition', cb),
    onTurnState: (cb) => subVersioned('chat:turn-state', cb),
    onTurnUserMessage: (cb) => subVersioned('chat:turn-user-message', cb),
    onFileChange: (cb) => subVersioned('chat:file-change', cb),
    onArtifactTracking: (cb) => subVersioned('chat:artifact-tracking', cb),
    onWriteConflict: (cb) => subVersioned('chat:write-conflict', cb),
    onContextCompacted: (cb) => subVersioned('chat:context-compacted', cb),
    onOpenAIContinuityStatus: (cb) => subVersioned('chat:openai-continuity-status', cb),
    onOpenAIWebSocketReconnect: (cb) => subVersioned('chat:openai-websocket-reconnect', cb),
    onBackgroundResponseQueued: (cb) => subVersioned('chat:background-response-queued', cb),
    onBackgroundResponseCompleted: (cb) => subVersioned('chat:background-response-completed', cb),
    onBackgroundResponseFailed: (cb) => subVersioned('chat:background-response-failed', cb),
    onApprovalCountdown: (cb) => subVersioned('chat:approval-countdown', cb),
    onApprovalTimeout: (cb) => subVersioned('chat:approval-timeout', cb),
    onComplianceEvent: (cb) => subVersioned('chat:compliance-event', cb),
    onNotice: (cb) => subVersioned('chat:notice', cb),
    onBackgroundJobEnded: (cb) => subVersioned('chat:background-job-ended', cb),
    onBackgroundHelpersRunning: (cb) => subVersioned('chat:background-helpers-running', cb),
    onBackgroundCommandsRunning: (cb) => subVersioned('chat:background-commands-running', cb),
  }
}

// "Continue with ChatGPT" (plan usage). Tokens stay in the main process.
function createOpenAIPlanApi({ invokeVersioned, subVersioned, asTrimmedString }) {
  return {
    getState: () => invokeVersioned('openai-plan:get-state'),
    startLogin: (mode = 'reconnect') => invokeVersioned('openai-plan:start-login', { mode: mode === 'add' ? 'add' : 'reconnect' }),
    cancelLogin: (loginId) => invokeVersioned('openai-plan:cancel-login', { loginId: asTrimmedString(loginId) }),
    useAccount: (accountId) => invokeVersioned('openai-plan:use-account', { accountId: asTrimmedString(accountId) }),
    signOut: (accountId) => invokeVersioned('openai-plan:sign-out', { accountId: asTrimmedString(accountId) }),
    onStateUpdated: (cb) => subVersioned('openai-plan:state-updated', cb),
  }
}

module.exports = {
  createAttachmentsApi,
  createVaultApi,
  createChatApi,
  createOpenAIPlanApi,
}
