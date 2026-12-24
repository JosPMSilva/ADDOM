import { promises as fsp } from 'node:fs'
import path from 'node:path'
import { buildCompactFileSummaryLine } from '../../tools/file-outline.mjs'
import { isAddomDataPath } from '../../tools/addom-data-paths.mjs'
import { readPlanState } from '../plan-runtime-state.mjs'
import { planOutline } from './head-request-compaction.mjs'
import { MANAGED_PLAN_BODY_LABEL } from '../../../common/chat/managed-plan-implementation-prompt.mjs'
import { isApprovedPlanFinished } from '../../../common/chat/managed-plan-progress.mjs'

export const WORKING_SET_MAX_CHARS = 6_500
const WORKING_SET_PLAN_MAX_CHARS = 2_400
// A source file's line names its main symbols; a Markdown document (a plan, a spec) gets room for
// every section heading, since the section the work is in is often late in the file.
const WORKING_SET_FILE_LINE_MAX_CHARS = 300
const WORKING_SET_MARKDOWN_LINE_MAX_CHARS = 1_000
const WORKING_SET_MAX_FILES = 16
const WORKING_SET_CORE_REF_SLOTS = 10
const WORKING_SET_TRACKED_FILES = 48
const WORKING_SET_MAX_FILE_BYTES = 256 * 1024
const PRIOR_COUNT_DECAY = 0.75

const READ_TOOLS = new Set(['read_file', 'view_file_range', 'file_outline', 'grep_file'])
const WRITE_TOOLS = new Set(['write_file', 'edit_file', 'apply_patch'])
const BLOCKED_DECISIONS = new Set(['denied', 'blocked'])

const TEST_FILE_PATTERN = /(?:^|\/)(?:test|tests|__tests__|spec|specs)\/|\.(?:test|spec)\.[^./]+$/i
const CONFIG_BOILERPLATE_PATTERN = /(?:^|\/)(?:package(?:-lock)?\.json|tsconfig(?:\.[^/]+)?\.json|jsconfig\.json|eslint[^/]*|prettier[^/]*|vitest\.config[^/]*|jest\.config[^/]*|pnpm-lock\.yaml|yarn\.lock)$/i
const MANAGED_PLAN_FILE_PATTERN = /^\.addom\/plans\/[^/]+\.md$/i

function isTestFilePath(relPath = '') {
  return TEST_FILE_PATTERN.test(relPath)
}

function isConfigBoilerplate(relPath = '') {
  return CONFIG_BOILERPLATE_PATTERN.test(relPath)
}

function isManagedPlanFilePath(relPath = '') {
  return MANAGED_PLAN_FILE_PATTERN.test(relPath)
}

function canonicalPathKey(relPath = '') {
  return process.platform === 'win32' ? relPath.toLowerCase() : relPath
}

function normalizeRelativeProjectPath(rawPath = '', projectRoot = '') {
  const value = String(rawPath || '').trim()
  if (!value || value.startsWith('addom://')) return ''
  // Reject drive-relative Windows paths like "C:foo/bar.ts".
  if (/^[a-zA-Z]:(?![\\/])/.test(value)) return ''
  let rel = value.replace(/\\/g, '/')
  if (path.isAbsolute(value)) {
    if (!projectRoot) return ''
    const relative = path.relative(path.resolve(projectRoot), path.resolve(value))
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return ''
    rel = relative.replace(/\\/g, '/')
  }
  while (rel.startsWith('./')) rel = rel.slice(2)
  rel = rel.replace(/\/+/g, '/').replace(/\/$/, '')
  if (!rel || rel === '.') return ''
  const segments = rel.split('/')
  if (segments.some(seg => !seg || seg === '.' || seg === '..')) return ''
  return rel
}

function extractPatchOperations(patch = '') {
  const ops = []
  let pendingUpdate = ''
  for (const line of String(patch || '').split(/\r?\n/)) {
    const updateMatch = /^\*\*\*\s+(Update|Add)\s+File:\s+(.+?)\s*$/.exec(line)
    if (updateMatch?.[2]) {
      pendingUpdate = updateMatch[2].trim()
      ops.push({ kind: 'write', path: pendingUpdate })
      continue
    }
    const moveMatch = /^\*\*\*\s+Move to:\s+(.+?)\s*$/.exec(line)
    if (moveMatch?.[1] && pendingUpdate) {
      ops.push({ kind: 'rename', from: pendingUpdate, to: moveMatch[1].trim() })
      pendingUpdate = moveMatch[1].trim()
      continue
    }
    const delMatch = /^\*\*\*\s+Delete\s+File:\s+(.+?)\s*$/.exec(line)
    if (delMatch?.[1]) {
      pendingUpdate = ''
      ops.push({ kind: 'delete', path: delMatch[1].trim() })
    }
  }
  return ops
}

// Security & accuracy: only consume completed, approved, non-error tool_result
// events so denied/blocked/failed tool_pending attempts can never leak disk contents or 2x-count.
function extractApprovedToolResults(source) {
  if (source?.kind !== 'tool_result') return []
  if (source?.meta?.isError === true) return []
  const decision = String(source?.meta?.decision || '').trim().toLowerCase()
  if (BLOCKED_DECISIONS.has(decision)) return []
  const toolName = String(source?.meta?.toolName || '').trim()
  const input = source?.meta?.toolInput
  if (toolName && input && typeof input === 'object') {
    return [{ toolName, input }]
  }
  return []
}

function decayPriorCount(value) {
  const numeric = Number(value)
  if (!Number.isFinite(numeric) || numeric <= 0) return 0
  return numeric <= 1 ? 1 : Math.max(1, Math.floor(numeric * PRIOR_COUNT_DECAY))
}

function collectWorkingSetStats(sources = [], priorFiles = [], projectRoot = '') {
  const byKey = new Map()
  const ensure = (rawPath) => {
    const rel = normalizeRelativeProjectPath(rawPath, projectRoot)
    if (!rel) return null
    const key = canonicalPathKey(rel)
    let existing = byKey.get(key)
    if (!existing) {
      existing = {
        key,
        path: rel,
        reads: 0,
        edits: 0,
        intervalReads: 0,
        intervalEdits: 0,
        lastEventId: 0,
      }
      byKey.set(key, existing)
    } else {
      existing.path = rel
    }
    return existing
  }
  const removePath = (rawPath) => {
    const rel = normalizeRelativeProjectPath(rawPath, projectRoot)
    if (!rel) return
    byKey.delete(canonicalPathKey(rel))
  }
  const renamePath = (rawFrom, rawTo, eventId) => {
    const fromRel = normalizeRelativeProjectPath(rawFrom, projectRoot)
    const toRel = normalizeRelativeProjectPath(rawTo, projectRoot)
    if (!toRel) {
      if (fromRel) byKey.delete(canonicalPathKey(fromRel))
      return
    }
    const fromKey = fromRel ? canonicalPathKey(fromRel) : ''
    const prior = fromKey ? byKey.get(fromKey) : null
    if (fromKey) byKey.delete(fromKey)
    const target = ensure(toRel)
    if (!target) return
    if (prior) {
      target.reads += prior.reads
      target.edits += prior.edits
      target.intervalReads += prior.intervalReads
      target.intervalEdits += prior.intervalEdits
    }
    target.edits += 1
    target.intervalEdits += 1
    if (eventId > target.lastEventId) target.lastEventId = eventId
  }

  for (const prior of Array.isArray(priorFiles) ? priorFiles : []) {
    if (!prior || typeof prior !== 'object' || !prior.path) continue
    const entry = ensure(prior.path)
    if (!entry) continue
    entry.reads += decayPriorCount(prior.reads)
    entry.edits += decayPriorCount(prior.edits)
  }

  for (const source of Array.isArray(sources) ? sources : []) {
    const eventId = Number(source?.eventId) || 0
    for (const call of extractApprovedToolResults(source)) {
      if (call.toolName === 'delete_file') {
        if (call.input?.path) removePath(call.input.path)
        continue
      }
      if (call.toolName === 'rename_file') {
        renamePath(call.input?.old_path, call.input?.new_path, eventId)
        continue
      }
      if (call.toolName === 'apply_patch' || call.toolName === 'workspace_apply_patch') {
        const structuredOps = Array.isArray(call.input?.targetOperations) ? call.input.targetOperations : []
        if (structuredOps.length > 0) {
          for (const op of structuredOps) {
            const kind = String(op?.operation || '').trim().toLowerCase()
            if (kind === 'delete') removePath(op.path)
            else if (kind === 'move') renamePath(op.from, op.to, eventId)
            else if (op?.path) {
              const entry = ensure(op.path)
              if (!entry) continue
              entry.edits += 1
              entry.intervalEdits += 1
              if (eventId > entry.lastEventId) entry.lastEventId = eventId
            }
          }
        } else {
          const rawOps = extractPatchOperations(call.input?.patch || call.input?.input)
          if (rawOps.length > 0) {
            for (const op of rawOps) {
              if (op.kind === 'delete') removePath(op.path)
              else if (op.kind === 'rename') renamePath(op.from, op.to, eventId)
              else {
                const entry = ensure(op.path)
                if (!entry) continue
                entry.edits += 1
                entry.intervalEdits += 1
                if (eventId > entry.lastEventId) entry.lastEventId = eventId
              }
            }
          } else if (Array.isArray(call.input?.targetPaths)) {
            for (const targetPath of call.input.targetPaths) {
              const entry = ensure(targetPath)
              if (!entry) continue
              entry.edits += 1
              entry.intervalEdits += 1
              if (eventId > entry.lastEventId) entry.lastEventId = eventId
            }
          }
        }
        continue
      }
      if (!READ_TOOLS.has(call.toolName) && !WRITE_TOOLS.has(call.toolName)) continue
      const isWrite = WRITE_TOOLS.has(call.toolName)
      const target = call.input?.path
      if (!target) continue
      const entry = ensure(target)
      if (!entry) continue
      if (isWrite) {
        entry.edits += 1
        entry.intervalEdits += 1
      } else {
        entry.reads += 1
        entry.intervalReads += 1
      }
      if (eventId > entry.lastEventId) entry.lastEventId = eventId
    }
  }

  return [...byKey.values()].map(entry => ({
    ...entry,
    edited: entry.edits > 0,
    editedRecently: entry.intervalEdits > 0,
    isTest: isTestFilePath(entry.path),
    isConfig: isConfigBoilerplate(entry.path),
  }))
}

function refScore(entry) {
  return entry.reads * 4
    + (entry.intervalReads > 0 ? 5 : 0)
    + (entry.intervalEdits > 0 ? 2 : 0)
    + Math.min(entry.edits, 2)
}

function sortByRefValue(a, b) {
  return (refScore(b) - refScore(a))
    || (b.reads - a.reads)
    || (b.lastEventId - a.lastEventId)
    || a.path.localeCompare(b.path)
}

function sortByEditRecency(a, b) {
  return (b.lastEventId - a.lastEventId)
    || (b.intervalEdits - a.intervalEdits)
    || (b.reads - a.reads)
    || a.path.localeCompare(b.path)
}

// Order candidates across balanced tiers without prematurely slicing to WORKING_SET_MAX_FILES,
// so files deleted externally on disk never consume a slot before the disk read check.
function rankWorkingSetEntries(allEntries = [], options = {}) {
  const excluded = new Set(
    (Array.isArray(options?.excludePaths) ? options.excludePaths : [])
      .filter(Boolean)
      .map(canonicalPathKey),
  )
  const excludeManagedPlanFiles = Boolean(options?.excludeManagedPlanFiles)
  const all = allEntries.filter(
    entry => !excluded.has(entry.key) && !(excludeManagedPlanFiles && isManagedPlanFilePath(entry.path)),
  )
  // When excludeManagedPlanFiles is false (e.g. once an approved plan is finished), managed plan
  // files rank as ordinary project documents instead of being demoted to config.
  const sourceFiles = all.filter(entry => !entry.isTest && !entry.isConfig)
  const configFiles = all.filter(entry => entry.isConfig)
  const testFiles = all.filter(entry => entry.isTest)

  const ordered = []
  const picked = new Set()
  const push = (entry, limit = Infinity) => {
    if (!entry || picked.has(entry.key) || ordered.length >= limit) return
    picked.add(entry.key)
    ordered.push(entry)
  }

  // 1. Frequently referenced core source files first (up to core slot allowance, then edits).
  const referencedSources = sourceFiles.filter(entry => entry.reads > 0).sort(sortByRefValue)
  for (const entry of referencedSources) push(entry, WORKING_SET_CORE_REF_SLOTS)

  // 2. Recently edited non-test source files from the current interval.
  const recentlyEditedSources = sourceFiles.filter(entry => entry.intervalEdits > 0).sort(sortByEditRecency)
  for (const entry of recentlyEditedSources) push(entry)

  // 3. Remaining non-test source files.
  for (const entry of [...sourceFiles].sort(sortByRefValue)) push(entry)

  // 4. Config files, then test files only if source files did not fill the budget.
  for (const entry of [...configFiles].sort(sortByRefValue)) push(entry)
  for (const entry of [...testFiles].sort(sortByEditRecency)) push(entry)

  return ordered
}

function buildTrackedFilesForPersistence(allEntries = [], excludedPath = '', { excludeManagedPlanFiles = false } = {}) {
  const excludedKey = excludedPath ? canonicalPathKey(excludedPath) : ''
  return [...allEntries]
    .filter(entry => (!excludedKey || entry.key !== excludedKey) && !(excludeManagedPlanFiles && isManagedPlanFilePath(entry.path)))
    .sort((a, b) => {
      const tierA = a.isTest ? 2 : a.isConfig ? 1 : 0
      const tierB = b.isTest ? 2 : b.isConfig ? 1 : 0
      return (tierA - tierB) || sortByRefValue(a, b)
    })
    .slice(0, WORKING_SET_TRACKED_FILES)
    .map(entry => ({
      path: entry.path,
      edited: entry.edited,
      reads: entry.reads,
      edits: entry.edits,
    }))
}

async function safeReadProjectText(rootReal, relPath) {
  if (!rootReal || !relPath) return null
  try {
    const absPath = path.resolve(rootReal, ...relPath.split('/'))
    const relativeCheck = path.relative(rootReal, absPath)
    if (!relativeCheck || relativeCheck.startsWith('..') || path.isAbsolute(relativeCheck)) return null
    const stat = await fsp.lstat(absPath)
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size === 0 || stat.size > WORKING_SET_MAX_FILE_BYTES) return null
    const realTarget = await fsp.realpath(absPath)
    const realRel = path.relative(rootReal, realTarget)
    if (!realRel || realRel.startsWith('..') || path.isAbsolute(realRel)) return null
    if (isAddomDataPath(realTarget, { toolName: 'file_outline' })) return null
    const buf = await fsp.readFile(realTarget)
    if (buf.includes(0)) return null
    return buf.toString('utf8')
  } catch {
    return null
  }
}

function headRequestsIncludePlanOutline(headRequests = []) {
  for (const row of Array.isArray(headRequests) ? headRequests : []) {
    const text = typeof row?.content === 'string'
      ? row.content
      : Array.isArray(row?.content)
        ? row.content.filter(p => p?.type === 'text').map(p => p.text).join('\n')
        : ''
    if (text.includes(MANAGED_PLAN_BODY_LABEL) || text.includes('Outline (line numbers in the plan):')) {
      return true
    }
  }
  return false
}

async function buildActivePlanSection(projectRoot, threadId, headRequests, maxChars) {
  if (!projectRoot || !threadId || maxChars < 240 || headRequestsIncludePlanOutline(headRequests)) {
    return { text: '', planPath: '' }
  }
  try {
    const { plan } = readPlanState(projectRoot, { threadId })
    if (!plan || plan.lifecycle !== 'approved' || isApprovedPlanFinished(plan) || !plan.document?.filePath) {
      return { text: '', planPath: '' }
    }
    const content = (await fsp.readFile(plan.document.filePath, 'utf8')).trim()
    if (!content) return { text: '', planPath: '' }
    const lineCount = content.split(/\r?\n/).length
    const copyPath = String(plan.document.projectCopyPath || '').trim()
    const planPath = copyPath || normalizeRelativeProjectPath(plan.document.filePath, projectRoot)
    const outlineBudget = Math.max(200, Math.min(WORKING_SET_PLAN_MAX_CHARS, maxChars - 220))
    const outline = planOutline(content, outlineBudget)
    if (!outline) return { text: '', planPath }
    const location = planPath ? `project file \`${planPath}\`` : 'managed plan document'
    const text = [
      `Active approved plan (${location}, ${lineCount} lines):`,
      'Read only the section you need with `read_file` (`start_line`/`end_line` or `symbol`).',
      outline,
    ].join('\n')
    return { text, planPath }
  } catch {
    return { text: '', planPath: '' }
  }
}

export async function buildWorkingSetContext({
  threadId = '',
  projectRoot = '',
  sources = [],
  priorFiles = [],
  headRequests = [],
  allowPlanOutline = true,
  maxChars = WORKING_SET_MAX_CHARS,
} = {}) {
  const allStats = collectWorkingSetStats(sources, priorFiles, projectRoot)
  const budget = Math.min(WORKING_SET_MAX_CHARS, Math.max(0, Math.floor(Number(maxChars) || 0)))
  const headHasPlan = headRequestsIncludePlanOutline(headRequests)

  // Always preserve tracked files even when a single compaction has tight headroom.
  if (!projectRoot || budget < 200) {
    return {
      text: '',
      files: buildTrackedFilesForPersistence(allStats, '', { excludeManagedPlanFiles: headHasPlan }),
    }
  }

  let rootReal = ''
  try {
    rootReal = await fsp.realpath(path.resolve(projectRoot))
  } catch {
    return {
      text: '',
      files: buildTrackedFilesForPersistence(allStats, '', { excludeManagedPlanFiles: headHasPlan }),
    }
  }

  const blocks = []
  let used = 0

  const planSection = allowPlanOutline
    ? await buildActivePlanSection(projectRoot, threadId, headRequests, Math.floor(budget * 0.45))
    : { text: '', planPath: '' }
  if (planSection.text && planSection.text.length <= budget) {
    blocks.push(planSection.text)
    used += planSection.text.length + 2
  }

  const hasPlanOutline = Boolean(planSection.text || planSection.planPath || headHasPlan)
  const candidates = rankWorkingSetEntries(allStats, {
    excludePaths: planSection.planPath ? [planSection.planPath] : [],
    excludeManagedPlanFiles: hasPlanOutline,
  })
  const fileLines = []
  const missingKeys = new Set()
  const fileHeader = 'Active workspace files (exported symbols and line spans as of the last checkpoint; use `file_outline` or targeted `read_file` for large files):'
  if (candidates.length > 0 && used + fileHeader.length + 60 <= budget) {
    let filesUsed = fileHeader.length
    for (const entry of candidates) {
      if (fileLines.length >= WORKING_SET_MAX_FILES) break
      const content = await safeReadProjectText(rootReal, entry.path)
      if (content === null) {
        missingKeys.add(entry.key)
        continue
      }
      const tag = entry.editedRecently ? 'edited' : (entry.reads >= 2 ? `ref ${entry.reads}x` : (entry.edited ? 'edited' : ''))
      const lineMax = /\.(?:md|markdown|mdx)$/i.test(entry.path) ? WORKING_SET_MARKDOWN_LINE_MAX_CHARS : WORKING_SET_FILE_LINE_MAX_CHARS
      const line = buildCompactFileSummaryLine(content, entry.path, { tag, maxChars: lineMax })
      if (used + filesUsed + line.length + 1 > budget) break
      fileLines.push(line)
      filesUsed += line.length + 1
    }
    if (fileLines.length > 0) {
      blocks.push([fileHeader, ...fileLines].join('\n'))
    }
  }

  const survivingStats = missingKeys.size > 0
    ? allStats.filter(entry => !missingKeys.has(entry.key))
    : allStats

  return {
    text: blocks.join('\n\n'),
    files: buildTrackedFilesForPersistence(survivingStats, planSection.planPath, { excludeManagedPlanFiles: hasPlanOutline }),
  }
}
