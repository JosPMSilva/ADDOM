import { persistToolResultSpillover } from './tool-result-spillover.mjs'
import { appendApprovalWaitNote } from '../chat/approval-wait-note.mjs'
import { resolveProviderPromptBudgetProfile } from '../chat/provider-prompt-budget-profile.mjs'
import { compactPlanToolResult } from '../../common/chat/tool-result-display.mjs'

const DEFAULT_TOOL_RESULT_BUDGET_CHARS = 40_000
const MIN_TOOL_RESULT_BUDGET_CHARS = 1_000
const ANTHROPIC_STRICT_LOW_VALUE_TOOL_BUDGETS = Object.freeze({
  list_directory: 5_000,
  find_files: 5_000,
  search_code: 8_000,
  grep_file: 8_000,
  read_file: 10_000,
  file_outline: 8_000,
  fetch_page: 8_000,
  browser_action: 8_000,
})
const ANTHROPIC_MODERATE_LOW_VALUE_TOOL_BUDGETS = Object.freeze({
  list_directory: 8_000,
  find_files: 8_000,
  search_code: 12_000,
  grep_file: 12_000,
  read_file: 16_000,
  file_outline: 12_000,
  fetch_page: 12_000,
  browser_action: 12_000,
})
const ANTHROPIC_RELAXED_LOW_VALUE_TOOL_BUDGETS = Object.freeze({
  list_directory: 16_000,
  find_files: 16_000,
  search_code: 24_000,
  grep_file: 24_000,
  read_file: 40_000,
  file_outline: 24_000,
  fetch_page: 24_000,
  browser_action: 24_000,
})
const ANTHROPIC_LOW_VALUE_TOOL_BUDGETS_BY_MODE = Object.freeze({
  strict: ANTHROPIC_STRICT_LOW_VALUE_TOOL_BUDGETS,
  moderate: ANTHROPIC_MODERATE_LOW_VALUE_TOOL_BUDGETS,
  relaxed: ANTHROPIC_RELAXED_LOW_VALUE_TOOL_BUDGETS,
})

const COMMAND_LIKE_TOOL_NAMES = new Set([
  'run_command',
  'local_shell',
  'git_status',
  'git_diff',
  'git_log',
  'git_commit',
  'git_checkout_file',
  'terminal_session_open',
  'terminal_session_read_snapshot',
  'terminal_session_write',
  'terminal_session_resize',
  'terminal_session_signal',
  'terminal_session_close',
])

const SEARCH_LIST_TOOL_NAMES = new Set([
  'read_file',
  'file_outline',
  'read_tool_result',
  'read_source',
  'search_conversation',
  'search_code',
  'grep_file',
  'find_files',
  'list_directory',
  'fetch_page',
  'browser_action',
  'plan_read',
])

const WRITE_TOOL_NAMES = new Set([
  'write_file',
  'edit_file',
  'apply_patch',
  'delete_file',
  'rename_file',
  'rollback_file',
  'apply_artifact_revision',
  'git_commit',
  'git_checkout_file',
  'task_list_write',
])

function normalizeToolName(value = '') {
  return String(value || '').trim().toLowerCase()
}

function withoutStateLine({ addomState, ...body }) {
  void addomState
  return body
}

function stringifyResult(value) {
  if (typeof value === 'string') return value
  if (value == null) return ''
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}

export function resolveToolResultBudgetChars(profile = null, explicitBudgetChars = 0) {
  const requested = Number(explicitBudgetChars || 0)
  const normalizedToolName = normalizeToolName(profile?.toolName || '')
  const normalizedBudgetMode = String(profile?.explorationToolBudgetMode || '').trim().toLowerCase()
  const anthropicLowValueBudgetMap = (
    String(profile?.family || '').trim().toLowerCase() === 'anthropic'
    || String(profile?.id || '').trim() === 'anthropic_strict'
  )
    ? (ANTHROPIC_LOW_VALUE_TOOL_BUDGETS_BY_MODE[normalizedBudgetMode] || ANTHROPIC_RELAXED_LOW_VALUE_TOOL_BUDGETS)
    : null
  const anthropicLowValueToolCap = normalizedToolName && anthropicLowValueBudgetMap
    ? Number(anthropicLowValueBudgetMap[normalizedToolName] || 0)
    : 0
  if (Number.isFinite(requested) && requested > 0) {
    const requestedBudget = Math.max(MIN_TOOL_RESULT_BUDGET_CHARS, Math.trunc(requested))
    if (anthropicLowValueToolCap > 0) {
      return Math.min(requestedBudget, anthropicLowValueToolCap)
    }
    return requestedBudget
  }
  const profileBudget = Number(profile?.perToolOutputPreviewChars || 0)
  if (Number.isFinite(profileBudget) && profileBudget > 0) {
    const normalizedProfileBudget = Math.max(MIN_TOOL_RESULT_BUDGET_CHARS, Math.trunc(profileBudget))
    if (anthropicLowValueToolCap > 0) {
      return Math.min(normalizedProfileBudget, anthropicLowValueToolCap)
    }
    return normalizedProfileBudget
  }
  if (anthropicLowValueToolCap > 0) {
    return Math.max(MIN_TOOL_RESULT_BUDGET_CHARS, anthropicLowValueToolCap)
  }
  return DEFAULT_TOOL_RESULT_BUDGET_CHARS
}

// The budget budgetToolResultForModel applies to one tool on one route, resolved the same way, so a
// tool can size its own output to fit instead of being cut mid-line by the spillover preview.
export function resolveRouteToolResultBudgetChars({ providerId = '', model = '', toolName = '', promptBudgetProfile = null } = {}) {
  const profile = promptBudgetProfile && typeof promptBudgetProfile === 'object'
    ? promptBudgetProfile
    : resolveProviderPromptBudgetProfile({ providerId, modelId: model })
  return resolveToolResultBudgetChars({ ...profile, toolName: normalizeToolName(toolName) })
}

function formatCount(value = 0) {
  return String(Math.max(0, Math.trunc(Number(value || 0) || 0)))
}

function splitsSurrogatePair(value, index) {
  const before = value.charCodeAt(index - 1), after = value.charCodeAt(index)
  return before >= 0xD800 && before <= 0xDBFF && after >= 0xDC00 && after <= 0xDFFF
}

function safePrefix(value, limit) {
  const end = Math.min(value.length, Math.max(0, limit))
  return value.slice(0, splitsSurrogatePair(value, end) ? end - 1 : end)
}

function safeSuffix(value, limit) {
  const start = Math.max(0, value.length - Math.max(0, limit))
  return value.slice(splitsSurrogatePair(value, start) ? start + 1 : start)
}

function trimToBudget(text = '', budgetChars = DEFAULT_TOOL_RESULT_BUDGET_CHARS) {
  const limit = Math.max(0, Math.trunc(Number(budgetChars || 0) || 0))
  const value = String(text || '')
  if (value.length <= limit) return value
  return safePrefix(value, limit)
}

function appendRetrievalInstruction(
  text = '',
  handle = '',
  budgetChars = DEFAULT_TOOL_RESULT_BUDGET_CHARS,
  previewDirection = 'head',
  { headerChars = 0, originalChars = 0, onContinueOffset = () => {} } = {},
) {
  const normalizedHandle = String(handle || '').trim()
  if (!normalizedHandle) return trimToBudget(text, budgetChars)
  const value = String(text || '')
  if (previewDirection === 'head' && originalChars > 0) {
    // Name where the shown head ends, so the model continues there instead of re-reading it.
    const continuation = offset => `\n\n[Full output: ${originalChars} chars. Shown: 0-${offset}. `
      + `Continue with read_tool_result, handle "${normalizedHandle}", offset ${offset}.]`
    const keptChars = Math.min(value.length, Math.max(0, budgetChars - continuation(originalChars).length))
    const kept = safePrefix(value, keptChars)
    const shownOffset = Array.from(kept.slice(headerChars)).length
    onContinueOffset(shownOffset)
    return `${kept}${continuation(shownOffset)}`
  }
  const instruction = `\n\n[Full output: call read_tool_result with handle "${normalizedHandle}".]`
  const availableTextChars = Math.max(0, budgetChars - instruction.length)
  if (value.length <= availableTextChars) return `${value}${instruction}`
  if (previewDirection === 'tail') {
    const lastHeaderLine = '\nspillover_cleanup_deleted_bytes:'
    const lastHeaderLineStart = value.indexOf(lastHeaderLine)
    const lastHeaderLineEnd = lastHeaderLineStart >= 0
      ? value.indexOf('\n', lastHeaderLineStart + lastHeaderLine.length)
      : -1
    if (lastHeaderLineEnd >= 0) {
      const header = value.slice(0, lastHeaderLineEnd + 1)
      const body = value.slice(lastHeaderLineEnd + 1)
      const bodyChars = Math.max(0, availableTextChars - header.length)
      return `${header}${safeSuffix(body, bodyChars)}${instruction}`
    }
    return `${safeSuffix(value, availableTextChars)}${instruction}`
  }
  return `${trimToBudget(value, availableTextChars)}${instruction}`
}

function buildTruncationHeader({
  toolName = '',
  providerId = '',
  model = '',
  profileId = '',
  originalChars = 0,
  omittedChars = 0,
  previewDirection = 'head',
  budgetChars = 0,
  persistence = 'disabled',
  spilloverPersistenceState = '',
  spilloverCleanupState = 'none',
  spilloverCleanupDeletedFileCount = 0,
  spilloverCleanupDeletedBytes = 0,
} = {}) {
  const lines = [
    '[Tool result truncated for model context]',
    `tool: ${toolName || 'unknown'}`,
    `provider: ${providerId || 'unknown'}`,
    `model: ${model || 'unknown'}`,
    `budget_profile: ${profileId || 'unknown'}`,
    `original_chars: ${formatCount(originalChars)}`,
    `omitted_chars: ${formatCount(omittedChars)}`,
    `preview: ${previewDirection || 'head'}`,
    `budget_chars: ${formatCount(budgetChars)}`,
    `full_output_persistence: ${persistence === 'enabled' ? 'enabled' : 'disabled'}`,
    `spillover_persistence_state: ${spilloverPersistenceState || (persistence === 'enabled' ? 'persisted' : 'disabled')}`,
    `spillover_cleanup_state: ${spilloverCleanupState || 'none'}`,
    `spillover_cleanup_deleted_files: ${formatCount(spilloverCleanupDeletedFileCount)}`,
    `spillover_cleanup_deleted_bytes: ${formatCount(spilloverCleanupDeletedBytes)}`,
    '',
  ]
  return lines.join('\n')
}

function buildBudgetedPreview(text = '', {
  toolName = '',
  providerId = '',
  model = '',
  profileId = '',
  previewDirection = 'head',
  budgetChars = DEFAULT_TOOL_RESULT_BUDGET_CHARS,
  persistence = 'disabled',
  spilloverPersistenceState = '',
  spilloverCleanupState = 'none',
  spilloverCleanupDeletedFileCount = 0,
  spilloverCleanupDeletedBytes = 0,
} = {}) {
  const originalChars = String(text || '').length
  let omittedChars = 0
  let preview = ''
  let header = ''
  for (let attempt = 0; attempt < 3; attempt += 1) {
    header = buildTruncationHeader({
      toolName,
      providerId,
      model,
      profileId,
      originalChars,
      omittedChars,
      previewDirection,
      budgetChars,
      persistence,
      spilloverPersistenceState,
      spilloverCleanupState,
      spilloverCleanupDeletedFileCount,
      spilloverCleanupDeletedBytes,
    })
    const previewLimit = Math.max(0, budgetChars - header.length)
    preview = previewDirection === 'tail'
      ? safeSuffix(String(text || ''), previewLimit)
      : safePrefix(String(text || ''), previewLimit)
    const nextOmittedChars = Math.max(0, originalChars - preview.length)
    if (nextOmittedChars === omittedChars) break
    omittedChars = nextOmittedChars
  }
  return {
    text: trimToBudget(`${header}${preview}`, budgetChars),
    omittedChars,
    headerChars: header.length,
  }
}

function summarizeFileChange(fileChange = null) {
  if (!fileChange || typeof fileChange !== 'object') return ''
  const filePath = String(fileChange.filePath || '').trim()
  if (!filePath) return ''
  const changeType = String(fileChange.changeType || 'changed').trim() || 'changed'
  const added = Number(fileChange.addedLines || 0) || 0
  const removed = Number(fileChange.removedLines || 0) || 0
  const renamedFrom = String(fileChange.renamedFrom || '').trim()
  const renameText = renamedFrom ? ` from ${renamedFrom}` : ''
  return `- ${filePath}: ${changeType}${renameText} (+${added} / -${removed})`
}

function buildWriteMetadataPreview({
  toolName = '',
  resultText = '',
  fileChange = null,
  fileChanges = [],
} = {}) {
  const changes = Array.isArray(fileChanges) && fileChanges.length > 0
    ? fileChanges
    : (fileChange ? [fileChange] : [])
  const firstLine = String(resultText || '').trim().split(/\r?\n/).find(Boolean) || ''
  const lines = [
    `${toolName || 'write tool'} completed; large success output was omitted from model context.`,
  ]
  if (firstLine) lines.push(`status: ${firstLine.slice(0, 500)}`)
  const summaries = changes.map(summarizeFileChange).filter(Boolean)
  if (summaries.length > 0) {
    lines.push('changed_files:')
    lines.push(...summaries.slice(0, 20))
    if (summaries.length > 20) lines.push(`- ... ${summaries.length - 20} more file change(s)`)
  } else {
    lines.push('changed_files: unavailable')
  }
  return lines.join('\n')
}

function resolvePreviewDirection({ toolName = '', isError = false } = {}) {
  const normalizedToolName = normalizeToolName(toolName)
  if (isError === true && COMMAND_LIKE_TOOL_NAMES.has(normalizedToolName)) return 'tail'
  if (SEARCH_LIST_TOOL_NAMES.has(normalizedToolName)) return 'head'
  return 'head'
}

function buildMetadata({
  truncated = false,
  providerId = '',
  model = '',
  toolName = '',
  profile = null,
  originalChars = 0,
  resultChars = 0,
  omittedChars = 0,
  previewDirection = 'none',
  budgetChars = DEFAULT_TOOL_RESULT_BUDGET_CHARS,
  persistedOutputHandle = '',
  persistedOutputSha256 = '',
  spilloverPersistenceState = '',
  spilloverCleanupState = 'none',
  spilloverCleanupDeletedFileCount = 0,
  spilloverCleanupDeletedBytes = 0,
  spilloverFailureReasons = [],
  spilloverDegraded = false,
  spilloverRetentionPolicy = null,
} = {}) {
  return {
    truncated: truncated === true,
    providerId: String(providerId || '').trim().toLowerCase(),
    model: String(model || '').trim(),
    toolName: String(toolName || '').trim(),
    budgetProfileId: String(profile?.id || '').trim(),
    originalChars: Math.max(0, Number(originalChars || 0) || 0),
    resultChars: Math.max(0, Number(resultChars || 0) || 0),
    omittedChars: Math.max(0, Number(omittedChars || 0) || 0),
    previewDirection: String(previewDirection || 'none').trim(),
    budgetChars: Math.max(0, Number(budgetChars || 0) || 0),
    persistedOutputHandle: String(persistedOutputHandle || ''),
    persistedOutputSha256: String(persistedOutputSha256 || ''),
    persistence: persistedOutputHandle ? 'enabled' : 'disabled',
    spilloverPersistenceState: String(spilloverPersistenceState || '').trim().toLowerCase(),
    spilloverCleanupState: String(spilloverCleanupState || 'none').trim().toLowerCase(),
    spilloverCleanupDeletedFileCount: Math.max(0, Number(spilloverCleanupDeletedFileCount || 0) || 0),
    spilloverCleanupDeletedBytes: Math.max(0, Number(spilloverCleanupDeletedBytes || 0) || 0),
    spilloverFailureReasons: Array.isArray(spilloverFailureReasons)
      ? spilloverFailureReasons.map((value) => String(value || '').trim()).filter(Boolean)
      : [],
    spilloverDegraded: spilloverDegraded === true,
    spilloverRetentionPolicy: spilloverRetentionPolicy && typeof spilloverRetentionPolicy === 'object'
      ? {
        maxAgeMs: Math.max(0, Number(spilloverRetentionPolicy.maxAgeMs || 0) || 0),
      }
      : null,
  }
}

export function budgetToolResultForModel({
  providerId = '',
  model = '',
  toolName = '',
  result = '',
  approvalWait = null,
  stateLine = '',
  isError = false,
  decision = '',
  promptBudgetProfile = null,
  budgetChars = 0,
  fileChange = null,
  fileChanges = [],
  threadId = '',
  turnId = '', agentRunId = '',
  projectRoot = '',
  userDataPath = '',
} = {}) {
  const normalizedToolName = normalizeToolName(toolName)
  const profile = promptBudgetProfile && typeof promptBudgetProfile === 'object' ? promptBudgetProfile : null
  const resolvedBudgetChars = resolveToolResultBudgetChars(
    profile
      ? {
          ...profile,
          toolName: normalizedToolName || toolName,
        }
      : { toolName: normalizedToolName || toolName },
    budgetChars,
  )
  // A plan tool's state line (addomState on a result, stateLine for an error or refusal string) is a
  // trailer after the body or its preview, never cut. It goes to the model's copy only.
  const carriesState = result && typeof result === 'object' && !Array.isArray(result) && typeof result.addomState === 'string'
  const stateText = (carriesState ? result.addomState : '') || (typeof stateLine === 'string' ? stateLine : '')
  const stateTrailer = stateText ? `\n${stateText}` : ''
  const resultBody = compactPlanToolResult(normalizedToolName, carriesState ? withoutStateLine(result) : result)
  const resultText = stringifyResult(resultBody)
  const trailer = (typeof result === 'string' ? appendApprovalWaitNote('', approvalWait) : '') + stateTrailer
  const outputBudgetChars = resolvedBudgetChars - trailer.length
  const originalChars = resultText.length
  const approved = String(decision || 'approved').trim().toLowerCase() === 'approved'

  if (originalChars <= outputBudgetChars) {
    return {
      resultText: resultText + trailer,
      omittedChars: 0,
      previewDirection: 'none',
      truncationMetadata: buildMetadata({
        providerId,
        model,
        toolName: normalizedToolName || toolName,
        profile,
        originalChars,
        resultChars: originalChars + trailer.length,
        budgetChars: resolvedBudgetChars,
      }),
    }
  }

  const useWriteMetadataPreview = approved
    && isError !== true
    && WRITE_TOOL_NAMES.has(normalizedToolName)
  const spillover = persistToolResultSpillover({
    providerId: String(providerId || '').trim().toLowerCase(),
    model,
    toolName: normalizedToolName || toolName,
    resultText,
    originalChars,
    threadId,
    turnId,
    projectRoot, agentRunId,
    userDataPath,
  })
  const previewDirection = useWriteMetadataPreview
    ? 'metadata'
    : resolvePreviewDirection({ toolName: normalizedToolName, isError })
  const budgetedPreview = useWriteMetadataPreview
    ? buildWriteMetadataPreview({
      toolName: normalizedToolName || toolName,
      resultText,
      fileChange,
      fileChanges,
    })
    : buildBudgetedPreview(resultText, {
      toolName: normalizedToolName || toolName,
      providerId: String(providerId || '').trim().toLowerCase(),
      model,
      profileId: String(profile?.id || '').trim(),
      previewDirection,
      budgetChars: outputBudgetChars,
      persistence: spillover.persistence,
      spilloverPersistenceState: spillover.spilloverPersistenceState,
      spilloverCleanupState: spillover.spilloverCleanupState,
      spilloverCleanupDeletedFileCount: spillover.spilloverCleanupDeletedFileCount,
      spilloverCleanupDeletedBytes: spillover.spilloverCleanupDeletedBytes,
    })
  const previewText = typeof budgetedPreview === 'string' ? budgetedPreview : budgetedPreview.text
  // The offset the model is told to continue from; turn-read-progress.mjs states the same one.
  let continueOffset = null
  const boundedText = appendRetrievalInstruction(
    previewText,
    spillover.persistedOutputHandle,
    outputBudgetChars,
    previewDirection,
    { headerChars: Number(budgetedPreview?.headerChars) || 0, originalChars: Array.from(String(resultText || '')).length,
      onContinueOffset: offset => { continueOffset = offset } },
  )
  const omittedChars = typeof budgetedPreview === 'object' && budgetedPreview
    ? Math.max(0, Number(budgetedPreview.omittedChars || 0) || 0)
    : Math.max(0, originalChars - boundedText.length)

  return {
    resultText: boundedText + trailer,
    omittedChars,
    previewDirection,
    ...(continueOffset === null ? {} : { continueOffset }),
    truncationMetadata: buildMetadata({
      truncated: true,
      providerId,
      model,
      toolName: normalizedToolName || toolName,
      profile,
      originalChars,
      resultChars: boundedText.length + trailer.length,
      omittedChars,
      previewDirection,
      budgetChars: resolvedBudgetChars,
      persistedOutputHandle: spillover.persistedOutputHandle,
      persistedOutputSha256: spillover.persistedOutputSha256,
      spilloverPersistenceState: spillover.spilloverPersistenceState,
      spilloverCleanupState: spillover.spilloverCleanupState,
      spilloverCleanupDeletedFileCount: spillover.spilloverCleanupDeletedFileCount,
      spilloverCleanupDeletedBytes: spillover.spilloverCleanupDeletedBytes,
      spilloverFailureReasons: spillover.spilloverFailureReasons,
      spilloverDegraded: spillover.spilloverDegraded,
      spilloverRetentionPolicy: spillover.spilloverRetentionPolicy,
    }),
  }
}
