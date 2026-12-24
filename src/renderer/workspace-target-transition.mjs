function normalizeId(value) {
  return String(value || '').trim()
}

export function normalizeWorkspaceTargetIntent(target = {}) {
  const projectId = normalizeId(target.projectId)
  const projectPath = normalizeId(target.projectPath)
  if (!projectId && !projectPath) return null
  const createThread = target.createThread === true || target.kind === 'create-thread'
  return Object.freeze(projectId
    ? {
        projectId,
        threadId: createThread ? '' : normalizeId(target.threadId),
        createThread,
        // The provider and model the new thread starts on, when the caller showed them.
        ...(createThread && target.route ? { route: target.route } : {}),
      }
    : {
        projectId: '',
        projectPath,
        threadId: createThread ? '' : normalizeId(target.threadId),
        createThread,
      })
}

export function createWorkspaceTargetTransitionController({
  getActiveProjectId = () => '',
  getDirtyTabs = () => [],
  activateWorkspaceTarget = async () => null,
  saveAllDirtyTabs = async () => [],
  discardAllDirtyTabs = () => {},
  clearProjectPresentation = () => {},
  onTargetActivated = () => {},
  reportSaveFailure = async () => {},
  reportActivationFailure = async () => {},
  reportRetainedEdits = async () => {},
  onStateChange = () => {},
} = {}) {
  let state = {
    busy: false,
    dirtyTabs: [],
    error: '',
    pendingTarget: null,
  }
  let requestSequence = 0
  let pendingRequestSequence = 0

  const updateState = (patch) => {
    state = { ...state, ...patch }
    onStateChange({ ...state })
  }

  const continueToTarget = async (target, requestToken) => {
    const result = await activateWorkspaceTarget(target)
    if (requestToken !== requestSequence) return null
    if (!result) {
      updateState({ error: 'Failed to switch workspace.' })
      await reportActivationFailure()
      return null
    }
    // Edits typed while activation was pending were never covered by the user's decision.
    const lateDirtyTabs = currentDirtyTabs()
    clearProjectPresentation({ keepEditorTabs: lateDirtyTabs.length > 0 })
    updateState({ dirtyTabs: [], error: '', pendingTarget: null })
    if (lateDirtyTabs.length > 0) await reportRetainedEdits(lateDirtyTabs)
    onTargetActivated(result)
    return result
  }

  const currentDirtyTabs = () => {
    const tabs = getDirtyTabs()
    return Array.isArray(tabs) ? tabs.slice() : []
  }

  // A Save or Discard decision covers only the tabs it was shown; anything dirty now needs a new decision.
  const holdForNewEdits = (dirtyTabs) => {
    updateState({
      dirtyTabs,
      error: 'Files changed while switching. Review the unsaved changes before continuing.',
    })
  }

  return {
    getState: () => ({ ...state }),

    requestTarget: async (target) => {
      const intent = normalizeWorkspaceTargetIntent(target)
      if (!intent) return null
      const requestToken = ++requestSequence
      if (intent.projectId && normalizeId(getActiveProjectId()) === intent.projectId) {
        const result = await activateWorkspaceTarget(intent)
        return requestToken === requestSequence ? result : null
      }
      const dirtyTabs = getDirtyTabs()
      if (!Array.isArray(dirtyTabs) || dirtyTabs.length === 0) {
        return await continueToTarget(intent, requestToken)
      }
      updateState({
        dirtyTabs: dirtyTabs.slice(),
        error: '',
        pendingTarget: intent,
      })
      pendingRequestSequence = requestToken
      return null
    },

    saveAndContinue: async () => {
      const target = state.pendingTarget
      if (!target || state.busy) return null
      updateState({ busy: true, error: '' })
      try {
        let results
        try {
          results = await saveAllDirtyTabs()
        } catch (error) {
          const failed = state.dirtyTabs.map((tab) => ({
            ok: false,
            filePath: tab?.filePath || '',
            error: String(error?.message || error || 'Save failed.'),
          }))
          updateState({ error: 'Failed to save one or more files.' })
          await reportSaveFailure(failed)
          return null
        }
        const failed = (Array.isArray(results) ? results : []).filter((row) => row?.ok !== true)
        if (failed.length > 0) {
          updateState({ error: 'Failed to save one or more files.' })
          await reportSaveFailure(failed)
          return null
        }
        const changedDuringSave = currentDirtyTabs()
        if (changedDuringSave.length > 0) {
          holdForNewEdits(changedDuringSave)
          return null
        }
        return await continueToTarget(target, pendingRequestSequence)
      } finally {
        updateState({ busy: false })
      }
    },

    discardAndContinue: async () => {
      const target = state.pendingTarget
      if (!target || state.busy) return null
      updateState({ busy: true, error: '' })
      try {
        discardAllDirtyTabs()
        const changedAfterDiscard = currentDirtyTabs()
        if (changedAfterDiscard.length > 0) {
          holdForNewEdits(changedAfterDiscard)
          return null
        }
        return await continueToTarget(target, pendingRequestSequence)
      } finally {
        updateState({ busy: false })
      }
    },

    cancel: () => {
      if (state.busy) return
      requestSequence += 1
      pendingRequestSequence = 0
      updateState({ dirtyTabs: [], error: '', pendingTarget: null })
    },
  }
}
