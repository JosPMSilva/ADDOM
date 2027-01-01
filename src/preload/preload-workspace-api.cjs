function createWorkspaceApi(deps) {
  const {
    invokeVersioned,
    subVersioned,
    asTrimmedString,
    asString,
    asPlainObject,
    asBoolean,
    asOptionalRoundedNumber,
    notifyRendererOption,
  } = deps

  return {
    listProjects: () => invokeVersioned('workspace:list-projects'),
    openProject: (projectPath, options = {}) => invokeVersioned('workspace:open-project', {
      path: asTrimmedString(projectPath),
      ...notifyRendererOption(options),
    }),
    setActiveProject: (projectId, options = {}) => invokeVersioned('workspace:set-active-project', {
      projectId: asTrimmedString(projectId),
      ...notifyRendererOption(options),
    }),
    clearActiveProject: (options = {}) => invokeVersioned('workspace:clear-active-project', {
      ...notifyRendererOption(options),
    }),
    onActiveProjectChanged: (cb) => subVersioned('workspace:active-project-changed', cb),
    listThreads: (projectId) => invokeVersioned('workspace:list-threads', {
      projectId: asTrimmedString(projectId),
    }),
    searchThreadText: (query) => invokeVersioned('workspace:search-thread-text', {
      query: asString(query),
    }),
    // A chat's messages as text, for a message in another chat that mentions it.
    readThreadText: (threadId) => invokeVersioned('workspace:read-thread-text', { threadId: asTrimmedString(threadId) }),
    createThread: (projectId, title = '', options = {}) => invokeVersioned('workspace:create-thread', {
      projectId: asTrimmedString(projectId),
      title: asString(title),
      ...(asPlainObject(options).titleSource === 'manual' ? { titleSource: 'manual' } : {}),
      ...notifyRendererOption(options),
    }),
    autoTitleThread: (projectId, threadId, prompt = '') => invokeVersioned('workspace:auto-title-thread', {
      projectId: asTrimmedString(projectId),
      threadId: asTrimmedString(threadId),
      prompt: asString(prompt),
    }),
    setActiveThread: (projectId, threadId, options = {}) => invokeVersioned('workspace:set-active-thread', {
      projectId: asTrimmedString(projectId),
      threadId: asTrimmedString(threadId),
      ...notifyRendererOption(options),
    }),
    acknowledgeThreadActivity: (threadId, acknowledgedAt) => invokeVersioned('workspace:acknowledge-thread-activity', {
      threadId: asTrimmedString(threadId),
      acknowledgedAt: asOptionalRoundedNumber(acknowledgedAt),
    }),
    getThreadPermissionMode: (threadId) => invokeVersioned('workspace:get-thread-permission-mode', {
      threadId: asTrimmedString(threadId),
    }),
    setThreadPermissionMode: (threadId, permissionMode) => invokeVersioned('workspace:set-thread-permission-mode', {
      threadId: asTrimmedString(threadId),
      permissionMode: asTrimmedString(permissionMode),
    }),
    setThreadRoute: (threadId, provider, model) => invokeVersioned('workspace:set-thread-route', {
      threadId: asTrimmedString(threadId),
      provider: asTrimmedString(provider),
      model: asTrimmedString(model),
    }),
    renameThread: (projectId, threadId, title) => invokeVersioned('workspace:rename-thread', {
      projectId: asTrimmedString(projectId),
      threadId: asTrimmedString(threadId),
      title: asString(title),
    }),
    listTimeline: (threadId, opts = {}) => {
      const source = asPlainObject(opts)
      return invokeVersioned('workspace:list-timeline', {
        threadId: asTrimmedString(threadId),
        limit: asOptionalRoundedNumber(source.limit),
        afterEventId: asOptionalRoundedNumber(source.afterEventId),
      })
    },
    exportThread: (threadId, options = {}) => invokeVersioned('workspace:export-thread', {
      threadId: asTrimmedString(threadId),
      options: { ...asPlainObject(options) },
    }),
    chooseThreadImport: (title = '') => invokeVersioned('workspace:choose-thread-import', { title: asTrimmedString(title) }),
    importThread: (projectId, payload = {}, options = {}) => invokeVersioned('workspace:import-thread', {
      projectId: asTrimmedString(projectId),
      payload: { ...asPlainObject(payload) },
      ...(options.importedTitle ? { importedTitle: asTrimmedString(options.importedTitle) } : {}),
    }),
    getDisposalImpact: (payload = {}) => {
      const source = asPlainObject(payload)
      return invokeVersioned('workspace:get-disposal-impact', {
        scope: asTrimmedString(source.scope).toLowerCase(),
        projectId: asTrimmedString(source.projectId),
        threadId: asTrimmedString(source.threadId),
      })
    },
    stopActiveWork: (payload = {}) => {
      const source = asPlainObject(payload)
      return invokeVersioned('workspace:stop-active-work', {
        scope: asTrimmedString(source.scope).toLowerCase(),
        projectId: asTrimmedString(source.projectId),
        threadId: asTrimmedString(source.threadId),
        stopActive: asBoolean(source.stopActive),
      })
    },
    deleteThread: (threadId, options = {}) => invokeVersioned('workspace:delete-thread', {
      threadId: asTrimmedString(threadId),
      stopActive: asBoolean(asPlainObject(options).stopActive),
    }),
    removeProject: (projectId, options = {}) => invokeVersioned('workspace:remove-project', {
      projectId: asTrimmedString(projectId),
      stopActive: asBoolean(asPlainObject(options).stopActive),
    }),
    projectFolderStatus: () => invokeVersioned('workspace:project-folder-status', {}),
    locateProject: (projectId, options = {}) => invokeVersioned('workspace:locate-project', {
      projectId: asTrimmedString(projectId),
      title: asTrimmedString(asPlainObject(options).title).slice(0, 120),
    }),
  }
}

function createDocumentsApi({ invokeVersioned, asTrimmedString, asPlainObject }) {
  const normalizeDirectionAnswer = (answer) => {
    if (typeof answer === 'string') {
      const text = asTrimmedString(answer)
      return text ? { kind: 'custom', optionId: '', text } : null
    }
    const source = asPlainObject(answer)
    const kind = asTrimmedString(source.kind).toLowerCase()
    if (kind === 'option') {
      const optionId = asTrimmedString(source.optionId)
      return optionId ? { kind, optionId, text: asTrimmedString(source.text) } : null
    }
    const text = asTrimmedString(source.text)
    return text ? { kind: 'custom', optionId: '', text } : null
  }
  return {
    read: (projectId, filePath) => invokeVersioned('documents:read', {
      projectId: asTrimmedString(projectId),
      filePath: asTrimmedString(filePath).replace(/\\/g, '/'),
    }),
    reveal: (projectId, filePath) => invokeVersioned('documents:reveal', {
      projectId: asTrimmedString(projectId),
      filePath: asTrimmedString(filePath).replace(/\\/g, '/'),
    }),
    readPlanState: ({ projectRoot, threadId, planId } = {}) => invokeVersioned('documents:read-plan-state', {
      projectRoot: asTrimmedString(projectRoot),
      threadId: asTrimmedString(threadId),
      planId: asTrimmedString(planId),
    }),
    readManagedPlan: ({ projectRoot, threadId, planId } = {}) => invokeVersioned('documents:read-managed-plan', {
      projectRoot: asTrimmedString(projectRoot),
      threadId: asTrimmedString(threadId),
      planId: asTrimmedString(planId),
    }),
    revealManagedPlan: ({ projectRoot, threadId, planId } = {}) => invokeVersioned('documents:reveal-managed-plan', {
      projectRoot: asTrimmedString(projectRoot),
      threadId: asTrimmedString(threadId),
      planId: asTrimmedString(planId),
    }),
    saveManagedPlanCopy: ({ projectRoot, threadId, planId, expectedRevision } = {}) => invokeVersioned('documents:save-managed-plan-copy', {
      projectRoot: asTrimmedString(projectRoot),
      threadId: asTrimmedString(threadId),
      planId: asTrimmedString(planId),
      expectedRevision: Number.isInteger(expectedRevision) ? expectedRevision : -1,
    }),
    addPlanReviewChange: ({ projectRoot, threadId, planId, headingAnchor, blockId, blockKind, blockText, instruction, expectedRevision } = {}) => invokeVersioned('documents:add-plan-review-change', {
      projectRoot: asTrimmedString(projectRoot),
      threadId: asTrimmedString(threadId),
      planId: asTrimmedString(planId),
      headingAnchor: asTrimmedString(headingAnchor),
      blockId: asTrimmedString(blockId),
      blockKind: asTrimmedString(blockKind),
      blockText: asTrimmedString(blockText),
      instruction: asTrimmedString(instruction),
      expectedRevision: Number.isInteger(expectedRevision) ? expectedRevision : -1,
    }),
    removePlanReviewChange: ({ projectRoot, threadId, planId, changeId, expectedRevision } = {}) => invokeVersioned('documents:remove-plan-review-change', {
      projectRoot: asTrimmedString(projectRoot),
      threadId: asTrimmedString(threadId),
      planId: asTrimmedString(planId),
      changeId: asTrimmedString(changeId),
      expectedRevision: Number.isInteger(expectedRevision) ? expectedRevision : -1,
    }),
    submitPlanReviewChanges: ({ projectRoot, threadId, planId, expectedRevision } = {}) => invokeVersioned('documents:submit-plan-review-changes', {
      projectRoot: asTrimmedString(projectRoot),
      threadId: asTrimmedString(threadId),
      planId: asTrimmedString(planId),
      expectedRevision: Number.isInteger(expectedRevision) ? expectedRevision : -1,
    }),
    terminatePlan: ({ projectRoot, threadId } = {}) => invokeVersioned('documents:terminate-plan', {
      projectRoot: asTrimmedString(projectRoot),
      threadId: asTrimmedString(threadId),
    }),
    implementManagedPlan: ({ projectRoot, threadId, planId, expectedRevision } = {}) => invokeVersioned('documents:implement-managed-plan', {
      projectRoot: asTrimmedString(projectRoot),
      threadId: asTrimmedString(threadId),
      planId: asTrimmedString(planId),
      expectedRevision: Number.isInteger(expectedRevision) ? expectedRevision : -1,
    }),
    answerPlanDirection: ({ projectRoot, threadId, planId, questionId, answer, expectedRevision, expectedDirectionRevision } = {}) => invokeVersioned('documents:answer-plan-direction', {
      projectRoot: asTrimmedString(projectRoot),
      threadId: asTrimmedString(threadId),
      planId: asTrimmedString(planId),
      questionId: asTrimmedString(questionId),
      answer: normalizeDirectionAnswer(answer),
      expectedRevision: Number.isInteger(expectedRevision) ? expectedRevision : -1,
      expectedDirectionRevision: Number.isInteger(expectedDirectionRevision) ? expectedDirectionRevision : -1,
    }),
    changePlanDirection: ({ projectRoot, threadId, planId, feedback, expectedRevision, expectedDirectionRevision } = {}) => invokeVersioned('documents:change-plan-direction', {
      projectRoot: asTrimmedString(projectRoot),
      threadId: asTrimmedString(threadId),
      planId: asTrimmedString(planId),
      feedback: asTrimmedString(feedback),
      expectedRevision: Number.isInteger(expectedRevision) ? expectedRevision : -1,
      expectedDirectionRevision: Number.isInteger(expectedDirectionRevision) ? expectedDirectionRevision : -1,
    }),
    retryPlanDirection: ({ projectRoot, threadId, planId, expectedRevision, expectedDirectionRevision } = {}) => invokeVersioned('documents:retry-plan-direction', {
      projectRoot: asTrimmedString(projectRoot),
      threadId: asTrimmedString(threadId),
      planId: asTrimmedString(planId),
      expectedRevision: Number.isInteger(expectedRevision) ? expectedRevision : -1,
      expectedDirectionRevision: Number.isInteger(expectedDirectionRevision) ? expectedDirectionRevision : -1,
    }),
    keepCurrentPlan: ({ projectRoot, threadId, planId, expectedRevision, expectedDirectionRevision } = {}) => invokeVersioned('documents:keep-current-plan', {
      projectRoot: asTrimmedString(projectRoot),
      threadId: asTrimmedString(threadId),
      planId: asTrimmedString(planId),
      expectedRevision: Number.isInteger(expectedRevision) ? expectedRevision : -1,
      expectedDirectionRevision: Number.isInteger(expectedDirectionRevision) ? expectedDirectionRevision : -1,
    }),
      selectPlanAuthoringProfile: ({ projectRoot, threadId, planId, selectedProfile, expectedRevision, expectedDirectionRevision } = {}) => invokeVersioned('documents:select-plan-authoring-profile', {
      projectRoot: asTrimmedString(projectRoot),
      threadId: asTrimmedString(threadId),
      planId: asTrimmedString(planId),
      selectedProfile: asTrimmedString(selectedProfile).toLowerCase(),
      expectedRevision: Number.isInteger(expectedRevision) ? expectedRevision : -1,
        expectedDirectionRevision: Number.isInteger(expectedDirectionRevision) ? expectedDirectionRevision : -1,
      }),
    }
}

function createProcessesApi({ invokeVersioned, asTrimmedString }) {
  return {
    listBackground: (project, options) => invokeVersioned('processes:list-background', {
      project: asTrimmedString(project),
      includeFinished: options?.includeFinished === true,
      statusOnly: options?.statusOnly === true,
    }),
    readBackgroundOutput: (id) => invokeVersioned('processes:read-background-output', {
      id: asTrimmedString(id),
    }),
    listCommands: (threadIds) => invokeVersioned('processes:list-commands', {
      threadIds: (Array.isArray(threadIds) ? threadIds : []).map(asTrimmedString).filter(Boolean),
    }),
    clearFinished: (threadIds, options) => invokeVersioned('processes:clear-finished', {
      threadIds: (Array.isArray(threadIds) ? threadIds : []).map(asTrimmedString).filter(Boolean),
      all: options?.all === true,
    }),
    stopBackground: (id) => invokeVersioned('processes:stop-background', {
      id: asTrimmedString(id),
    }),
    stopBackgroundCommands: (ids) => invokeVersioned('processes:stop-background-commands', {
      ids: (Array.isArray(ids) ? ids : []).map(asTrimmedString).filter(Boolean),
    }),
    stopAllBackground: (project) => invokeVersioned('processes:stop-all-background', {
      project: asTrimmedString(project),
    }),
  }
}

function createToolApi({ sendVersioned, subVersioned }) {
  return {
    onApprovalRequest: (cb) => subVersioned('tool:approval-request', cb),
    onApprovalWithdrawn: (cb) => subVersioned('tool:approval-withdrawn', cb),
    respond: (approvalId, decision, responseChannel = '', denyReason = '', approvalMeta = null) => {
      const payload = {
        id: approvalId,
        decision,
        denyReason,
        ...(approvalMeta && typeof approvalMeta === 'object' ? { approvalMeta } : {}),
      }
      const channel = String(responseChannel || '').trim()
      if (!/^tool:approval-response:[a-z0-9_:-]{1,300}$/i.test(channel)) {
        console.warn(`[preload] Rejected invalid tool approval response channel: "${channel}"`)
        return false
      }
      sendVersioned(channel, payload)
      return true
    },
  }
}

// The user's instruction files for the Memory panel. Only ids and the selected route cross: main
// resolves the folders from its own project record.
function createInstructionsApi({ invokeVersioned, subVersioned, asTrimmedString }) {
  const scope = (payload = {}) => ({ projectId: asTrimmedString(payload.projectId), threadId: asTrimmedString(payload.threadId) })
  return {
    read: (payload = {}) => invokeVersioned('instructions:read', {
      ...scope(payload),
      providerId: asTrimmedString(payload.providerId),
      model: asTrimmedString(payload.model),
      authMethod: asTrimmedString(payload.authMethod),
    }),
    save: (payload = {}) => invokeVersioned('instructions:save', {
      ...scope(payload),
      key: asTrimmedString(payload.key),
      content: typeof payload.content === 'string' ? payload.content : '',
      expectedRevision: asTrimmedString(payload.expectedRevision),
    }),
    onUpdated: (cb) => subVersioned('instructions:updated', cb),
  }
}

module.exports = {
  createWorkspaceApi,
  createDocumentsApi,
  createProcessesApi,
  createToolApi,
  createInstructionsApi,
}
