import electron from 'electron'
import { handleVersioned, sendVersioned } from '../ipc/ipc-versioning.mjs'
import path from 'path'
import fs from 'fs'
import { readThreadImportFile, saveThreadExportFile } from '../workspace/workspace-thread-file-actions.mjs'
import {
  disposeWorkspaceScope,
  getWorkspaceDisposalImpact,
  settleWorkspaceScope,
} from './workspace-disposal-handler.mjs'
import {
  registerProject,
  listProjects,
  setActiveProject,
  listThreads,
  createThread,
  autoTitleThread,
  setActiveThread,
  acknowledgeThreadActivity,
  setThreadRoute,
  renameThread,
  listTimeline,
  exportThread,
  importThread,
  deleteThread,
  removeProject,
} from '../workspace/workspace-store.mjs'
import { searchThreadText } from '../workspace/workspace-thread-text-search.mjs'
import { readThreadText } from '../workspace/workspace-thread-text.mjs'
import { listMissingProjectIds, relocateProject } from '../workspace/workspace-project-folder.mjs'
import { toRendererTimelineEvent } from '../workspace/workspace-store-utils.mjs'
import { releaseApprovalsForFullAccess } from '../chat/approval-flow.mjs'
import { readThreadPermissionModePick, resolveThreadPermissionMode, saveThreadPermissionModePick } from '../chat/thread-permission-mode.mjs'

const { ipcMain, dialog, BrowserWindow } = electron

function normalizeAbsolutePath(value = '') {
  const raw = String(value || '').trim()
  if (!raw) return ''
  return path.resolve(raw)
}

function sameAbsolutePath(a = '', b = '') {
  const left = normalizeAbsolutePath(a)
  const right = normalizeAbsolutePath(b)
  if (!left || !right) return false
  return process.platform === 'win32'
    ? left.toLowerCase() === right.toLowerCase()
    : left === right
}

export function registerWorkspaceHandlers({
  ipcMainImpl = ipcMain,
  onActiveProjectPathChanged = null,
  onThreadDisposed = null,
  onWorkspaceReset = null,
  runRegistry = null,
  backgroundJobs = null,
  dialogImpl = dialog,
  sendVersionedImpl = sendVersioned,
} = {}) {
  let activeProjectPath = ''
  const notifyWorkspaceActivation = (sender, action = '', result = null) => {
    if (!sender || typeof sendVersionedImpl !== 'function') return
    const safeResult = result && typeof result === 'object' ? result : null
    sendVersionedImpl(sender, 'workspace:active-project-changed', {
      action: String(action || '').trim(),
      project: safeResult?.project || null,
      activeThread: safeResult?.activeThread || safeResult?.thread || null,
    })
  }
  const notifyActiveProjectPathChanged = (nextPath = '') => {
    const normalized = normalizeAbsolutePath(nextPath)
    activeProjectPath = normalized
    if (typeof onActiveProjectPathChanged !== 'function') return
    try {
      onActiveProjectPathChanged(normalized)
    } catch {
      // Non-fatal.
    }
  }

  handleVersioned(ipcMainImpl, 'workspace:list-projects', () => {
    return listProjects()
  })

  handleVersioned(ipcMainImpl, 'workspace:open-project', (event, { path: rawPath, notifyRenderer = true } = {}) => {
    // A blank path would resolve to the app's working folder.
    const projectPath = String(rawPath || '').trim()
    if (!projectPath) throw new Error('path is required')
    // A project is a folder that exists: a missing one would open, then every tool in it fails.
    let isFolder = false
    try { isFolder = fs.statSync(path.resolve(projectPath)).isDirectory() } catch { isFolder = false }
    if (!isFolder) throw new Error(`Folder not found: ${projectPath}`)
    const result = registerProject(projectPath)
    notifyActiveProjectPathChanged(result?.project?.path || '')
    if (notifyRenderer !== false) notifyWorkspaceActivation(event?.sender, 'open-project', result)
    return result
  })

  handleVersioned(ipcMainImpl, 'workspace:project-folder-status', async () => ({
    missingProjectIds: await listMissingProjectIds(),
  }))

  handleVersioned(ipcMainImpl, 'workspace:locate-project', async (event, { projectId, title } = {}) => {
    if (!projectId) throw new Error('projectId is required')
    const hasActiveWork = async () => (
      await getWorkspaceDisposalImpact({ scope: 'project', projectId, runRegistry, backgroundJobs })
    ).requiresStop
    if (await hasActiveWork()) return { ok: false, error: 'active_work' }
    const parent = BrowserWindow?.fromWebContents?.(event.sender)
    const config = { title: String(title || '').slice(0, 120), properties: ['openDirectory'] }
    const choice = parent ? await dialogImpl.showOpenDialog(parent, config) : await dialogImpl.showOpenDialog(config)
    if (choice.canceled || !choice.filePaths?.[0]) return { ok: false, canceled: true }
    // Work may have started while the picker was open.
    if (await hasActiveWork()) return { ok: false, error: 'active_work' }
    const result = relocateProject(projectId, choice.filePaths[0])
    if (result.ok && sameAbsolutePath(result.previousPath, activeProjectPath)) {
      notifyActiveProjectPathChanged(result.project.path)
    }
    return result
  })

  handleVersioned(ipcMainImpl, 'workspace:set-active-project', (event, { projectId, notifyRenderer = true } = {}) => {
    if (!projectId) throw new Error('projectId is required')
    const result = setActiveProject(projectId)
    notifyActiveProjectPathChanged(result?.project?.path || '')
    if (notifyRenderer !== false) notifyWorkspaceActivation(event?.sender, 'set-active-project', result)
    return result
  })

  handleVersioned(ipcMainImpl, 'workspace:clear-active-project', (event, { notifyRenderer = true } = {}) => {
    const result = { project: null, activeThread: null }
    notifyActiveProjectPathChanged('')
    if (notifyRenderer !== false) notifyWorkspaceActivation(event?.sender, 'clear-active-project', result)
    return result
  })

  handleVersioned(ipcMainImpl, 'workspace:list-threads', (_event, { projectId } = {}) => {
    if (!projectId) return []
    return listThreads(projectId)
  })

  handleVersioned(ipcMainImpl, 'workspace:search-thread-text', (_event, { query } = {}) => searchThreadText(query))
  handleVersioned(ipcMainImpl, 'workspace:read-thread-text', (_event, { threadId } = {}) => readThreadText(threadId))

  handleVersioned(ipcMainImpl, 'workspace:create-thread', (event, { projectId, title, titleSource, notifyRenderer = true } = {}) => {
    if (!projectId) throw new Error('projectId is required')
    const result = createThread(projectId, title, { titleSource })
    if (notifyRenderer !== false) notifyWorkspaceActivation(event?.sender, 'create-thread', result)
    return result
  })

  handleVersioned(ipcMainImpl, 'workspace:auto-title-thread', (_event, { projectId, threadId, prompt } = {}) => {
    if (!projectId || !threadId) throw new Error('projectId and threadId are required')
    return autoTitleThread(projectId, threadId, prompt)
  })

  handleVersioned(ipcMainImpl, 'workspace:set-active-thread', (event, { projectId, threadId, notifyRenderer = true } = {}) => {
    if (!projectId || !threadId) throw new Error('projectId and threadId are required')
    const result = setActiveThread(projectId, threadId)
    if (notifyRenderer !== false) notifyWorkspaceActivation(event?.sender, 'set-active-thread', result)
    return result
  })

  handleVersioned(ipcMainImpl, 'workspace:acknowledge-thread-activity', (_event, { threadId, acknowledgedAt } = {}) => {
    if (!threadId) throw new Error('threadId is required')
    return acknowledgeThreadActivity(threadId, acknowledgedAt)
  })

  handleVersioned(ipcMainImpl, 'workspace:set-thread-route', (_event, { threadId, provider, model } = {}) => {
    if (!threadId) throw new Error('threadId is required')
    return setThreadRoute(threadId, provider, model)
  })

  // A thread's permission mode: the one picked for it, or the default in settings.
  handleVersioned(ipcMainImpl, 'workspace:get-thread-permission-mode', (_event, { threadId } = {}) => {
    if (!threadId) throw new Error('threadId is required')
    return { permissionMode: resolveThreadPermissionMode(threadId), picked: Boolean(readThreadPermissionModePick(threadId)) }
  })

  handleVersioned(ipcMainImpl, 'workspace:set-thread-permission-mode', (_event, { threadId, permissionMode } = {}) => {
    if (!threadId) throw new Error('threadId is required')
    const saved = saveThreadPermissionModePick(threadId, permissionMode)
    if (saved === 'full_access') releaseApprovalsForFullAccess(threadId)
    return { permissionMode: saved, picked: true }
  })

  handleVersioned(ipcMainImpl, 'workspace:rename-thread', (_event, { projectId, threadId, title } = {}) => {
    if (!projectId || !threadId) throw new Error('projectId and threadId are required')
    return renameThread(projectId, threadId, title)
  })

  handleVersioned(ipcMainImpl, 'workspace:list-timeline', (_event, { threadId, limit, afterEventId } = {}) => {
    if (!threadId) return []
    return listTimeline(threadId, { limit, afterEventId }).map(toRendererTimelineEvent)
  })

  handleVersioned(ipcMainImpl, 'workspace:export-thread', async (event, { threadId, options } = {}) => {
    if (!threadId) throw new Error('threadId is required')
    const payload = await exportThread(threadId, options || {})
    if (options?.saveToFile !== true) return payload
    return saveThreadExportFile(payload, {
      title: String(options.dialogTitle || '').slice(0, 200),
      showSaveDialog: (config) => {
        const parent = BrowserWindow?.fromWebContents?.(event.sender)
        return parent ? dialogImpl.showSaveDialog(parent, config) : dialogImpl.showSaveDialog(config)
      },
    })
  })

  handleVersioned(ipcMainImpl, 'workspace:choose-thread-import', (event, { title } = {}) => readThreadImportFile({
    title: String(title || '').slice(0, 200),
    showOpenDialog: (config) => {
      const parent = BrowserWindow?.fromWebContents?.(event.sender)
      return parent ? dialogImpl.showOpenDialog(parent, config) : dialogImpl.showOpenDialog(config)
    },
  }))

  handleVersioned(ipcMainImpl, 'workspace:import-thread', async (_event, { projectId, payload, importedTitle } = {}) => {
    if (!projectId) throw new Error('projectId is required')
    return await importThread(projectId, payload || {}, { importedTitle })
  })

  handleVersioned(ipcMainImpl, 'workspace:get-disposal-impact', (_event, payload = {}) => {
    return getWorkspaceDisposalImpact({ ...payload, runRegistry, backgroundJobs })
  })

  handleVersioned(ipcMainImpl, 'workspace:stop-active-work', async (_event, payload = {}) => {
    return await settleWorkspaceScope({ ...payload, runRegistry, backgroundJobs })
  })

  handleVersioned(ipcMainImpl, 'workspace:delete-thread', async (_event, { threadId, stopActive } = {}) => {
    if (!threadId) throw new Error('threadId is required')
    const result = await disposeWorkspaceScope({
      runRegistry,
      backgroundJobs,
      scope: 'thread',
      threadId,
      stopActive,
      mutate: () => deleteThread(threadId),
    })
    if (!result?.ok) return result
    if (typeof onThreadDisposed === 'function') {
      try {
        await onThreadDisposed({
          scope: 'thread',
          action: 'delete-thread',
          threadId: String(threadId || '').trim(),
          projectId: String(result?.projectId || '').trim(),
          result,
        })
      } catch {
        // Non-fatal.
      }
    }
    return result
  })

  handleVersioned(ipcMainImpl, 'workspace:remove-project', async (_event, { projectId, stopActive } = {}) => {
    if (!projectId) throw new Error('projectId is required')
    const result = await disposeWorkspaceScope({
      runRegistry,
      backgroundJobs,
      scope: 'project',
      projectId,
      stopActive,
      mutate: () => removeProject(projectId),
    })
    if (!result?.ok) return result
    const deletedPath = String(result?.deletedProjectPath || '').trim()
    if (deletedPath && sameAbsolutePath(deletedPath, activeProjectPath)) {
      notifyActiveProjectPathChanged('')
    }
    if (typeof onWorkspaceReset === 'function') {
      try {
        await onWorkspaceReset({
          scope: 'project',
          action: 'remove-project',
          projectId: String(projectId || '').trim(),
          projectPath: deletedPath,
          result,
        })
      } catch {
        // Non-fatal.
      }
    }
    return result
  })
}
