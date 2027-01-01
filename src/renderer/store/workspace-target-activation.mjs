function normalizeId(value) {
  return String(value ?? '').trim()
}

export function resolveWorkspaceTargetIntent({
  activeProjectId,
  projectId,
  threadId,
  createThread = false,
  route = null,
} = {}) {
  const destinationProjectId = normalizeId(projectId)
  if (!destinationProjectId) return null

  return {
    kind: normalizeId(activeProjectId) === destinationProjectId ? 'thread' : 'project_thread',
    projectId: destinationProjectId,
    threadId: createThread === true ? '' : normalizeId(threadId),
    createThread: createThread === true,
    ...(createThread === true && route ? { route } : {}),
  }
}

/** The thread a project opens on: the one asked for, else its last open one, else the first; null when it has none. */
export function resolveProjectActivationThreadId(activeThread, projectInfo, threads = []) {
  const explicitThreadId = normalizeId(activeThread?.id)
  if (explicitThreadId) return explicitThreadId
  const projectThreadId = normalizeId(projectInfo?.activeThreadId)
  if (projectThreadId && threads.some((thread) => normalizeId(thread?.id) === projectThreadId)) {
    return projectThreadId
  }
  return normalizeId(threads.find((thread) => !thread?.quietAutomationRun)?.id) || null
}

export function captureWorkspaceTargetRoute(workspaceState = {}, appState = {}) {
  return {
    workspace: {
      threads: Array.isArray(workspaceState.threads) ? workspaceState.threads : [],
      activeProjectId: workspaceState.activeProjectId || null,
      activeThreadId: workspaceState.activeThreadId || null,
      preferredProjectId: workspaceState.preferredProjectId || null,
      restoreWorkspaceViewMode: workspaceState.restoreWorkspaceViewMode || 'project-entry',
    },
    app: {
      projectFolder: appState.projectFolder || null,
      activeProjectId: appState.activeProjectId || null,
      activeThreadId: appState.activeThreadId || null,
      workspaceViewMode: appState.workspaceViewMode || 'project-entry',
      activePanel: appState.activePanel || 'chat',
    },
  }
}
