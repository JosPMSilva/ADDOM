import fs from 'node:fs/promises'
import path from 'path'
import { recordWrite, getLatestRevision } from '../memory/artifact-store.mjs'
import { countLineDelta } from '../../common/chat/diff-math.mjs'
import { buildPreviewableUnifiedDiff } from '../tools/apply-patch-core.mjs'
import { resolveShellMutationTrackingPaths, MAX_TRACKED_SHELL_FILE_BYTES, MAX_TRACKED_SHELL_PATHS } from '../tools/shell-mutation-tracking-paths.mjs'
import { classifyCommandIntent } from '../tools/command-tools-core.mjs'

const MAX_PREVIEW_FILE_BYTES = MAX_TRACKED_SHELL_FILE_BYTES
const MAX_SHELL_SNAPSHOT_FILES = 6_000
const MAX_SHELL_TRACKED_CHANGES = MAX_TRACKED_SHELL_PATHS
// Files in one directory are stat'ed this many at a time instead of one after another.
const SHELL_SNAPSHOT_STAT_BATCH = 32
const SHELL_SNAPSHOT_IGNORED_DIRS = new Set([
  '.cache',
  '.git',
  '.mypy_cache',
  '.next',
  '.pytest_cache',
  '.ruff_cache',
  '.turbo',
  '.venv',
  '__pycache__',
  'build',
  'coverage',
  'dist',
  'dist-electron',
  'node_modules',
  'out',
  'target',
  'venv',
])
const SHELL_STATE_KIND_PRESENT = 'present'
const SHELL_STATE_KIND_MISSING = 'missing'
const SHELL_STATE_KIND_OVERSIZED = 'oversized'
const SHELL_STATE_KIND_BINARY = 'binary'
const SHELL_STATE_KIND_UNREADABLE = 'unreadable'
const SHELL_STATE_KIND_NOT_FILE = 'not_file'

function toPosixRelative(filePath = '') {
  return String(filePath || '').replace(/\\/g, '/')
}

function uniqueShellReasonCodes(values = []) {
  return Array.from(new Set(
    (Array.isArray(values) ? values : [])
      .map((value) => String(value || '').trim().toLowerCase())
      .filter(Boolean),
  ))
}

function buildShellHydrationDiagnostics({
  status = 'non_file',
  source = 'run_command',
  reasonCodes = [],
  changedPaths = [],
  candidatePaths = [],
  snapshotTruncated = false,
} = {}) {
  return {
    status: String(status || 'non_file').trim().toLowerCase(),
    source: String(source || 'run_command').trim().toLowerCase(),
    reasonCodes: uniqueShellReasonCodes(reasonCodes),
    changedPathCount: Array.isArray(changedPaths) ? changedPaths.length : 0,
    candidatePathCount: Array.isArray(candidatePaths) ? candidatePaths.length : 0,
    changedPathsPreview: Array.isArray(changedPaths) ? changedPaths.slice(0, 8) : [],
    candidatePathsPreview: Array.isArray(candidatePaths) ? candidatePaths.slice(0, 8) : [],
    snapshotTruncated: snapshotTruncated === true,
  }
}

function buildShellWriteDetectionOutcome({
  changes = [],
  diagnostics = null,
} = {}) {
  return {
    changes: Array.isArray(changes) ? changes : [],
    diagnostics: diagnostics && typeof diagnostics === 'object' ? diagnostics : null,
  }
}

function shellSuppressedOutcome({
  source = 'run_command',
  reasonCodes = [],
  changedPaths = [],
  candidatePaths = [],
  snapshotTruncated = false,
} = {}) {
  return buildShellWriteDetectionOutcome({
    changes: [],
    diagnostics: buildShellHydrationDiagnostics({
      status: 'suppressed',
      source,
      reasonCodes,
      changedPaths,
      candidatePaths,
      snapshotTruncated,
    }),
  })
}

function shellNonFileOutcome({
  source = 'run_command',
  reasonCodes = [],
  changedPaths = [],
  candidatePaths = [],
  snapshotTruncated = false,
} = {}) {
  return buildShellWriteDetectionOutcome({
    changes: [],
    diagnostics: buildShellHydrationDiagnostics({
      status: 'non_file',
      source,
      reasonCodes,
      changedPaths,
      candidatePaths,
      snapshotTruncated,
    }),
  })
}

function shellNoWriteOutcome({
  source = 'run_command',
  reasonCodes = [],
  changedPaths = [],
  candidatePaths = [],
  snapshotTruncated = false,
} = {}) {
  return buildShellWriteDetectionOutcome({
    changes: [],
    diagnostics: buildShellHydrationDiagnostics({
      status: 'no_write',
      source,
      reasonCodes,
      changedPaths,
      candidatePaths,
      snapshotTruncated,
    }),
  })
}

function shellHydratedOutcome({
  source = 'run_command',
  changes = [],
  changedPaths = [],
  candidatePaths = [],
  snapshotTruncated = false,
} = {}) {
  return buildShellWriteDetectionOutcome({
    changes,
    diagnostics: buildShellHydrationDiagnostics({
      status: 'hydrated',
      source,
      changedPaths,
      candidatePaths,
      snapshotTruncated,
    }),
  })
}

function buildShellMutationHints(projectFolder = '', commandText = '', options = {}) {
  return resolveShellMutationTrackingPaths(commandText, { projectRoot: projectFolder, ...options })
}

function ignoredDirectoryContainsCandidate(childRelPosix = '', candidatePaths = []) {
  const directoryPrefix = `${String(childRelPosix || '').replace(/\/+$/, '')}/`
  return candidatePaths.some((candidatePath) => String(candidatePath || '').startsWith(directoryPrefix))
}

async function readProvableShellFileState(absPath = '') {
  const targetPath = String(absPath || '').trim()
  if (!targetPath) return { kind: SHELL_STATE_KIND_MISSING }
  let stat = null
  try {
    stat = await fs.lstat(targetPath)
  } catch (error) {
    if (String(error?.code || '').trim().toUpperCase() === 'ENOENT') {
      return { kind: SHELL_STATE_KIND_MISSING }
    }
    return { kind: SHELL_STATE_KIND_UNREADABLE }
  }
  if (!stat?.isFile?.()) return { kind: SHELL_STATE_KIND_NOT_FILE }
  if (Number(stat.size || 0) > MAX_PREVIEW_FILE_BYTES) {
    return {
      kind: SHELL_STATE_KIND_OVERSIZED,
      size: Number(stat.size || 0) || 0,
    }
  }
  let buffer = null
  try {
    buffer = await fs.readFile(targetPath)
  } catch {
    return { kind: SHELL_STATE_KIND_UNREADABLE }
  }
  if (buffer.includes(0)) {
    return {
      kind: SHELL_STATE_KIND_BINARY,
      size: Number(stat.size || 0) || 0,
    }
  }
  try {
    const decoder = new TextDecoder('utf8', { fatal: true, ignoreBOM: true })
    const content = decoder.decode(buffer)
    return {
      kind: SHELL_STATE_KIND_PRESENT,
      content,
      size: Number(stat.size || 0) || 0,
    }
  } catch {
    return { kind: SHELL_STATE_KIND_UNREADABLE }
  }
}

function mapShellStateToSuppressionReason(state = null) {
  const kind = String(state?.kind || '').trim().toLowerCase()
  if (kind === SHELL_STATE_KIND_OVERSIZED) return 'oversized_file'
  if (kind === SHELL_STATE_KIND_BINARY) return 'binary_file'
  if (kind === SHELL_STATE_KIND_UNREADABLE || kind === SHELL_STATE_KIND_NOT_FILE) return 'unreadable_file'
  return ''
}

// A command whose outcome is decided without comparing the project (a read-only command, or one the
// detector suppresses as broad) takes no walk: the walk before it and the one after would be discarded.
function shellWalkSkipReason(commandText = '', commandHints = {}, options = {}) {
  if (commandHints?.broadCommand === true || String(commandHints?.suppressionReason || '').trim()) return 'suppressed'
  const { commandClass } = classifyCommandIntent(commandText, { shell: options.shell, resolvedCwd: options.resolvedCwd })
  return commandClass === 'project_readonly_shell' ? 'read_only' : ''
}

async function snapshotProjectFilesForShellTracking(projectFolder = '', { commandText = '', ...options } = {}) {
  const root = String(projectFolder || '').trim()
  if (!root) {
    return {
      entries: new Map(),
      truncated: false,
      commandHints: buildShellMutationHints(root, commandText),
      candidateStates: new Map(),
    }
  }
  const entries = new Map()
  const queue = ['']
  let truncated = false
  const commandHints = buildShellMutationHints(root, commandText, options)
  const walkSkipped = shellWalkSkipReason(commandText, commandHints, options)
  if (walkSkipped) {
    return { entries, truncated, commandHints, candidateStates: new Map(), trackingOptions: options, walkSkipped }
  }
  const candidatePaths = Array.isArray(commandHints.candidatePaths) ? commandHints.candidatePaths : []

  while (queue.length > 0 && !truncated) {
    const relDir = queue.shift()
    const absDir = path.resolve(root, relDir || '.')
    let dirEntries = []
    try {
      dirEntries = await fs.readdir(absDir, { withFileTypes: true })
    } catch {
      continue
    }

    const files = []
    for (const dirent of dirEntries) {
      const name = String(dirent?.name || '').trim()
      if (!name) continue
      if (name === '.' || name === '..') continue
      const childRel = relDir ? path.join(relDir, name) : name
      const childRelPosix = toPosixRelative(childRel)

      if (dirent.isDirectory()) {
        if (
          SHELL_SNAPSHOT_IGNORED_DIRS.has(name)
          && !ignoredDirectoryContainsCandidate(childRelPosix, candidatePaths)
        ) continue
        queue.push(childRel)
        continue
      }
      if (dirent.isFile()) files.push({ childRel, childRelPosix })
    }

    // In directory order, a batch at a time; the cap still stops at the same file.
    for (let start = 0; start < files.length && !truncated; start += SHELL_SNAPSHOT_STAT_BATCH) {
      const batch = files.slice(start, start + SHELL_SNAPSHOT_STAT_BATCH)
      const stats = await Promise.all(batch.map(({ childRel }) => fs.stat(path.resolve(root, childRel)).catch(() => null)))
      for (const [index, stat] of stats.entries()) {
        if (!stat) continue
        entries.set(batch[index].childRelPosix, {
          size: Number(stat?.size || 0) || 0,
          mtimeMs: Number(stat?.mtimeMs || 0) || 0,
        })
        if (entries.size >= MAX_SHELL_SNAPSHOT_FILES) {
          truncated = true
          break
        }
      }
    }
  }

  const candidateStates = new Map()
  for (const candidatePath of Array.isArray(commandHints.candidatePaths) ? commandHints.candidatePaths : []) {
    if (candidateStates.size >= MAX_SHELL_TRACKED_CHANGES) break
    candidateStates.set(candidatePath, await readProvableShellFileState(path.resolve(root, candidatePath)))
  }

  return {
    entries,
    truncated,
    commandHints,
    candidateStates,
    trackingOptions: options,
  }
}

function buildShellSnapshotDiff(beforeSnapshot = null, afterSnapshot = null, candidatePaths = null) {
  const before = beforeSnapshot?.entries instanceof Map ? beforeSnapshot.entries : new Map()
  const after = afterSnapshot?.entries instanceof Map ? afterSnapshot.entries : new Map()
  const createdPaths = []
  const modifiedPaths = []
  const deletedPaths = []

  // Explicit pre-images remain provable when the project-wide metadata scan is
  // capped. Compare their contents too: size/mtime alone can miss fast overwrites.
  const knownPaths = candidatePaths || [...new Set([
    ...beforeSnapshot.candidateStates.keys(), ...afterSnapshot.candidateStates.keys(),
  ])]
  const knownPathSet = new Set(knownPaths)
  for (const filePath of knownPaths) {
    const previous = beforeSnapshot.candidateStates.get(filePath)
    const next = afterSnapshot.candidateStates.get(filePath)
    if (!previous || !next) continue
    if (previous.kind === SHELL_STATE_KIND_MISSING && next.kind !== SHELL_STATE_KIND_MISSING) createdPaths.push(filePath)
    else if (previous.kind !== SHELL_STATE_KIND_MISSING && next.kind === SHELL_STATE_KIND_MISSING) deletedPaths.push(filePath)
    else if (previous.kind !== next.kind || previous.content !== next.content) modifiedPaths.push(filePath)
  }

  for (const [filePath, afterMeta] of after.entries()) {
    if (knownPathSet.has(filePath) || candidatePaths) continue
    const beforeMeta = before.get(filePath)
    if (!beforeMeta) {
      createdPaths.push(filePath)
      continue
    }
    if (
      Number(beforeMeta.size || 0) !== Number(afterMeta.size || 0)
      || Number(beforeMeta.mtimeMs || 0) !== Number(afterMeta.mtimeMs || 0)
    ) {
      modifiedPaths.push(filePath)
    }
  }

  for (const [filePath] of before.entries()) {
    if (knownPathSet.has(filePath) || candidatePaths) continue
    if (after.has(filePath)) continue
    deletedPaths.push(filePath)
  }

  const changedPaths = [...createdPaths, ...modifiedPaths, ...deletedPaths].sort((left, right) => left.localeCompare(right))
  return {
    createdPaths: createdPaths.sort((left, right) => left.localeCompare(right)),
    modifiedPaths: modifiedPaths.sort((left, right) => left.localeCompare(right)),
    deletedPaths: deletedPaths.sort((left, right) => left.localeCompare(right)),
    changedPaths,
  }
}

function resolveShellRenamePlan(commandHints = {}, snapshotDiff = {}) {
  const renameHints = Array.isArray(commandHints?.renames)
    ? commandHints.renames.filter((row) => row && typeof row === 'object')
    : []
  if (renameHints.length === 0) return { renames: [], suppressionReason: '' }
  if (renameHints.length !== 1) {
    return { renames: [], suppressionReason: 'ambiguous_rename' }
  }
  const rename = renameHints[0]
  const created = new Set(Array.isArray(snapshotDiff?.createdPaths) ? snapshotDiff.createdPaths : [])
  const deleted = new Set(Array.isArray(snapshotDiff?.deletedPaths) ? snapshotDiff.deletedPaths : [])
  const modifiedCount = Array.isArray(snapshotDiff?.modifiedPaths) ? snapshotDiff.modifiedPaths.length : 0
  const changedCount = Array.isArray(snapshotDiff?.changedPaths) ? snapshotDiff.changedPaths.length : 0
  if (
    !created.has(rename.to)
    || !deleted.has(rename.from)
    || modifiedCount > 0
    || changedCount !== 2
  ) {
    return { renames: [], suppressionReason: 'ambiguous_rename' }
  }
  return { renames: [rename], suppressionReason: '' }
}

function createShellHydratedArtifactChange({
  projectFolder = '',
  filePath = '',
  renamedFrom = '',
  beforeContent = '',
  afterContent = '',
  changeType = '',
  source = 'run_command',
  threadId = '',
  turnId = '',
} = {}) {
  const normalizedPath = String(filePath || '').trim()
  const normalizedRenamedFrom = String(renamedFrom || '').trim()
  const normalizedSource = String(source || 'run_command').trim().toLowerCase()
  if (!normalizedPath) return null
  let primaryRecord = null
  try {
    if (['modified', 'deleted'].includes(changeType) && beforeContent === '' && !getLatestRevision(projectFolder, normalizedPath)) {
      // An existing empty file still needs a previous revision: Undo must restore
      // the file, not mistake it for a newly-created destination.
      recordWrite({ project: projectFolder, filePath: normalizedPath, newContent: '', source: 'baseline', note: 'Observed empty file before shell mutation' })
    }
    primaryRecord = recordWrite({
      project: projectFolder,
      filePath: normalizedPath,
      newContent: String(afterContent ?? ''),
      // A proven shell rename creates the destination; its display diff still uses the source.
      prevContent: changeType === 'created' || changeType === 'renamed' ? '' : String(beforeContent ?? ''),
      prevExists: changeType === 'created' ? false : null,
      source: normalizedSource,
      note: changeType === 'renamed' && normalizedRenamedFrom
        ? `Renamed from ${normalizedRenamedFrom} via shell`
        : `Changed via ${normalizedSource}`,
      threadId,
      turnId,
    })
    if (changeType === 'renamed' && normalizedRenamedFrom && normalizedRenamedFrom !== normalizedPath) {
      recordWrite({
        project: projectFolder,
        filePath: normalizedRenamedFrom,
        newContent: '',
        prevContent: String(beforeContent ?? ''),
        source: normalizedSource,
        note: `Renamed to ${normalizedPath} via shell`,
        threadId,
        turnId,
      })
    }
  } catch {
    primaryRecord = null
  }
  if (!primaryRecord?.newRevId) return null
  const lineDelta = countLineDelta(beforeContent ?? '', afterContent ?? '')
  return {
    filePath: normalizedPath,
    renamedFrom: normalizedRenamedFrom,
    newRevId: String(primaryRecord?.newRevId || ''),
    prevRevId: String(primaryRecord?.prevRevId || ''),
    rev: Number(primaryRecord?.rev || 0) || 0,
    contentBytes: changeType === 'deleted'
      ? 0
      : Buffer.byteLength(String(afterContent ?? ''), 'utf8'),
    addedLines: Number(lineDelta?.addedLines || 0) || 0,
    removedLines: Number(lineDelta?.removedLines || 0) || 0,
    diffText: buildPreviewableUnifiedDiff({
      previousContent: beforeContent,
      nextContent: afterContent,
    }),
    changeType,
    source: normalizedSource,
    hydrationProven: true,
  }
}

async function buildShellHydratedChanges({
  projectFolder = '',
  beforeSnapshot = null,
  source = 'run_command',
  snapshotDiff = {},
  commandHints = {},
  threadId = '',
  turnId = '',
} = {}) {
  const candidateStates = beforeSnapshot?.candidateStates instanceof Map ? beforeSnapshot.candidateStates : new Map()
  const nextChanges = []
  const handledPaths = new Set()
  const renamePlan = resolveShellRenamePlan(commandHints, snapshotDiff)
  if (renamePlan.suppressionReason) {
    return { changes: [], suppressionReason: renamePlan.suppressionReason }
  }

  for (const rename of renamePlan.renames) {
    const beforeState = candidateStates.get(rename.from) || { kind: SHELL_STATE_KIND_MISSING }
    const afterState = await readProvableShellFileState(path.resolve(projectFolder, rename.to))
    const beforeReason = mapShellStateToSuppressionReason(beforeState)
    if (beforeReason) return { changes: [], suppressionReason: beforeReason }
    const afterReason = mapShellStateToSuppressionReason(afterState)
    if (afterReason) return { changes: [], suppressionReason: afterReason }
    if (beforeState.kind !== SHELL_STATE_KIND_PRESENT) return { changes: [], suppressionReason: 'missing_before_state' }
    if (afterState.kind !== SHELL_STATE_KIND_PRESENT) return { changes: [], suppressionReason: 'missing_after_state' }
    const change = createShellHydratedArtifactChange({
      projectFolder,
      filePath: rename.to,
      renamedFrom: rename.from,
      beforeContent: String(beforeState.content ?? ''),
      afterContent: String(afterState.content ?? ''),
      changeType: 'renamed',
      source,
      threadId,
      turnId,
    })
    if (!change) return { changes: [], suppressionReason: 'unreadable_file' }
    nextChanges.push(change)
    handledPaths.add(rename.from)
    handledPaths.add(rename.to)
  }

  for (const filePath of Array.isArray(snapshotDiff?.createdPaths) ? snapshotDiff.createdPaths : []) {
    if (handledPaths.has(filePath)) continue
    const afterState = await readProvableShellFileState(path.resolve(projectFolder, filePath))
    const afterReason = mapShellStateToSuppressionReason(afterState)
    if (afterReason) return { changes: [], suppressionReason: afterReason }
    if (afterState.kind !== SHELL_STATE_KIND_PRESENT) return { changes: [], suppressionReason: 'missing_after_state' }
    const change = createShellHydratedArtifactChange({
      projectFolder,
      filePath,
      beforeContent: '',
      afterContent: String(afterState.content ?? ''),
      changeType: 'created',
      source,
      threadId,
      turnId,
    })
    if (!change) return { changes: [], suppressionReason: 'unreadable_file' }
    nextChanges.push(change)
  }

  for (const filePath of Array.isArray(snapshotDiff?.modifiedPaths) ? snapshotDiff.modifiedPaths : []) {
    if (handledPaths.has(filePath)) continue
    const beforeState = candidateStates.get(filePath) || { kind: SHELL_STATE_KIND_MISSING }
    const afterState = await readProvableShellFileState(path.resolve(projectFolder, filePath))
    const beforeReason = mapShellStateToSuppressionReason(beforeState)
    if (beforeReason) return { changes: [], suppressionReason: beforeReason }
    const afterReason = mapShellStateToSuppressionReason(afterState)
    if (afterReason) return { changes: [], suppressionReason: afterReason }
    if (beforeState.kind !== SHELL_STATE_KIND_PRESENT) return { changes: [], suppressionReason: 'missing_before_state' }
    if (afterState.kind !== SHELL_STATE_KIND_PRESENT) return { changes: [], suppressionReason: 'missing_after_state' }
    if (String(beforeState.content ?? '') === String(afterState.content ?? '')) continue
    const change = createShellHydratedArtifactChange({
      projectFolder,
      filePath,
      beforeContent: String(beforeState.content ?? ''),
      afterContent: String(afterState.content ?? ''),
      changeType: 'modified',
      source,
      threadId,
      turnId,
    })
    if (!change) return { changes: [], suppressionReason: 'unreadable_file' }
    nextChanges.push(change)
  }

  for (const filePath of Array.isArray(snapshotDiff?.deletedPaths) ? snapshotDiff.deletedPaths : []) {
    if (handledPaths.has(filePath)) continue
    const beforeState = candidateStates.get(filePath) || { kind: SHELL_STATE_KIND_MISSING }
    const beforeReason = mapShellStateToSuppressionReason(beforeState)
    if (beforeReason) return { changes: [], suppressionReason: beforeReason }
    if (beforeState.kind !== SHELL_STATE_KIND_PRESENT) return { changes: [], suppressionReason: 'missing_before_state' }
    const change = createShellHydratedArtifactChange({
      projectFolder,
      filePath,
      beforeContent: String(beforeState.content ?? ''),
      afterContent: '',
      changeType: 'deleted',
      source,
      threadId,
      turnId,
    })
    if (!change) return { changes: [], suppressionReason: 'unreadable_file' }
    nextChanges.push(change)
  }

  return {
    changes: nextChanges,
    suppressionReason: nextChanges.length > 0 ? '' : 'no_textual_change',
  }
}

export async function detectShellWriteArtifactChanges({
  projectFolder = '',
  beforeSnapshot = null,
  commandText = '',
  source = 'run_command',
  threadId = '',
  turnId = '',
} = {}) {
  const root = String(projectFolder || '').trim()
  const normalizedSource = String(source || 'run_command').trim().toLowerCase()
  if (!root || !beforeSnapshot || !(beforeSnapshot.entries instanceof Map)) {
    return shellNonFileOutcome({
      source: normalizedSource,
      reasonCodes: ['missing_before_snapshot'],
    })
  }
  try {
    const commandHints = beforeSnapshot?.commandHints && typeof beforeSnapshot.commandHints === 'object'
      ? beforeSnapshot.commandHints
      : buildShellMutationHints(root, commandText)
    const candidatePaths = Array.isArray(commandHints?.candidatePaths) ? commandHints.candidatePaths : []
    if (commandHints?.broadCommand === true || String(commandHints?.suppressionReason || '').trim()) {
      return shellSuppressedOutcome({
        source: normalizedSource,
        reasonCodes: [String(commandHints?.suppressionReason || '').trim() || 'broad_command'],
        candidatePaths,
      })
    }
    if (beforeSnapshot.walkSkipped === 'read_only') {
      return shellNonFileOutcome({ source: normalizedSource, reasonCodes: ['read_only_command'] })
    }
    if (candidatePaths.length > MAX_SHELL_TRACKED_CHANGES) {
      return shellSuppressedOutcome({
        source: normalizedSource,
        reasonCodes: ['file_count_cap'],
        candidatePaths,
      })
    }

    const afterSnapshot = await snapshotProjectFilesForShellTracking(root, { commandText, ...beforeSnapshot.trackingOptions })
    const snapshotTruncated = beforeSnapshot?.truncated === true || afterSnapshot?.truncated === true
    const snapshotDiff = buildShellSnapshotDiff(beforeSnapshot, afterSnapshot, snapshotTruncated && candidatePaths.length ? candidatePaths : null)
    const changedPaths = Array.isArray(snapshotDiff?.changedPaths) ? snapshotDiff.changedPaths : []

    if (snapshotTruncated && candidatePaths.length === 0) {
      return shellSuppressedOutcome({
        source: normalizedSource,
        reasonCodes: ['snapshot_truncated'],
        changedPaths,
        candidatePaths,
        snapshotTruncated: true,
      })
    }
    if (changedPaths.length === 0) {
      return candidatePaths.length > 0
        ? shellNoWriteOutcome({
            source: normalizedSource,
            reasonCodes: ['no_diff'],
            candidatePaths,
          })
        : shellNonFileOutcome({ source: normalizedSource })
    }
    if (changedPaths.length > MAX_SHELL_TRACKED_CHANGES) {
      return shellSuppressedOutcome({
        source: normalizedSource,
        reasonCodes: ['file_count_cap'],
        changedPaths,
        candidatePaths,
      })
    }
    if (candidatePaths.length === 0) {
      return shellSuppressedOutcome({
        source: normalizedSource,
        reasonCodes: ['unbounded_path_set'],
        changedPaths,
      })
    }
    const candidatePathSet = new Set(candidatePaths)
    const hasUnboundedPath = changedPaths.some((filePath) => !candidatePathSet.has(filePath))
    if (hasUnboundedPath) {
      return shellSuppressedOutcome({
        source: normalizedSource,
        reasonCodes: ['unbounded_path_set'],
        changedPaths,
        candidatePaths,
      })
    }

    const hydrated = await buildShellHydratedChanges({
      projectFolder: root,
      beforeSnapshot,
      source: normalizedSource,
      snapshotDiff,
      commandHints,
      threadId,
      turnId,
    })
    if (String(hydrated?.suppressionReason || '').trim()) {
      return shellSuppressedOutcome({
        source: normalizedSource,
        reasonCodes: [hydrated.suppressionReason],
        changedPaths,
        candidatePaths,
      })
    }
    return shellHydratedOutcome({
      source: normalizedSource,
      changes: Array.isArray(hydrated?.changes) ? hydrated.changes : [],
      changedPaths,
      candidatePaths,
      snapshotTruncated,
    })
  } catch {
    return shellSuppressedOutcome({
      source: normalizedSource,
      reasonCodes: ['unreadable_file'],
    })
  }
}

export async function takeShellWriteSnapshot(projectFolder = '', options = {}) {
  return snapshotProjectFilesForShellTracking(projectFolder, options)
}
