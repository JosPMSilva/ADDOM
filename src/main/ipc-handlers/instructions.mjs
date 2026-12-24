import { handleVersioned, sendVersioned } from '../ipc/ipc-versioning.mjs'
import { BrowserWindow, ipcMain } from '../electron-api.mjs'
import { getUserDataPath } from '../platform/electron-app.mjs'
import { getSettings } from '../settings.mjs'
import { resolveWorkspaceProjectPath } from '../workspace/workspace-store.mjs'
import { estimateTextTokens } from '../chat/token-utils.mjs'
import { resolveModelContextLimit } from '../../common/api-clients/model-context-limits.mjs'
import { restoreProviderReportedContextLimit } from '../chat/provider-reported-context-limit.mjs'
import { prepareLocalModelContext } from '../chat/local-model-context-refresh.mjs'
import { resolveProjectContextRoom } from '../chat/project-context-room.mjs'
import {
  formatProjectContextBaseline, PROJECT_CONTEXT_KEYS, PROJECT_CONTEXT_ROOM_SHARE, PROJECT_CONTEXT_WARN_LINES,
} from '../chat/project-context.mjs'
import { InstructionFileConflictError, readInstructionFile, writeInstructionFile } from '../chat/instruction-files.mjs'
import { onInstructionFileChange, readInstructionFileChange, recordInstructionFileChange } from '../chat/instruction-file-changes.mjs'

// The panel's view of the user's instruction files. The folder comes from ADDOM's own record of the
// project, never from the renderer; reading never changes what any thread was sent.

const lineCount = text => (text ? text.split('\n').length - (text.endsWith('\n') ? 1 : 0) : 0)

function folders({ projectId = '', threadId = '' } = {}, deps) {
  return { projectFolder: deps.resolveProjectPath({ projectId, threadId }), userDataPath: deps.getUserDataPath() }
}

// Who wrote the text on disk now: ADDOM's record while the file still has the revision it left,
// "outside" for any other text, nothing when ADDOM never wrote the file.
function lastChangeOf(file, readChange) {
  if (!file.exists) return null
  const change = readChange(file.path)
  if (!change) return null
  if (change.revision !== file.revision) return { actor: 'outside' }
  return { actor: change.actor, at: change.at, threadId: change.threadId || '', projectId: change.projectId || '', threadTitle: change.threadTitle || '' }
}

async function describe(key, where, readChange) {
  if (key !== 'global' && !where.projectFolder) return { key, available: false }
  try {
    const file = await readInstructionFile(key, where)
    return { ...file, available: true, lines: lineCount(file.text), tokens: file.exists ? estimateTextTokens(file.text) : 0,
      lastChange: lastChangeOf(file, readChange) }
  } catch (error) {
    return { key, available: true, error: String(error?.code || error?.message || error) }
  }
}

// The room before the thread compacts on the route the next reply will use; 0 when it is unknown.
function roomFor({ threadId = '', providerId = '', model = '', authMethod = '' } = {}, deps) {
  if (!providerId || !model) return 0
  const declared = resolveModelContextLimit(providerId, model, { authMethod })
  const modelContext = prepareLocalModelContext(providerId, restoreProviderReportedContextLimit(threadId, declared, { providerId, model, authMethod }))
  return resolveProjectContextRoom({ providerId, model, authMethod, modelContext,
    providerRuntimeSettings: deps.getSettings()?.providerRuntimeSettings || null })
}

export async function readInstructionFilesForPanel(request = {}, deps = {}) {
  deps = { resolveProjectPath: resolveWorkspaceProjectPath, getUserDataPath, getSettings, readChange: readInstructionFileChange, ...deps }
  const where = folders(request, deps)
  const files = await Promise.all(PROJECT_CONTEXT_KEYS.map(key => describe(key, where, deps.readChange)))
  // Measured as the turn measures it: the block the next reply carries.
  const loaded = Object.fromEntries(files.filter(file => file.exists && !file.error).map(file => [file.key, { text: file.text }]))
  const tokens = Object.keys(loaded).length ? estimateTextTokens(formatProjectContextBaseline(loaded)) : 0
  return {
    files,
    load: { files: Object.keys(loaded).length, tokens, roomTokens: roomFor(request, deps),
      warnShare: PROJECT_CONTEXT_ROOM_SHARE, warnLines: PROJECT_CONTEXT_WARN_LINES },
  }
}

export async function saveInstructionFileFromPanel({ key = '', content = '', expectedRevision = '', ...request } = {}, deps = {}) {
  deps = { resolveProjectPath: resolveWorkspaceProjectPath, getUserDataPath, recordChange: recordInstructionFileChange, ...deps }
  const where = folders(request, deps)
  if (!PROJECT_CONTEXT_KEYS.includes(key)) return { ok: false, error: 'unknown_file' }
  if (key !== 'global' && !where.projectFolder) return { ok: false, error: 'no_project' }
  try {
    const written = await writeInstructionFile(key, { ...where, content: String(content), expectedRevision: String(expectedRevision) })
    deps.recordChange({ filePath: written.path, revision: written.revision, actor: 'user' })
    return { ok: true, revision: written.revision, ...(written.git ? { git: written.git } : {}) }
  } catch (error) {
    if (error instanceof InstructionFileConflictError) return { ok: false, error: 'conflict', current: error.current }
    return { ok: false, error: String(error?.code || error?.message || error), message: String(error?.message || '') }
  }
}

export function registerInstructionHandlers({ ipcMainImpl = ipcMain } = {}) {
  handleVersioned(ipcMainImpl, 'instructions:read', (_event, request = {}) => readInstructionFilesForPanel(request))
  handleVersioned(ipcMainImpl, 'instructions:save', (_event, request = {}) => saveInstructionFileFromPanel(request))
  // Any write through ADDOM (the panel or update_instructions) tells open windows to re-read.
  onInstructionFileChange(() => {
    const windows = typeof BrowserWindow?.getAllWindows === 'function' ? BrowserWindow.getAllWindows() : []
    for (const win of windows) {
      if (win?.webContents && !win.webContents.isDestroyed()) sendVersioned(win.webContents, 'instructions:updated', {})
    }
  })
}
