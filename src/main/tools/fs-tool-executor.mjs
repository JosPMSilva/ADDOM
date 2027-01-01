import path from 'node:path'
import { assertDiskInspection, clearFileRevision, withFileMutationLocks } from './file-revision-context.mjs'
import { resolveToolPath } from './file-tools-path-utils.mjs'
import { resolveAddomDataGuard } from './addom-data-paths.mjs'
import { assertAgentToolOutsideAddomData } from './addom-data-guard.mjs'
import { applyArtifactRevision } from './artifact-apply-tool.mjs'
import { readArtifactRevision } from './artifact-read-tool.mjs'
import { fetchPage } from './web-fetch-tool.mjs'
import { browserAction } from './browser-tool.mjs'
import { normalizeApplyPatchInput, executeApplyPatchOperation } from './apply-patch-core.mjs'
import {
  createDirectory,
  deleteFile,
  editFile,
  fileOutline,
  findFiles,
  grepFile,
  listDirectory,
  readFile,
  renameFile,
  rollbackFile,
  searchCode,
  writeFile,
} from './file-tools.mjs'
import { gitCheckoutFile, gitCommit, gitDiff, gitLog, gitStatus } from './git-tools.mjs'
import { isWorkerTool, runFileToolInWorker } from './file-tools-worker-runner.mjs'
import { isCapabilityCatalogVirtualPath } from './capability-catalog-virtual-fs.mjs'
import { chartGuide } from './chart-guide.mjs'
import { mockupGuide } from './mockup-guide.mjs'
import {
  listBackgroundCommands,
  runCommand,
  stopAllBackgroundCommands,
  stopBackgroundCommand,
} from './command-tools.mjs'
import { questionUser } from './question-tools.mjs'
import { showFile } from './show-file-tool.mjs'
import { saveAttachment } from './save-attachment-tool.mjs'
import { generateImage } from './generate-image-tool.mjs'
import { discoverTurnSkills, installCuratedSkill, listCuratedSkills } from './local-skill-tools.mjs'
import { BUILTIN_SKILLS_BASE_URI, findBuiltinSkill } from './builtin-skills.mjs'
import {
  planDirectionFinalize,
  planDrop,
  planImplement,
  planDirectionUpdate,
  planDocumentWrite,
  planRead,
  planStorageOptions,
  taskListWrite,
} from './todo-tools.mjs'
import { planningSkillRead } from '../chat/plan-authoring-profiles.mjs'
import { buildPlanStateLine } from '../chat/turn-state-block.mjs'
import { assertValidToolInput } from './tool-input-validator.mjs'
import { readSource, readToolResult, searchConversation } from './tool-result-retrieval-tool.mjs'
import { listProjectBackgroundCommands, stopProjectBackgroundCommand } from './background-command-model-tools.mjs'
import { readFileBeforeGitRestore } from './git-restore-previous-content.mjs'
import { archiveToolCapture } from '../chat/continuity/context-source-archives.mjs'
import { updateInstructions } from './instruction-update-tool.mjs'

// Plan tools carry the mode and plan state read back from disk after the call, on success and on
// error, as addomState. Only the model's copy ends with it (a trailer after any preview); the card
// and the error message stay as they were.
function withPlanState(fn) {
  return async (projectRoot, toolInput, options = {}) => {
    const stateLine = () => buildPlanStateLine(projectRoot,
      { ...planStorageOptions({}, options), mode: options?.mode, planAction: options?.planAction })
    let raw
    try {
      raw = await fn(projectRoot, toolInput, options)
    } catch (error) {
      if (error instanceof Error) error.addomState = stateLine()
      throw error
    }
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? { ...raw, addomState: stateLine() } : raw
  }
}

const TOOL_FNS = {
  read_file: readFile,
  file_outline: fileOutline,
  read_tool_result: readToolResult,
  read_source: readSource,
  search_conversation: searchConversation,
  write_file: writeFile,
  edit_file: editFile,
  apply_patch: (projectRoot, toolInput, options = {}) => executeApplyPatchOperation({
    projectRoot,
    toolInput,
    signal: options?.signal,
    fileRevisionContext: options.fileRevisionContext,
    fileSystemHostFullAccess: options?.fileSystemHostFullAccess === true,
  }),
  delete_file: deleteFile,
  rename_file: renameFile,
  list_directory: listDirectory,
  create_directory: createDirectory,
  search_code: searchCode,
  grep_file: grepFile,
  rollback_file: rollbackFile,
  find_files: findFiles,
  plan_read: withPlanState(planRead),
  plan_direction_update: withPlanState(planDirectionUpdate),
  plan_direction_finalize: withPlanState(planDirectionFinalize),
  plan_implement: withPlanState(planImplement),
  plan_drop: withPlanState(planDrop),
  plan_document_write: withPlanState(planDocumentWrite),
  planning_skill_read: withPlanState(planningSkillRead),
  chart_guide: chartGuide,
  mockup_guide: mockupGuide,
  update_instructions: updateInstructions,
  // Loaded when used: it needs the automations' own store, which the file worker never does.
  automations: async (_projectRoot, toolInput, options = {}) => (await import('../automations/automation-tool.mjs')).runAutomationCall(options.automationCall, toolInput),
  task_list_write: taskListWrite,
  question_user: questionUser,
  show_file: showFile,
  save_attachment: saveAttachment,
  generate_image: generateImage,
  list_curated_skills: (_projectRoot, toolInput, options = {}) => listCuratedSkills(toolInput, options),
  install_curated_skill: (_projectRoot, toolInput, options = {}) => installCuratedSkill(toolInput, options),
  git_status: gitStatus,
  git_diff: gitDiff,
  git_log: gitLog,
  git_commit: gitCommit,
  git_checkout_file: async (projectRoot, toolInput, options = {}) => {
    const out = await gitCheckoutFile(projectRoot, toolInput, options)
    if (toolInput?.path) {
      try { clearFileRevision(options?.fileRevisionContext, resolveToolPath(projectRoot, toolInput.path, options)) } catch { /* ignore */ }
    }
    return out
  },
  read_artifact_revision: readArtifactRevision,
  apply_artifact_revision: async (projectRoot, toolInput, options = {}) => {
    const out = await applyArtifactRevision(projectRoot, toolInput, options)
    const targetPath = toolInput?.path || out?.filePath || ''
    if (targetPath) {
      try { clearFileRevision(options?.fileRevisionContext, resolveToolPath(projectRoot, targetPath, options)) } catch { /* ignore */ }
    }
    return out
  },
  run_command: runCommand,
  list_background_commands: listProjectBackgroundCommands,
  stop_background_command: stopProjectBackgroundCommand,
  fetch_page: fetchPage,
  browser_action: browserAction,
}

const PROJECT_ROOT_OPTIONAL_TOOL_NAMES = new Set([
  'list_curated_skills',
  'install_curated_skill',
  'planning_skill_read',
  'chart_guide',
  'mockup_guide',
])

const VIRTUAL_CATALOG_READ_TOOL_NAMES = new Set(['read_file', 'file_outline', 'search_code'])

function rejectVirtualCatalogMutation(toolName = '', toolInput = {}) {
  if (VIRTUAL_CATALOG_READ_TOOL_NAMES.has(toolName)) return
  const candidates = [
    toolInput?.path,
    toolInput?.old_path,
    toolInput?.new_path,
    toolInput?.file_path,
    toolInput?.target_path,
  ]
  const patchText = String(toolInput?.patch ?? toolInput?.diff ?? '')
  const patchTargetsVirtualCatalog = patchText
    .split(/\r?\n/g)
    .some((line) => {
      const match = line.match(/^\*\*\* (?:Add File|Delete File|Update File|Move to):\s+(.+)$/)
      return match ? isCapabilityCatalogVirtualPath(match[1]) : false
    })
  if (candidates.some((value) => isCapabilityCatalogVirtualPath(value)) || patchTargetsVirtualCatalog) {
    throw new Error('addom://capabilities and addom://skills are virtual read-only paths. Use read_file or search_code to read them; write and mutate tools cannot modify them.')
  }
}

// A read_file miss on a <name>/SKILL.md path points to the listed skill. It looks only at the
// path in the model's tool input, and only after the read has already failed.
function withSkillPathHint(error, projectRoot, requestedPath) {
  const segments = String(requestedPath || '').trim().split(/[\\/]+/)
  const name = segments.length > 1 ? segments.at(-2) : ''
  if (error?.code !== 'file_not_found' || segments.at(-1).toLowerCase() !== 'skill.md' || !name || name === '.' || name === '..') return error
  const wanted = name.toLowerCase()
  const listed = findBuiltinSkill(wanted) || discoverTurnSkills({ projectFolder: projectRoot })
    .find(skill => skill.name.toLowerCase() === wanted || path.basename(skill.dir).toLowerCase() === wanted)
  const hint = listed
    ? `The ${listed.name} skill is at ${listed.path}.`
    : `No skill named ${name} is listed; read ${BUILTIN_SKILLS_BASE_URI} for the index.`
  error.message = `${error.message}${error.message.endsWith('.') ? '' : '.'} ${hint}`
  return error
}

/**
 * Execute an approved tool call.
 * @returns {Promise<{ result: string, toolResultMedia?: object, prevContent?: string|null, artifactApply?: object|null }>}
 */
async function executeToolUnlocked(projectRoot, toolName, toolInput, options = {}) {
  const executionFacts = []
  const opts = { ...(options && typeof options === 'object' ? options : {}),
    onExecutionFact: fact => executionFacts.push(fact) }
  const fn = TOOL_FNS[toolName]
  if (!fn) throw new Error(`Unknown tool: ${toolName}`)
  toolInput = assertValidToolInput(toolName, toolInput)
  rejectVirtualCatalogMutation(toolName, toolInput)
  const normalizedProjectRoot = String(projectRoot || '').trim()
  if (!normalizedProjectRoot && !PROJECT_ROOT_OPTIONAL_TOOL_NAMES.has(String(toolName || '').trim())) {
    throw new Error('No project folder selected.')
  }

  // A Git restore rewrites the file outside the revision store; keep what it replaces.
  const restorePrevContent = toolName === 'git_checkout_file'
    ? await readFileBeforeGitRestore(normalizedProjectRoot, toolInput?.path)
    : null
  let raw
  const shouldUseWorker = (
    isWorkerTool(toolName)
    && opts.fileSystemHostFullAccess !== true
    && !(toolName === 'search_code' && isCapabilityCatalogVirtualPath(toolInput?.path))
  )
  if (shouldUseWorker) {
    try {
      raw = await runFileToolInWorker(toolName, normalizedProjectRoot, toolInput, {
        addomDataGuard: opts.addomDataGuard, addomDataToolName: opts.addomDataToolName,
        toolResultBudgetChars: opts.toolResultBudgetChars,
      })
    } catch (error) {
      // A typed tool error is the answer; any other failure falls back so the tool stays available.
      if (typeof error?.code === 'string' && error.code) throw error
      raw = await fn(normalizedProjectRoot, toolInput, opts)
    }
  } else {
    raw = await fn(normalizedProjectRoot, toolInput, opts)
  }

  if (toolName === 'write_file' && raw && typeof raw === 'object') {
    return { result: raw.message, prevContent: raw.prevContent ?? null, prevExisted: raw.prevExisted === true }
  }
  if (toolName === 'update_instructions' && raw && typeof raw === 'object') {
    return { result: raw.message, ...(raw.instructionUpdate ? { instructionUpdate: raw.instructionUpdate } : {}) }
  }
  if (toolName === 'save_attachment' && raw && typeof raw === 'object') {
    return { result: raw.message, attachmentSave: raw.attachmentSave, prevContent: raw.prevContent ?? null }
  }
  // edit_file refuses a missing file, so what it read was on disk.
  if (toolName === 'edit_file' && raw && typeof raw === 'object') {
    return { result: raw.message, prevContent: raw.prevContent ?? null, prevExisted: true }
  }
  if (toolName === 'delete_file' && raw && typeof raw === 'object') {
    return { result: raw.message, prevContent: raw.prevContent ?? null }
  }
  if (toolName === 'apply_patch' && raw && typeof raw === 'object') {
    return {
      result: raw.message,
      prevContent: raw.prevContent ?? null,
      applyPatchMeta: raw.applyPatchMeta && typeof raw.applyPatchMeta === 'object'
        ? { ...raw.applyPatchMeta }
        : null,
      applyPatchChanges: Array.isArray(raw.applyPatchChanges)
        ? raw.applyPatchChanges.map((entry) => ({ ...(entry && typeof entry === 'object' ? entry : {}) }))
        : [],
    }
  }
  if (toolName === 'rename_file' && raw && typeof raw === 'object') {
    return {
      result: raw.message,
      prevContent: raw.prevContent ?? null,
      renameMeta: { oldPath: raw.oldPath, newPath: raw.newPath, destinationPrevContent: raw.destinationPrevContent ?? null },
    }
  }
  if (toolName === 'git_checkout_file') {
    return { result: raw, prevContent: restorePrevContent }
  }
  if (toolName === 'rollback_file' && raw && typeof raw === 'object' && raw.prevContent !== undefined) {
    return { result: raw.message, prevContent: raw.prevContent ?? null }
  }
  if (toolName === 'apply_artifact_revision' && raw && typeof raw === 'object') {
    return {
      result: String(raw.message || ''),
      prevContent: raw.prevContent ?? null,
      artifactApply: {
        filePath: String(raw.filePath || ''),
        appliedRevisionId: String(raw.appliedRevisionId || ''),
        appliedFromRev: Number(raw.appliedFromRev || 0) || 0,
        newRevId: String(raw.newRevId || ''),
        prevRevId: String(raw.prevRevId || ''),
        newRev: Number(raw.newRev || 0) || 0,
        contentBytes: Number(raw.contentBytes || 0) || 0,
        addedLines: Number.isFinite(raw.addedLines) ? raw.addedLines : null,
        removedLines: Number.isFinite(raw.removedLines) ? raw.removedLines : null,
        changeType: String(raw.changeType || ''),
        renamedFrom: String(raw.renamedFrom || ''),
        auxiliaryPaths: Array.isArray(raw.auxiliaryPaths)
          ? raw.auxiliaryPaths.map((value) => String(value || ''))
          : [],
      },
    }
  }
  if (['browser_action', 'read_source', 'read_file'].includes(toolName) && raw?.toolResultMedia?.type === 'image') {
    executionFacts.push(...(raw.archivedSources?.map(payload => ({ version: 1, type: 'source_archive', payload }))
      || await archiveToolCapture({ projectRoot, threadId: options.threadId, turnId: options.turnId, raw })))
    return {
      executionFacts,
      result: String(raw.result || ''),
      prevContent: null,
      toolResultMedia: raw.toolResultMedia,
    }
  }
  return { result: raw, prevContent: null, executionFacts }
}

export {
  listBackgroundCommands,
  stopBackgroundCommand,
  stopAllBackgroundCommands,
}

// The context belongs to one model turn, never to the project or provider.
// ADDOM's data folder is refused for every agent tool before it runs (a hard limit, not an approval).
export async function executeTool(projectRoot, toolName, toolInput, options = {}) {
  const addomDataGuard = resolveAddomDataGuard()
  assertAgentToolOutsideAddomData(projectRoot, toolName, toolInput, { guard: addomDataGuard })
  const opts = {
    ...options,
    fileRevisionContext: options?.fileRevisionContext || new Map(),
    addomDataGuard,
    addomDataToolName: toolName,
  }
  if (toolName === 'read_file') {
    return executeToolUnlocked(projectRoot, toolName, toolInput, opts)
      .catch(error => { throw withSkillPathHint(error, projectRoot, toolInput?.path) })
  }
  if (!['write_file', 'edit_file', 'apply_patch'].includes(toolName)) {
    return executeToolUnlocked(projectRoot, toolName, toolInput, opts)
  }
  const validated = assertValidToolInput(toolName, toolInput)
  rejectVirtualCatalogMutation(toolName, validated)
  const paths = toolName === 'apply_patch'
    ? normalizeApplyPatchInput({ toolInput: validated }).operations.flatMap(entry => [entry.path, entry.newPath].filter(Boolean))
    : [validated.path]
  const targets = paths.map(filePath => resolveToolPath(projectRoot, filePath, opts))
  if (toolName === 'apply_patch') {
    const keys = targets.map(target => process.platform === 'win32' ? target.toLowerCase() : target)
    if (new Set(keys).size !== keys.length) {
      throw new Error('apply_patch has overlapping file targets. Combine changes to each file into one block before retrying; no files were changed.')
    }
  }
  return withFileMutationLocks(targets, async () => {
    const checkOptions = toolName === 'write_file' ? { requireFullRead: true } : {}
    for (const [index, target] of targets.entries()) await assertDiskInspection(opts.fileRevisionContext, target, paths[index], checkOptions)
    return executeToolUnlocked(projectRoot, toolName, validated, opts)
  })
}
