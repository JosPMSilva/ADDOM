import { app, clipboard, ClipboardItem, dialog, ipcMain, nativeImage, Notification, powerMonitor, session, shell } from 'electron'
import fs from 'node:fs/promises'
import path from 'node:path'
import { registerAttentionNotifications } from './attention-notification.mjs'
import { registerVaultHandlers }    from './ipc-handlers/vault.mjs'
import { registerChatHandlers }     from './ipc-handlers/chat.mjs'
import { registerInstructionHandlers } from './ipc-handlers/instructions.mjs'
import { registerArtifactHandlers } from './ipc-handlers/artifacts.mjs'
import { registerFileHandlers }     from './ipc-handlers/file.mjs'
import { registerDocumentHandlers } from './ipc-handlers/documents.mjs'
import { registerEditorServiceHandlers } from './ipc-handlers/editor-service.mjs'
import { registerEditorCompletionHandlers } from './ipc-handlers/editor-completion.mjs'
import { registerUpdaterHandlers }  from './ipc-handlers/updater.mjs'
import { registerSettingsHandlers } from './ipc-handlers/settings.mjs'
import { registerThemeFileHandlers } from './ipc-handlers/theme-file-handlers.mjs'
import { registerStartupNoticeHandlers } from './ipc-handlers/startup-notices.mjs'
import { registerProcessHandlers }  from './ipc-handlers/processes.mjs'
import { registerTerminalSessionHandlers } from './ipc-handlers/terminal-session.mjs'
import { registerTerminalSessionArchiveHandlers } from './ipc-handlers/terminal-session-archive.mjs'
import { registerWorkspaceHandlers } from './ipc-handlers/workspace.mjs'
import { registerAgentHandlers } from './ipc-handlers/agents.mjs'
import { registerSkillHandlers } from './ipc-handlers/skills.mjs'
import { registerPipelineHandlers } from './ipc-handlers/pipelines.mjs'
import { registerAttachmentHandlers } from './ipc-handlers/attachments.mjs'
import { registerLocalDataHandlers } from './ipc-handlers/local-data.mjs'
import { registerOpenAIAssetHandlers } from './ipc-handlers/openai-assets.mjs'
import { registerOpenAIMcpHandlers } from './ipc-handlers/openai-mcp.mjs'
import { registerOpenAIPlanHandlers } from './ipc-handlers/openai-plan.mjs'
import { registerAgentRunHandlers } from './ipc-handlers/agent-runs.mjs'
import { registerGitHandlers } from './ipc-handlers/git.mjs'
import { registerBrowserPreviewHandlers } from './ipc-handlers/browser-preview.mjs'
import { closeAllBrowserTools, closeBrowserTool, configureBrowserTabStore, forgetBrowserThread, registerNativeBrowserHost } from './tools/browser-tool.mjs'
import { createBrowserTabStore } from './tools/browser-tab-store.mjs'
import { clearSavedBrowserPartition, clearSavedBrowserPartitions, createNativeBrowserHost } from './tools/browser-native-host.mjs'
import { updateBrowserUserSettings } from './tools/browser-user-settings.mjs'
import { getSettings } from './settings.mjs'
import { appendEvent, listProjects, resolveWorkspaceProjectPath } from './workspace/workspace-store.mjs'
import * as browserContextHost from './tools/browser-tool.mjs'
import * as browserContextTabs from './tools/browser-tool-tabs.mjs'
import { configureBrowserContextHost } from './tools/browser-context-host.mjs'
import { loadBrowserSnapshots, saveBrowserSnapshots } from './tools/browser-snapshot-store.mjs'
import { createBrowserContextWiring } from './tools/browser-context-wiring.mjs'
import { registerAutomationHandlers } from './ipc-handlers/automations.mjs'
import { registerAutomations } from './automations/automations.mjs'
import { createAutomationTurnAdapter } from './automations/automation-turn-adapter.mjs'
import { keyStoreRead } from './vault-startup.mjs'
import { createWorkspaceBackgroundJobs } from './ipc-handlers/workspace-background-jobs.mjs'
import { clearBackgroundJobNotices, clearProjectBackgroundJobNotices, detachDeletedThreadBackgroundJobs, forgetFinishedBackgroundJobs, listBackgroundCommands, recoverBackgroundCommands, stopBackgroundCommand } from './tools/command-tools-background.mjs'
import { onVersioned, handleVersioned, sendVersioned } from './ipc/ipc-versioning.mjs'
import { validateExternalHttpUrl, validateOpenDirectoryPath, validateOpenProjectPagePath } from './utils/shell-open-guards.mjs'
import { getEditorLanguageServiceManager } from './editor/editor-language-service-manager.mjs'
import { getProcessTerminalRuntimeHealth } from './tools/terminal-session-runtime-health.mjs'
import { ensureAdvancedConfigBootstrap } from './advanced-config.mjs'
import { getNativeDialogStrings } from './native-dialog-locale.mjs'

export function registerMainProcessIpcHandlers({
  getMainWindow,
  isPackagedSmoke,
  terminalSessionManager,
  workspaceFileWatcher,
  attachmentTempDir,
  prepareForExit,
  logStartupEvent,
  setRendererStartupReady,
  tryFinishStartupTransition,
  resolveLegalDocumentPath,
  onUiLocaleChange,
  onHiddenToTray,
} = {}) {
  registerVaultHandlers()
  const chatRunRegistry = registerChatHandlers()
  registerInstructionHandlers()
  registerArtifactHandlers()
  registerFileHandlers()
  registerDocumentHandlers({ listProjects })
  registerEditorServiceHandlers()
  registerEditorCompletionHandlers()
  const disposeUpdater = registerUpdaterHandlers({
    getMainWindow,
    chatRunRegistry,
    terminalSessionManager,
    prepareForExit,
    isPackaged: isPackagedSmoke ? false : undefined,
  })
  ensureAdvancedConfigBootstrap()
  registerSettingsHandlers({ onUiLocaleChange })
  registerThemeFileHandlers()
  registerStartupNoticeHandlers({ shell })
  registerProcessHandlers()
  const terminalSessionHandlers = registerTerminalSessionHandlers({
    sessionManager: terminalSessionManager,
  })
  registerTerminalSessionArchiveHandlers()
  const backgroundJobs = createWorkspaceBackgroundJobs({
    resolveProjectPath: resolveWorkspaceProjectPath,
    recover: recoverBackgroundCommands,
    list: listBackgroundCommands,
    stop: stopBackgroundCommand,
  })
  const automations = registerAutomations({
    turns: createAutomationTurnAdapter({ getMainWindow, runRegistry: chatRunRegistry, backgroundJobs, terminalSessionManager }),
    keysReady: keyStoreRead,
    onWake: (listener) => powerMonitor.on('resume', listener),
    send: (channel, payload) => {
      const window = getMainWindow()
      if (window && !window.isDestroyed()) sendVersioned(window.webContents, channel, payload)
    },
  })
  registerAutomationHandlers({ ipcMain, runner: automations.runner, onChange: automations.onChange })
  registerWorkspaceHandlers({
    runRegistry: chatRunRegistry,
    backgroundJobs,
    onActiveProjectPathChanged: (projectPath = '') => {
      workspaceFileWatcher.setProjectPath(projectPath)
      getEditorLanguageServiceManager().handleActiveWorkspaceChanged(projectPath)
    },
    onThreadDisposed: async ({ action = '', threadId } = {}) => {
      const normalizedThreadId = String(threadId || '').trim()
      automations.onChange()
      if (normalizedThreadId) {
        terminalSessionManager.closeSessionsForThread(normalizedThreadId, {
          archive: String(action || '').trim() !== 'delete-thread',
          closedBy: 'workspace_reset',
        })
        await closeBrowserTool({ threadId: normalizedThreadId })
        if (String(action || '').trim() === 'delete-thread') {
          detachDeletedThreadBackgroundJobs(normalizedThreadId)
          clearBackgroundJobNotices(normalizedThreadId)
          forgetFinishedBackgroundJobs({ threadId: normalizedThreadId })
          await forgetBrowserThread({ threadId: normalizedThreadId })
          await clearSavedBrowserPartition(normalizedThreadId).catch(() => {})
        }
      }
    },
    onWorkspaceReset: async ({ scope = '', projectPath = '' } = {}) => {
      const normalizedScope = String(scope || '').trim().toLowerCase()
      const normalizedProjectPath = String(projectPath || '').trim()
      if (normalizedScope === 'project' && normalizedProjectPath) {
        clearProjectBackgroundJobNotices(normalizedProjectPath)
        forgetFinishedBackgroundJobs({ projectRoot: normalizedProjectPath })
        terminalSessionManager.closeSessionsForProject(normalizedProjectPath, {
          closedBy: 'workspace_reset',
        })
      } else {
        terminalSessionManager.closeAllSessions({
          closedBy: 'workspace_reset',
        })
      }
      await closeAllBrowserTools()
      automations.onChange()
    },
  })
  registerAgentHandlers()
  registerSkillHandlers()
  registerPipelineHandlers()
  registerAttachmentHandlers({
    clipboard,
    ClipboardItem,
    dialog,
    getDialogStrings: getNativeDialogStrings,
    getMainWindow,
    ipcMain,
    nativeImage,
    shell,
  })
  registerLocalDataHandlers({
    getElectronSession: () => session.defaultSession,
    getTempAttachmentPath: () => attachmentTempDir,
    beforeReset: prepareForExit,
  })
  registerOpenAIPlanHandlers()
  registerAgentRunHandlers({ ipcMain })
  registerOpenAIAssetHandlers()
  registerOpenAIMcpHandlers()
  registerGitHandlers(undefined, { runRegistry: chatRunRegistry })
  // Browser sessions render natively in the preview pane, over the main window.
  updateBrowserUserSettings(getSettings().browser)
  registerNativeBrowserHost((options) => createNativeBrowserHost({ ...options, window: getMainWindow() }))
  configureBrowserTabStore(createBrowserTabStore({ file: path.join(app.getPath('userData'), 'browser-tabs.json') }))
  configureBrowserContextHost(createBrowserContextWiring({ host: { ...browserContextHost, ...browserContextTabs }, appendEvent,
    snapshotStore: { load: loadBrowserSnapshots, save: saveBrowserSnapshots } }))
  registerBrowserPreviewHandlers({ ipcMain, getMainWindow, clearSavedData: clearSavedBrowserPartitions, listProjects })

  handleVersioned(ipcMain, 'clipboard:readText', () => clipboard.readText())
  handleVersioned(ipcMain, 'clipboard:writeText', (_event, value = '') => {
    clipboard.writeText(String(value ?? ''))
    return true
  })

  // Window controls (custom titlebar)
  onVersioned(ipcMain, 'window:minimize', () => getMainWindow()?.minimize())
  onVersioned(ipcMain, 'window:maximize', () => {
    if (getMainWindow()?.isMaximized()) getMainWindow().unmaximize()
    else getMainWindow()?.maximize()
  })
  handleVersioned(ipcMain, 'window:is-maximized', () => getMainWindow()?.isMaximized() === true)
  // Close hides to the tray, not quit; the first time, the tray says so.
  onVersioned(ipcMain, 'window:close', () => {
    const window = getMainWindow()
    if (!window) return
    window.hide()
    onHiddenToTray?.()
  })
  registerAttentionNotifications({ ipcMain, app, Notification, getMainWindow })
  onVersioned(ipcMain, 'app:startup-ready', () => {
    setRendererStartupReady()
    if (!isPackagedSmoke) void automations.start()
    logStartupEvent('renderer.startup-ready-ipc')
    tryFinishStartupTransition()
  })


  handleVersioned(ipcMain, 'terminal:runtime-health', async () => {
    return await getProcessTerminalRuntimeHealth()
  })

  // Project folder selection
  handleVersioned(ipcMain, 'dialog:openFolder', async (_event, { title } = {}) => {
    // The renderer passes the title in the interface language; the main process has no translations.
    const localizedTitle = typeof title === 'string' ? title.trim().slice(0, 120) : ''
    const result = await dialog.showOpenDialog(getMainWindow(), {
      properties: ['openDirectory'],
      title: localizedTitle || 'Select Project Folder',
    })
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths[0]
  })

  handleVersioned(ipcMain, 'dialog:openFiles', async (_event, { title } = {}) => {
    const localizedTitle = typeof title === 'string' ? title.trim().slice(0, 120) : ''
    const result = await dialog.showOpenDialog(getMainWindow(), {
      properties: ['openFile', 'multiSelections'],
      title: localizedTitle || 'Select Files',
    })
    if (result.canceled || result.filePaths.length === 0) return []
    return result.filePaths
  })

  // Open a path in the OS file explorer
  handleVersioned(ipcMain, 'shell:openPath', async (_event, folderPath) => {
    const allowedProjectPaths = listProjects().map((project) => String(project?.path || '').trim()).filter(Boolean)
    const validation = await validateOpenDirectoryPath(folderPath, allowedProjectPaths)
    if (!validation.ok) return validation

    const openError = await shell.openPath(validation.path)
    if (openError) return { ok: false, error: String(openError) }
    return { ok: true, path: validation.path }
  })

  // A web page from a project opens in the system's default app for it, normally the browser.
  handleVersioned(ipcMain, 'shell:openProjectPage', async (_event, filePath) => {
    const allowedProjectPaths = listProjects().map((project) => String(project?.path || '').trim()).filter(Boolean)
    const validation = await validateOpenProjectPagePath(filePath, allowedProjectPaths)
    if (!validation.ok) return validation
    const openError = await shell.openPath(validation.path)
    return openError ? { ok: false, error: String(openError) } : { ok: true, path: validation.path }
  })

  // Open a URL in the default OS browser
  handleVersioned(ipcMain, 'shell:openExternal', async (_event, url) => {
    const validation = validateExternalHttpUrl(url)
    if (!validation.ok) return validation
    await shell.openExternal(validation.url)
    return { ok: true }
  })

  handleVersioned(ipcMain, 'app:openLegalDocument', async (_event, documentId) => {
    const resolved = resolveLegalDocumentPath(documentId)
    if (!resolved.ok) return resolved
    try {
      await fs.access(resolved.absolutePath)
    } catch {
      return {
        ok: false,
        error: 'legal_document_not_found',
        documentId: resolved.documentId,
        path: resolved.absolutePath,
      }
    }

    const openError = await shell.openPath(resolved.absolutePath)
    if (openError) {
      return {
        ok: false,
        error: String(openError),
        documentId: resolved.documentId,
        path: resolved.absolutePath,
      }
    }
    return {
      ok: true,
      documentId: resolved.documentId,
      path: resolved.absolutePath,
    }
  })

  return {
    ...terminalSessionHandlers,
    chatRunRegistry,
    dispose() {
      disposeUpdater()
      terminalSessionHandlers.dispose?.()
    },
  }
}
