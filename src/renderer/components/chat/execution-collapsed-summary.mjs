import { isDelegationOffItem, translateExecutionLabel } from './live-execution-stream-labels.mjs'
import { formatCountPart, isStoredResultRead } from './live-execution-stream-clusters.mjs'
import { extractPatchTargetOperations } from '../../../common/chat/patch-target-headers.mjs'

const ACTION_PRIORITY = ['file_edit', 'file_rename', 'file_save_attachment', 'file_write', 'folder_create', 'file_delete', 'file_rollback', 'git_commit', 'git_restore', 'file_show', 'image_generate', 'agent', 'agent_start', 'agent_change', 'agent_message', 'agent_message_received', 'web_search', 'web', 'browser', 'search', 'command', 'file_read', 'file_outline', 'file_list', 'conversation_search', 'conversation_read']
const SUCCESS_STATES = new Set(['succeeded', 'done', 'completed', 'success'])
const COUNTED_KINDS = ['image_generate', 'agent', 'agent_start', 'agent_message', 'agent_message_received']

function firstRunIndex(tools, toolKind) {
  const index = tools.findIndex((item) => item.toolKind === toolKind)
  return index < 0 ? tools.length : index
}

function flattenToolItems(items = []) {
  return items.flatMap((item) =>
    item?.kind === 'cluster' ? flattenToolItems(item.items || []) : item?.kind === 'tool' ? [item] : [],
  )
}

export function collectExecutionToolItems({ items = [] } = {}) {
  return flattenToolItems(items || [])
}

function isFailedTool(item) {
  return ['failed', 'error'].includes(item.state) && item.statusMark !== '–'
}

// Kinds that always act on a path, page or search. Agent records saved before their input was kept
// have none, and each such call is a separate action, never one merged by tool name.
const IDENTIFIED_KINDS = new Set(['file_read', 'file_outline', 'file_list', 'file_write', 'file_save_attachment', 'folder_create', 'file_edit', 'file_delete', 'web', 'web_search', 'search', 'conversation_search'])
// A browser step that names no page (find, click, inspect) is still counted in the header; its failures
// keep matching by tool name, so a corrected click does not read as failed.
const COUNTED_UNNAMED_KINDS = new Set([...IDENTIFIED_KINDS, 'browser', 'conversation_read'])

const isWindowsPathPlatform = typeof process !== 'undefined' && process?.platform
  ? process.platform === 'win32'
  : /win/i.test(String(globalThis.navigator?.platform || ''))
const normalizeTargetPath = (value) => {
  const normalized = String(value || '').trim().replace(/\\/g, '/').replace(/^(\.\/)+/, '')
  return isWindowsPathPlatform ? normalized.toLowerCase() : normalized
}

function targetPaths(item = {}) {
  const input = item.toolInput?.args && typeof item.toolInput.args === 'object' ? item.toolInput.args : item.toolInput
  const structured = Array.isArray(input?.targetPaths) ? input.targetPaths : null
  const paths = structured ? [...structured] : [input?.path, input?.filePath, input?.file_path, input?.targetFile, input?.target_file, input?.relativePath,
    input?.old_path, input?.new_path, item.pathKey, item.fullIdentity]
  if (Array.isArray(input?.targetOperations)) {
    paths.push(...input.targetOperations.flatMap((operation) => operation.operation === 'move'
      ? [operation.from, operation.to, operation.path]
      : [operation.path]))
  } else if (String(item.toolName || '').toLowerCase().includes('patch')) {
    const patch = String(input?.patch || input?.input || '')
    paths.push(...extractPatchTargetOperations(patch).flatMap((operation) => operation.operation === 'move'
      ? [operation.from, operation.to]
      : [operation.path]))
  }
  return [...new Set(paths.map(normalizeTargetPath).filter(Boolean))]
}

function targetOperations(item = {}) {
  const input = item.toolInput?.args && typeof item.toolInput.args === 'object' ? item.toolInput.args : item.toolInput
  if (Array.isArray(input?.targetOperations) && input.targetOperations.length > 0) {
    return input.targetOperations.map(({ path, operation, from, to }) => ({
      operation,
      ...(operation === 'move'
        ? { ...(from ? { from: normalizeTargetPath(from) } : {}), ...(to ? { to: normalizeTargetPath(to) } : {}), ...(path ? { path: normalizeTargetPath(path) } : {}) }
        : { path: normalizeTargetPath(path) }),
    })).filter((entry) => entry.operation === 'move' ? Boolean(entry.from || entry.to || entry.path) : Boolean(entry.path))
  }
  if (String(item.toolName || '').toLowerCase().includes('patch')) {
    const extracted = extractPatchTargetOperations(String(input?.patch || input?.input || ''))
      .map(({ path, operation, from, to }) => ({ operation,
        ...(operation === 'move' ? { from: normalizeTargetPath(from), to: normalizeTargetPath(to) } : { path: normalizeTargetPath(path) }) }))
      .filter((entry) => entry.operation === 'move' ? Boolean(entry.from && entry.to) : Boolean(entry.path))
    if (extracted.length > 0) return extracted
  }
  return targetPaths(item).map((path) => ({ path, operation: 'update' }))
}

function isPatchTool(item = {}) {
  return ['apply_patch', 'workspace_apply_patch'].includes(String(item.toolName || '').toLowerCase())
}

function isStructuralFailure(item = {}) {
  if (!isFailedTool(item)) return false
  if (isInspectionRequired(item)) return true
  if (!isPatchTool(item) || !(item.failureClass || item.failureReasonCode)) return false
  // Patch failures need path and operation evidence before a later success can replace them.
  return true
}

function operationEvidence(item = {}) {
  if (isPatchTool(item)) return targetOperations(item)
  const input = item.toolInput?.args && typeof item.toolInput.args === 'object' ? item.toolInput.args : item.toolInput
  if (item.toolKind === 'file_rename') {
    const from = normalizeTargetPath(input?.old_path || input?.from || '')
    const to = normalizeTargetPath(input?.new_path || input?.to || '')
    return from && to ? [{ operation: 'move', from, to }] : []
  }
  const operation = item.toolKind === 'file_delete' ? 'delete'
    : ['file_edit', 'file_write'].includes(item.toolKind) ? 'update' : ''
  if (!operation) return []
  const evidence = targetPaths(item).map((path) => ({ operation, path }))
  if (item.toolKind === 'file_write') {
    evidence.push(...targetPaths(item).map((path) => ({ operation: 'create', path })))
  }
  evidence.push(...(item.createdFilePaths || []).map(normalizeTargetPath).filter(Boolean)
    .map((path) => ({ operation: 'create', path })))
  return evidence
}

function operationIdentity(operation) {
  return operation.operation === 'move'
    ? operation.from && operation.to ? `move:${operation.from}->${operation.to}` : ''
    : operation.path ? `${operation.operation}:${operation.path}` : ''
}

// The raw path keeps same-name attachments and plans apart; the shown name is shortened.
function actionKey(item) {
  // One active managed plan document exists per thread; a failed edit carries no savedCopyPath
  // while its successful retry carries Plan.md, so both must share a single action key.
  if (String(item.toolName || '').trim().toLowerCase() === 'plan_document_write') {
    return `${item.toolKind}:plan_document_write`
  }
  // A browser step is its action on its target (the page or element its label names). Its free-text
  // detail differs between a failed attempt and its retry, so it never decides which step repeats which.
  if (item.toolKind === 'browser' && browserActionOf(item)) {
    return `browser:${browserActionOf(item)}:${String(item.identity || '').trim().toLowerCase()}`
  }
  const paths = targetPaths(item)
  if (paths.length > 1) return `${item.toolKind}:targets:${paths.slice().sort().join('|')}`
  const identity = item.pathKey || item.fullIdentity || (paths.length === 1 ? paths[0] : item.identity)
  if (!identity && IDENTIFIED_KINDS.has(item.toolKind)) return `${item.toolKind}:#${item.sessionId || ''}`
  return `${item.toolKind}:${identity || item.toolName || item.sessionId || ''}`
}

// A failure counts only while the latest outcome of the same action is still a failure. A delegation
// the tool's schema refused never started an agent, and its task text has no stable identity, so
// it counts as corrected when the very next delegation of the same kind succeeded or is still
// running (a retry waiting on its card or its agents is not a failure yet); a refused call can
// carry the canonical tool name while its retry carries the alias. A search fails on its pattern
// and changes nothing, so one that failed counts as corrected once a later search with the same
// tool succeeded: a rejected pattern retried another way is a slip the turn recovered from.
// Only a pattern or input the model wrote counts; a denied, blocked or timed-out search stays a failure.
// A browser action that missed its element or had bad input changed nothing on the page either, so
// it counts as corrected once a later browser action of the same kind (type, click...) succeeded:
// the model found the right element and did the step. A failed wait_for stays: the state it waited
// for never came, whatever a later wait found. A denied or timed-out step stays too.
// Other tools keep their per-target rule: a success elsewhere never clears a refused call.
const DELEGATION_KINDS = new Set(['agent', 'agent_start'])
const ENDED_STATES = new Set([...SUCCESS_STATES, 'failed', 'error', 'cancelled', 'canceled', 'interrupted'])
const isRunningTool = (item) => Boolean(item.state) && !ENDED_STATES.has(String(item.state).toLowerCase())

const SEARCH_TOOLS = new Set(['search_code', 'find_files'])
const SEARCH_SLIP_CODES = new Set(['search_pattern_invalid', 'schema_rejected', 'arguments_parse_failed'])
const BROWSER_SLIP_CODES = new Set(['browser_element_not_found', 'browser_invalid_input'])
const browserActionOf = (item) => String(item.toolInput?.action || item.toolInput?.args?.action || '').trim().toLowerCase()
const BROWSER_UNRECOVERABLE_ACTIONS = new Set(['wait_for'])
const INSPECTION_TOOLS = new Set(['search_code', 'find_files', 'grep_file', 'list_directory', 'read_file', 'file_outline', 'view_file_range'])
// A look-up aimed at a path that is missing or of the other kind (a file given to a folder search, a folder
// given to a read) changed nothing, and its error names the right tool; it never makes the turn fail.
const NOT_FOUND_CODES = new Set(['file_not_found', 'not_found', 'path_not_found', 'search_directory_not_found', 'symbol_not_found',
  'directory_not_found', 'path_not_directory', 'path_is_directory'])
const isActualFileRead = (item) => item?.toolKind === 'file_read' && String(item?.toolName || '').trim().toLowerCase() !== 'file_outline'

function isNotFoundInspectionMiss(item) {
  const toolName = String(item.toolName || '').trim().toLowerCase()
  const reason = String(item.failureReasonCode || '').trim().toLowerCase()
  const failureClass = String(item.failureClass || '').trim().toLowerCase()
  return INSPECTION_TOOLS.has(toolName)
    && (NOT_FOUND_CODES.has(reason) || ['file_not_found', 'not_found', 'path_not_found'].includes(failureClass))
}

function isInspectionRequired(item) {
  return item.failureReasonCode === 'inspection_required'
    || String(item.failureClass || '').toUpperCase() === 'FILE_INSPECTION_REQUIRED'
}

function recoveredReadProbes(tools) {
  const created = new Set()
  const nextDelegationSucceeded = new Map()
  const laterSearchSucceeded = new Set()
  const laterBrowserActionSucceeded = new Set()
  const recovered = new Set()
  for (let index = tools.length - 1; index >= 0; index -= 1) {
    const item = tools[index]
    const toolName = String(item.toolName || '').trim().toLowerCase()
    if (SUCCESS_STATES.has(item.state)) {
      for (const path of item.createdFilePaths || []) created.add(normalizeTargetPath(path))
      if (SEARCH_TOOLS.has(toolName)) laterSearchSucceeded.add(toolName)
      if (item.toolKind === 'browser' && browserActionOf(item)) laterBrowserActionSucceeded.add(browserActionOf(item))
    }
    if (isFailedTool(item) && item.toolKind === 'browser' && BROWSER_SLIP_CODES.has(String(item.failureReasonCode || ''))
      && !BROWSER_UNRECOVERABLE_ACTIONS.has(browserActionOf(item)) && laterBrowserActionSucceeded.has(browserActionOf(item))) {
      recovered.add(item)
      continue
    }
    if (isFailedTool(item) && laterSearchSucceeded.has(toolName) && SEARCH_SLIP_CODES.has(String(item.failureReasonCode || ''))) {
      recovered.add(item)
      continue
    }
    if (DELEGATION_KINDS.has(item.toolKind)) {
      const corrected = isFailedTool(item) && item.failureReasonCode === 'schema_rejected'
        && nextDelegationSucceeded.get(item.toolKind) === true
      nextDelegationSucceeded.set(item.toolKind, corrected || SUCCESS_STATES.has(item.state) || isRunningTool(item))
      if (corrected) {
        recovered.add(item)
        continue
      }
    }
    const path = targetPaths(item)[0]
    if ((item.toolKind === 'file_read' || item.toolKind === 'file_outline') && isFailedTool(item) && item.failureReasonCode === 'file_not_found' && path && created.has(path)) recovered.add(item)
  }

  for (let index = 0; index < tools.length; index += 1) {
    const failed = tools[index]
    if (!isStructuralFailure(failed)) continue
    if (!['file_edit', 'file_write'].includes(failed.toolKind)) continue
    const targetOps = targetOperations(failed)
    const targetInput = failed.toolInput?.args && typeof failed.toolInput.args === 'object' ? failed.toolInput.args : failed.toolInput
    const originalOperations = [...new Set(targetOps.map(operationIdentity).filter(Boolean))]
    if (originalOperations.length === 0 || targetOps.some((operation) => !operationIdentity(operation))
      || targetInput?.targetPathsTruncated === true) continue
    const targetSources = new Set(targetOps.flatMap((operation) => {
      if (operation.operation === 'create') return []
      return operation.operation === 'move' ? [operation.from, operation.to] : [operation.path]
    }).filter(Boolean))
    const priorSourcesRead = new Set()
    if (isInspectionRequired(failed) && targetSources.size > 1) {
      for (let prev = 0; prev < index; prev += 1) {
        const earlier = tools[prev]
        if (isActualFileRead(earlier) && SUCCESS_STATES.has(earlier.state)) {
          for (const path of targetPaths(earlier)) priorSourcesRead.add(path)
        }
      }
    }
    const completeEvidence = new Set()
    const sourcesRead = new Set()
    for (let next = index + 1; next < tools.length; next += 1) {
      const candidate = tools[next]
      if (!SUCCESS_STATES.has(candidate.state)) continue
      if (isActualFileRead(candidate)) {
        for (const path of targetPaths(candidate)) sourcesRead.add(path)
        continue
      }
      const evidenceInput = candidate.toolInput?.args && typeof candidate.toolInput.args === 'object' ? candidate.toolInput.args : candidate.toolInput
      if (evidenceInput?.targetPathsTruncated === true) continue
      const evidence = operationEvidence(candidate)
      const identities = new Set(evidence.map(operationIdentity).filter(Boolean))
      const readTargetAfterFailure = [...sourcesRead].some((path) => targetSources.has(path))
      for (const original of targetOps) {
        const identity = operationIdentity(original)
        const source = original.operation === 'move' ? original.from : original.path
        if (!identity || !identities.has(identity)) continue
        if (isInspectionRequired(failed) && original.operation !== 'create') {
          const readSource = sourcesRead.has(source)
            || (targetSources.size > 1 && readTargetAfterFailure && priorSourcesRead.has(source))
          if (!readSource) continue
        }
        completeEvidence.add(identity)
      }
    }
    if (originalOperations.every((operation) => completeEvidence.has(operation))) recovered.add(failed)
  }
  return recovered
}

// Failures a later step corrected, so the steps and the header agree on what is still failing.
export function recoveredExecutionFailures(tools = []) {
  return recoveredReadProbes(tools)
}

function unresolvedFailedTools(tools = [], recovered = recoveredReadProbes(tools)) {
  const latest = new Map()
  for (let index = 0; index < tools.length; index += 1) {
    const item = tools[index]
    if (recovered.has(item) || (!isFailedTool(item) && !SUCCESS_STATES.has(item.state))) continue
    const key = isStructuralFailure(item)
      ? `${actionKey(item)}:structural:${item.sessionId || index}`
      : actionKey(item)
    latest.set(key, item)
  }
  return [...latest.values()].filter((item) => isFailedTool(item) && !isNotFoundInspectionMiss(item))
}

// Commands whose latest outcome succeeded, each counted once; a rerun that failed is said as a failure instead.
function succeededCommandCount(tools = [], recovered = new Set()) {
  const latest = new Map()
  for (const item of tools) {
    if (item.toolKind !== 'command' || recovered.has(item)) continue
    if (isFailedTool(item) || SUCCESS_STATES.has(item.state)) latest.set(actionKey(item), item)
  }
  return [...latest.values()].filter((item) => SUCCESS_STATES.has(item.state)).length
}

export function hasUnresolvedExecutionFailures(options) {
  return unresolvedFailedTools(collectExecutionToolItems(options)).length > 0
}

// Verb-first locales write counts as "Verb · N files"; the header already joins actions with " · ", so join the
// verb with a space. Verb-final locales write the whole phrase in their own order and pass through unchanged.
function headerCountPart(toolKind, count) {
  return formatCountPart(toolKind, count).replace(' · ', ' ')
}

export function summarizeExecutionActions(options) {
  return summarizeExecutionHeader(options).summary
}

export function summarizeExecutionHeader({ items = [], t, subagentCount = 0, agentCutOffCount = null, turnAgentCount = null } = {}) {
  const tools = collectExecutionToolItems({ items })
  const recovered = recoveredReadProbes(tools)
  const unresolved = unresolvedFailedTools(tools, recovered)
  const failedCount = unresolved.length
  const failedCommands = unresolved.filter((item) => item.toolKind === 'command').length
  const actions = new Map()
  const unnamed = new Map()
  // Reopening a stored result reads more of a file already counted, not another file.
  const readsFiles = tools.some((item) => item.toolKind === 'file_read' && item.identity && !isStoredResultRead(item))
  for (const item of tools) {
    if (recovered.has(item) || (readsFiles && isStoredResultRead(item))) continue
    // A multi-file apply_patch counts every distinct target file rather than collapsing into "Edited 1 file".
    if (isPatchTool(item) && SUCCESS_STATES.has(item.state)) {
      const patchFiles = [...new Set(targetOperations(item).map((operation) => (
        operation.operation === 'move' ? (operation.to || operation.path || operation.from) : operation.path
      )).filter(Boolean))]
      if (patchFiles.length > 0) {
        for (const path of patchFiles) {
          actions.set(`${item.toolKind}:${path}`, { ...item, identity: path, fullIdentity: path, pathKey: path })
        }
        continue
      }
    }
    // The browser is counted in times, as its step row is, so two visits to one page are two uses.
    if ((!item.identity || item.toolKind === 'browser') && COUNTED_UNNAMED_KINDS.has(item.toolKind) && SUCCESS_STATES.has(item.state)) {
      unnamed.set(item.toolKind, (unnamed.get(item.toolKind) || 0) + 1)
      continue
    }
    if (!item.identity || !item.label || item.toolKind === 'command_summary' || item.toolKind === 'command') continue
    const rawKey = item.pathKey || item.fullIdentity || item.identity
    const key = `${item.toolKind}:${item.toolKind === 'file_edit' ? normalizeTargetPath(rawKey) : rawKey}`
    const previous = actions.get(key)
    // The latest settled outcome names the action, so a retry that failed again reads as failed.
    if (!previous || SUCCESS_STATES.has(item.state) || isFailedTool(item)) actions.set(key, item)
  }
  // Generated images and agent work have no name to show, and a command's text is code that would crowd out the
  // other actions, so the header counts them instead; the steps keep each command.
  // Waiting for an agent is bookkeeping and stays out of the header.
  // A delegation that started its helpers in the background counts them as started.
  const startedInBackground = tools.filter((item) => item.toolKind === 'agent' && SUCCESS_STATES.has(item.state))
    .reduce((total, item) => total + (item.agentStarted || 0), 0)
  const rawCounts = new Map(COUNTED_KINDS.map((toolKind) => [toolKind, tools
    .filter((item) => item.toolKind === toolKind && SUCCESS_STATES.has(item.state))
    .reduce((total, item) => total + (toolKind === 'agent' ? item.agentCount ?? 1 : 1), 0)
    + (toolKind === 'agent_start' ? startedInBackground : 0)]))
  // Each delegation counts the helpers it started, so a helper given a second task would count
  // twice. With the agent graph known, the header names no more agents than the turn's distinct
  // helper conversations: those started first, then those that ran in the foreground.
  if (Number.isFinite(turnAgentCount) && rawCounts.has('agent_start') && rawCounts.has('agent')) {
    const distinct = Math.max(0, Math.trunc(turnAgentCount))
    const started = Math.min(rawCounts.get('agent_start'), distinct)
    rawCounts.set('agent_start', started)
    rawCounts.set('agent', Math.min(rawCounts.get('agent'), distinct - started))
  }
  // A /pipeline, /review or /council turn runs its agents without a delegate call; the graph counts them.
  // Only with no delegate call at all: a refused or stopped one keeps its own outcome in the header.
  if (Number.isFinite(turnAgentCount) && turnAgentCount > 0 && !tools.some((item) => DELEGATION_KINDS.has(item.toolKind))) {
    rawCounts.set('agent', Math.trunc(turnAgentCount))
  }
  for (const [toolKind, count] of rawCounts) {
    if (count > 0) actions.set(toolKind, { toolKind, state: 'succeeded', label: headerCountPart(toolKind, count) })
  }
  for (const [toolKind, count] of unnamed) {
    actions.set(`${toolKind}:#`, { toolKind, state: 'succeeded', count, label: headerCountPart(toolKind, count) })
  }
  const commands = succeededCommandCount(tools, recovered)
  if (commands > 0) actions.set('command', { toolKind: 'command', state: 'succeeded', label: headerCountPart('command', commands) })
  // Helpers that did not finish are said as such, after the ones that ran.
  const agentTools = tools.filter((item) => item.toolKind === 'agent' && SUCCESS_STATES.has(item.state))
  const agentOutcomes = [
    ['agentStopped', 'stopped', agentTools.reduce((total, item) => total + (item.agentStopped || 0), 0)],
    ['agentCutOff', 'cut off', agentCutOffCount ?? agentTools.reduce((total, item) => total + (item.agentCutOff || 0), 0)],
    ['agentFailed', 'failed', agentTools.reduce((total, item) => total + (item.agentFailed || 0), 0)],
  ].filter(([, , count]) => count > 0)
    .map(([key, verb, count]) => translateExecutionLabel(`clusters.${key}`, `${count} agent${count === 1 ? '' : 's'} ${verb}`, { count }))
  const ordered = [...actions.values()]
    .sort((left, right) => {
      const priority = (item) => {
        const index = ACTION_PRIORITY.indexOf(item.toolKind)
        return index < 0 ? ACTION_PRIORITY.length : index
      }
      return priority(left) - priority(right)
    })
  // The header says which kinds of work ran, counted; file names and addresses stay in the steps so a long
  // run does not fill it. Failed and denied actions are counted after them, never as work done.
  const groups = new Map()
  for (const item of ordered) {
    if (SUCCESS_STATES.has(item.state)) groups.set(item.toolKind, [...(groups.get(item.toolKind) || []), item])
  }
  // An entry without a name was counted above (agents, commands, images) and keeps its label.
  const visible = [...groups.values()].map((group) => ({
    toolKind: group[0].toolKind, state: 'succeeded',
    label: group.length === 1 && !group[0].identity
      ? group[0].label
      : headerCountPart(group[0].toolKind, group.reduce((total, item) => total + (item.count ?? 1), 0)),
  })).slice(0, 3)
    // Priority picks which three kinds the header names; they read in the order they first ran.
    .sort((left, right) => firstRunIndex(tools, left.toolKind) - firstRunIndex(tools, right.toolKind))
  // Only a refusal counts as denied. A step the user's Stop ended shares the "–" mark but carries no
  // deny reason; the header already says the turn was stopped.
  const deniedCount = tools.filter((item) => item.statusMark === '–' && item.denyReason && !isDelegationOffItem(item)).length
  const delegationOff = tools.some((item) => isDelegationOffItem(item))
  // Helpers the agents started themselves follow the agents, so the turn's whole team is visible.
  const subagents = Math.max(0, Math.trunc(Number(subagentCount)) || 0)
  const subagentLabel = subagents > 0
    ? translateExecutionLabel('clusters.subagents', `${subagents} subagent${subagents === 1 ? '' : 's'}`, { count: subagents })
    : ''
  const labels = visible.flatMap((item) => (item.toolKind === 'agent' && subagentLabel ? [item.label, subagentLabel] : [item.label]))
  if (subagentLabel && !visible.some((item) => item.toolKind === 'agent')) labels.push(subagentLabel)
  labels.push(...agentOutcomes)
  const failures = []
  if (failedCommands > 0) {
    failures.push(translateExecutionLabel('clusters.commandFailed',
      `${failedCommands} command${failedCommands === 1 ? '' : 's'} failed`, { count: failedCommands }))
  }
  // Recovered failures stay in the expanded steps; the header counts only what is still failing.
  const otherFailures = Math.max(0, failedCount - failedCommands)
  // A page the model could not open is not a step of the work that went wrong, and it says so.
  if (otherFailures > 0 && unresolved.every((item) => ['command', 'web'].includes(item.toolKind))) {
    failures.push(translateExecutionLabel('clusters.pagesFailed',
      `${otherFailures} page${otherFailures === 1 ? '' : 's'} not opened`, { count: otherFailures }))
  } else if (otherFailures > 0)
    failures.push(
      t('core:executionStream.header.failedSteps', {
        count: otherFailures,
        defaultValue: `${otherFailures} step${otherFailures === 1 ? '' : 's'} failed`,
      }),
    )
  const notices = []
  if (deniedCount > 0) notices.push(translateExecutionLabel('clusters.denied', `${deniedCount} denied`, { count: deniedCount }))
  if (delegationOff) notices.push(translateExecutionLabel('status.delegationOff', 'Agent delegation off'))
  return {
    summary: [...labels, ...failures, ...notices].join(' · '),
    actions: [...labels, ...notices].join(' · '),
    failures: failures.join(' · '),
  }
}
