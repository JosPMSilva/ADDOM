import { handleVersioned } from '../ipc/ipc-versioning.mjs'
import { getManagedAgentRuntimeIfActive } from '../agents/managed-agent-runtime-singleton.mjs'
import { ipcMain } from '../electron-api.mjs'
import { isRegisteredProjectPath } from '../workspace/registered-project.mjs'
import {
  commitGitStaged,
  discardGitHunk,
  discardGitLines,
  getGitFileDiff,
  getGitHeaderStatus,
  getGitRepositoryStatus,
  keepGitConflictSide,
  markGitResolved,
  restoreGitFile,
  setGitFilesStaged,
  stageGitAll,
  stageGitFile,
  stageGitLines,
  stageGitHunk,
  unstageGitFile,
  unstageGitAll,
  unstageGitHunk,
  unstageGitLines,
} from '../tools/git-tools.mjs'
import { readGitHeadBranch } from '../tools/git-tools-core.mjs'
import { abortGitOperation, continueGitOperation, dropGitStash, readOperation, skipGitCommit } from '../tools/git-tools-operation-finish.mjs'
import {
  createGitBranch,
  listGitBranches,
  pathsOverlap,
  readRepoRoot,
  REPO_BUSY_MESSAGE,
  switchGitBranch,
} from '../tools/git-tools-branches.mjs'
import { resolveWorkspaceProjectPath } from '../workspace/workspace-store.mjs'

function readProjectFolder(payload = {}) {
  return String(payload?.projectFolder || '').trim()
}

function readFilePath(payload = {}) {
  return String(payload?.filePath || payload?.path || '').trim()
}

function readPreviousFilePath(payload = {}) {
  return String(payload?.previousFilePath || payload?.previousPath || '').trim()
}

function readHunkId(payload = {}) {
  return String(payload?.hunkId || '').trim()
}

function readScope(payload = {}) {
  return String(payload?.scope || '').trim().toLowerCase() === 'staged' ? 'staged' : 'unstaged'
}

function readLineSelection(payload = {}) {
  const startLine = Number(payload?.startLine || payload?.startLineNumber || 0)
  const endLine = Number(payload?.endLine || payload?.endLineNumber || 0)
  return {
    startLine: Number.isFinite(startLine) ? Math.max(0, Math.trunc(startLine)) : 0,
    endLine: Number.isFinite(endLine) ? Math.max(0, Math.trunc(endLine)) : 0,
  }
}

// A repository is busy while a chat turn runs, or an agent's reviewed changes are being applied, in any
// project that is it, inside it, or holds it: a branch switch or an abort would change files in use.
export function createRepoBusyCheck({ runRegistry, resolveProjectPath = resolveWorkspaceProjectPath,
  listApplyingRoots = () => getManagedAgentRuntimeIfActive()?.mergeQueue?.applyingRoots() || [] } = {}) {
  return async (repoRoot = '') => {
    if (listApplyingRoots().some((root) => pathsOverlap(root, repoRoot))) return true
    const runs = typeof runRegistry?.list === 'function' ? runRegistry.list() : []
    return runs.some((run) => pathsOverlap(resolveProjectPath({ projectId: run?.projectId, threadId: run?.threadId }), repoRoot))
  }
}

export function registerGitHandlers(ipcMainImpl = ipcMain, { listProjectsImpl, runRegistry } = {}) {
  const isRepoBusy = createRepoBusyCheck({ runRegistry })
  const refuseWhileBusy = async (projectFolder) => {
    const repoRoot = await readRepoRoot(projectFolder)
    return repoRoot && await isRepoBusy(repoRoot) ? { ok: false, error: 'repo_busy', message: REPO_BUSY_MESSAGE } : null
  }
  // Every Git channel acts on a folder named by the renderer; only registered projects qualify.
  const handle = (channel, fn) => handleVersioned(ipcMainImpl, channel, async (event, payload = {}) => {
    const projectFolder = readProjectFolder(payload)
    if (projectFolder && !isRegisteredProjectPath(projectFolder, listProjectsImpl)) {
      return { ok: false, error: 'project_not_registered' }
    }
    return fn(event, payload)
  })

  handle('git:getHeaderStatus', async (_event, payload = {}) => {
    const projectFolder = readProjectFolder(payload)
    if (!projectFolder) return { ok: false, error: 'no_project_folder' }
    try {
      // `busy` tells the panel which actions wait, with the same check that refuses them.
      const [status, busy] = await Promise.all([getGitHeaderStatus(projectFolder), refuseWhileBusy(projectFolder)])
      return status.ok ? { ...status, busy: Boolean(busy) } : status
    } catch (error) {
      return {
        ok: false,
        error: 'git_error',
        message: String(error?.message || error || 'git_get_header_status_failed'),
      }
    }
  })

  handle('git:getFileDiff', async (_event, payload = {}) => {
    const projectFolder = readProjectFolder(payload)
    const filePath = readFilePath(payload)
    const scope = readScope(payload)
    if (!projectFolder) return { ok: false, error: 'no_project_folder' }
    if (!filePath) return { ok: false, error: 'no_file_path' }
    try {
      return await getGitFileDiff(projectFolder, { filePath, scope })
    } catch (error) {
      return {
        ok: false,
        error: 'git_error',
        message: String(error?.message || error || 'git_get_file_diff_failed'),
      }
    }
  })

  handle('git:getRepositoryStatus', async (_event, payload = {}) => {
    const projectFolder = readProjectFolder(payload)
    if (!projectFolder) return { ok: false, error: 'no_project_folder' }
    try {
      return await getGitRepositoryStatus(projectFolder)
    } catch (error) {
      return {
        ok: false,
        error: 'git_error',
        message: String(error?.message || error || 'git_get_repository_status_failed'),
      }
    }
  })

  handle('git:stageHunk', async (_event, payload = {}) => {
    const projectFolder = readProjectFolder(payload)
    const filePath = readFilePath(payload)
    const hunkId = readHunkId(payload)
    if (!projectFolder) return { ok: false, error: 'no_project_folder' }
    if (!filePath) return { ok: false, error: 'no_file_path' }
    if (!hunkId) return { ok: false, error: 'no_hunk_id' }
    try {
      return await stageGitHunk(projectFolder, { filePath, hunkId })
    } catch (error) {
      return {
        ok: false,
        error: 'git_error',
        message: String(error?.message || error || 'git_stage_hunk_failed'),
      }
    }
  })

  handle('git:discardHunk', async (_event, payload = {}) => {
    const projectFolder = readProjectFolder(payload)
    const filePath = readFilePath(payload)
    const hunkId = readHunkId(payload)
    if (!projectFolder) return { ok: false, error: 'no_project_folder' }
    if (!filePath) return { ok: false, error: 'no_file_path' }
    if (!hunkId) return { ok: false, error: 'no_hunk_id' }
    try {
      return await discardGitHunk(projectFolder, { filePath, hunkId })
    } catch (error) {
      return {
        ok: false,
        error: 'git_error',
        message: String(error?.message || error || 'git_discard_hunk_failed'),
      }
    }
  })

  handle('git:unstageHunk', async (_event, payload = {}) => {
    const projectFolder = readProjectFolder(payload)
    const filePath = readFilePath(payload)
    const hunkId = readHunkId(payload)
    if (!projectFolder) return { ok: false, error: 'no_project_folder' }
    if (!filePath) return { ok: false, error: 'no_file_path' }
    if (!hunkId) return { ok: false, error: 'no_hunk_id' }
    try {
      return await unstageGitHunk(projectFolder, { filePath, hunkId })
    } catch (error) {
      return {
        ok: false,
        error: 'git_error',
        message: String(error?.message || error || 'git_unstage_hunk_failed'),
      }
    }
  })

  handle('git:restoreFile', async (_event, payload = {}) => {
    const projectFolder = readProjectFolder(payload)
    const filePath = readFilePath(payload)
    if (!projectFolder) return { ok: false, error: 'no_project_folder' }
    if (!filePath) return { ok: false, error: 'no_file_path' }
    try {
      return await restoreGitFile(projectFolder, { filePath })
    } catch (error) {
      return {
        ok: false,
        error: 'git_error',
        message: String(error?.message || error || 'git_restore_file_failed'),
      }
    }
  })

  handle('git:stageFile', async (_event, payload = {}) => {
    const projectFolder = readProjectFolder(payload)
    const filePath = readFilePath(payload)
    const previousFilePath = readPreviousFilePath(payload)
    if (!projectFolder) return { ok: false, error: 'no_project_folder' }
    if (!filePath) return { ok: false, error: 'no_file_path' }
    try {
      return await stageGitFile(projectFolder, { filePath, previousFilePath })
    } catch (error) {
      return {
        ok: false,
        error: 'git_error',
        message: String(error?.message || error || 'git_stage_file_failed'),
      }
    }
  })

  handle('git:unstageFile', async (_event, payload = {}) => {
    const projectFolder = readProjectFolder(payload)
    const filePath = readFilePath(payload)
    const previousFilePath = readPreviousFilePath(payload)
    if (!projectFolder) return { ok: false, error: 'no_project_folder' }
    if (!filePath) return { ok: false, error: 'no_file_path' }
    try {
      return await unstageGitFile(projectFolder, { filePath, previousFilePath })
    } catch (error) {
      return {
        ok: false,
        error: 'git_error',
        message: String(error?.message || error || 'git_unstage_file_failed'),
      }
    }
  })

  handle('git:keepConflictSide', async (_event, payload = {}) => {
    const projectFolder = readProjectFolder(payload)
    const filePath = readFilePath(payload)
    if (!projectFolder) return { ok: false, error: 'no_project_folder' }
    if (!filePath) return { ok: false, error: 'no_file_path' }
    try {
      const busy = await refuseWhileBusy(projectFolder)
      if (busy) return busy
      return await keepGitConflictSide(projectFolder, {
        filePath,
        index: Number(payload?.index),
        choice: String(payload?.choice || '').trim(),
        hash: String(payload?.hash || '').trim(),
      })
    } catch (error) {
      return { ok: false, error: 'git_error', message: String(error?.message || error || 'git_keep_conflict_side_failed') }
    }
  })

  handle('git:markResolved', async (_event, payload = {}) => {
    const projectFolder = readProjectFolder(payload)
    const filePath = readFilePath(payload)
    if (!projectFolder) return { ok: false, error: 'no_project_folder' }
    if (!filePath) return { ok: false, error: 'no_file_path' }
    try {
      const choice = String(payload?.choice || '').trim()
      // Keeping the file only stages it; every other choice rewrites or removes it.
      const busy = choice && choice !== 'keep' ? await refuseWhileBusy(projectFolder) : null
      if (busy) return busy
      return await markGitResolved(projectFolder, {
        filePath,
        choice,
        stamp: String(payload?.stamp || ''),
        force: payload?.force === true,
      })
    } catch (error) {
      return {
        ok: false,
        error: 'git_error',
        message: String(error?.message || error || 'git_mark_resolved_failed'),
      }
    }
  })

  // The operation's own ending: Git's next step, a skip, an abort, or the drop a conflicted stash pop leaves.
  const FINISH_ACTIONS = { continue: continueGitOperation, skip: skipGitCommit, abort: abortGitOperation, drop_stash: dropGitStash }
  handle('git:finishOperation', async (_event, payload = {}) => {
    const projectFolder = readProjectFolder(payload)
    const run = FINISH_ACTIONS[String(payload?.action || '').trim()]
    if (!projectFolder) return { ok: false, error: 'no_project_folder' }
    if (!run) return { ok: false, error: 'unknown_action' }
    try {
      return await refuseWhileBusy(projectFolder) || await run(projectFolder, {
        operationId: String(payload?.operationId || ''),
        stashId: String(payload?.stashId || ''),
      })
    } catch (error) {
      return { ok: false, error: 'git_error', message: String(error?.message || error || 'git_finish_operation_failed') }
    }
  })

  handle('git:listBranches', async (_event, payload = {}) => {
    const projectFolder = readProjectFolder(payload)
    if (!projectFolder) return { ok: false, error: 'no_project_folder' }
    try {
      const listed = await listGitBranches(projectFolder)
      return listed.ok ? { ...listed, busy: await isRepoBusy(listed.repoRoot) } : listed
    } catch (error) {
      return { ok: false, error: 'git_error', message: String(error?.message || error || 'git_list_branches_failed') }
    }
  })

  handle('git:switchBranch', async (_event, payload = {}) => {
    const projectFolder = readProjectFolder(payload)
    if (!projectFolder) return { ok: false, error: 'no_project_folder' }
    try {
      return await switchGitBranch(projectFolder, { name: String(payload?.name || ''), isRepoBusy })
    } catch (error) {
      return { ok: false, error: 'git_error', message: String(error?.message || error || 'git_switch_branch_failed') }
    }
  })

  handle('git:createBranch', async (_event, payload = {}) => {
    const projectFolder = readProjectFolder(payload)
    if (!projectFolder) return { ok: false, error: 'no_project_folder' }
    try {
      return await createGitBranch(projectFolder, { name: String(payload?.name || ''), isRepoBusy })
    } catch (error) {
      return { ok: false, error: 'git_error', message: String(error?.message || error || 'git_create_branch_failed') }
    }
  })

  handle('git:stageAll', async (_event, payload = {}) => {
    const projectFolder = readProjectFolder(payload)
    if (!projectFolder) return { ok: false, error: 'no_project_folder' }
    try {
      return await stageGitAll(projectFolder, { only: String(payload?.only || '').trim() })
    } catch (error) {
      return {
        ok: false,
        error: 'git_error',
        message: String(error?.message || error || 'git_stage_all_failed'),
      }
    }
  })

  handle('git:setFilesStaged', async (_event, payload = {}) => {
    const projectFolder = readProjectFolder(payload)
    const files = (Array.isArray(payload?.files) ? payload.files : []).map((file) => String(file || '').trim()).filter(Boolean)
    if (!projectFolder) return { ok: false, error: 'no_project_folder' }
    if (!files.length) return { ok: false, error: 'no_file_path' }
    try {
      return await setGitFilesStaged(projectFolder, { files, staged: payload?.staged === true })
    } catch (error) {
      return { ok: false, error: 'git_error', message: String(error?.message || error || 'git_set_files_staged_failed') }
    }
  })

  handle('git:unstageAll', async (_event, payload = {}) => {
    const projectFolder = readProjectFolder(payload)
    if (!projectFolder) return { ok: false, error: 'no_project_folder' }
    try {
      return await unstageGitAll(projectFolder)
    } catch (error) {
      return {
        ok: false,
        error: 'git_error',
        message: String(error?.message || error || 'git_unstage_all_failed'),
      }
    }
  })

  handle('git:stageLines', async (_event, payload = {}) => {
    const projectFolder = readProjectFolder(payload)
    const filePath = readFilePath(payload)
    const hunkId = readHunkId(payload)
    const lineSelection = readLineSelection(payload)
    if (!projectFolder) return { ok: false, error: 'no_project_folder' }
    if (!filePath) return { ok: false, error: 'no_file_path' }
    if (!lineSelection.startLine || !lineSelection.endLine) return { ok: false, error: 'no_line_selection' }
    try {
      return await stageGitLines(projectFolder, {
        filePath,
        hunkId,
        startLine: lineSelection.startLine,
        endLine: lineSelection.endLine,
      })
    } catch (error) {
      return {
        ok: false,
        error: 'git_error',
        message: String(error?.message || error || 'git_stage_lines_failed'),
      }
    }
  })

  handle('git:unstageLines', async (_event, payload = {}) => {
    const projectFolder = readProjectFolder(payload)
    const filePath = readFilePath(payload)
    const hunkId = readHunkId(payload)
    const lineSelection = readLineSelection(payload)
    if (!projectFolder) return { ok: false, error: 'no_project_folder' }
    if (!filePath) return { ok: false, error: 'no_file_path' }
    if (!lineSelection.startLine || !lineSelection.endLine) return { ok: false, error: 'no_line_selection' }
    try {
      return await unstageGitLines(projectFolder, {
        filePath,
        hunkId,
        startLine: lineSelection.startLine,
        endLine: lineSelection.endLine,
      })
    } catch (error) {
      return {
        ok: false,
        error: 'git_error',
        message: String(error?.message || error || 'git_unstage_lines_failed'),
      }
    }
  })

  handle('git:discardLines', async (_event, payload = {}) => {
    const projectFolder = readProjectFolder(payload)
    const filePath = readFilePath(payload)
    const hunkId = readHunkId(payload)
    const lineSelection = readLineSelection(payload)
    if (!projectFolder) return { ok: false, error: 'no_project_folder' }
    if (!filePath) return { ok: false, error: 'no_file_path' }
    if (!lineSelection.startLine || !lineSelection.endLine) return { ok: false, error: 'no_line_selection' }
    try {
      return await discardGitLines(projectFolder, {
        filePath,
        hunkId,
        startLine: lineSelection.startLine,
        endLine: lineSelection.endLine,
      })
    } catch (error) {
      return {
        ok: false,
        error: 'git_error',
        message: String(error?.message || error || 'git_discard_lines_failed'),
      }
    }
  })

  handle('git:commitStaged', async (_event, payload = {}) => {
    const projectFolder = readProjectFolder(payload)
    const message = String(payload?.message || '').trim()
    if (!projectFolder) return { ok: false, error: 'no_project_folder' }
    if (!message) return { ok: false, error: 'no_commit_message' }
    try {
      // Switched in a terminal since the panel last read it: the commit would land on the wrong branch.
      const shown = String(payload?.branch || '')
      const { branch } = await readGitHeadBranch(projectFolder)
      if (branch !== shown) {
        return { ok: false, error: 'branch_changed', message: `Nothing was committed: ${branch} is checked out now, not ${shown || 'the branch shown'}. Check the list, then commit again.` }
      }
      const before = await readOperation(projectFolder)
      // Committing one commit of a longer cherry-pick or revert lets Git go on with the rest.
      const goesOn = before.remaining > 0 && !before.paused
      const busy = goesOn ? await refuseWhileBusy(projectFolder) : null
      if (busy) return busy
      const committed = await commitGitStaged(projectFolder, { message })
      if (!committed.ok || !goesOn) return committed
      const { id } = await readOperation(projectFolder)
      return { ...committed, next: await continueGitOperation(projectFolder, { operationId: id }) }
    } catch (error) {
      return {
        ok: false,
        error: 'git_error',
        message: String(error?.message || error || 'git_commit_staged_failed'),
      }
    }
  })
}
