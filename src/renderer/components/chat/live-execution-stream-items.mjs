import i18n from '../../i18n/init.mjs'
import { mergeReasoningChunks } from '../../store/chat/live-execution-store-reasoning.mjs'
import { normalizeReasoningPreview } from './live-execution-reasoning-render.mjs'
import {
  backgroundStartJob,
  buildExecutionEvidenceSections,
  hasUsefulExecutionEvidence,
} from './execution-evidence-view-model.mjs'
import {
  formatExecutionToolLabel,
  resolveExecutionToolLabelParts,
  resolveReadTargetQualifier,
  resolveShortToolIdentity,
  resolveBackgroundStartLabelParts,
  resolveCommandReasonLabelParts,
  resolveBackgroundStopLabelParts,
  resolveTerminalActionLabel,
  executionLabelLanguage,
  resolveToolStatusPresentation,
  translateExecutionLabel,
} from './live-execution-stream-labels.mjs'
import { browserActionSelector, changedUnasked, partlyFilled, resolveBrowserActionLabelParts } from './browser-action-labels.mjs'
import { formatToolClusterSummary, projectExecutionStreamClusters } from './live-execution-stream-clusters.mjs'
import { getItemRawText, mergeAdjacentThoughts, setItemRawText } from './live-execution-stream-thoughts.mjs'
import { extractToolIdentityDetail, resolveToolDisplayPath, stripInternalApprovalDetail } from '../../../common/chat/tool-identity.mjs'

function normalizeState(value = '') {
  return String(value || '').trim().toLowerCase()
}

// A task list write's row says what it changed. Its result starts with a fixed sentence for that
// (task-list-state.mjs CHANGE_LINES); "Task list updated." keeps the shared label.
const TASK_LIST_CHANGE_LABELS = [
  ['No change:', 'taskListUnchanged', 'Task list unchanged'],
  ['Notes updated.', 'taskListNotesUpdated', 'Updated notes'],
  ['Task list and notes updated.', 'taskListAndNotesUpdated', 'Updated task list and notes'],
]
const TASK_LIST_DONE_STATES = new Set(['succeeded', 'done', 'completed', 'success'])
function taskListChangeLabel(toolKind, state, result) {
  if (toolKind !== 'task_list' || !TASK_LIST_DONE_STATES.has(state)) return ''
  const found = TASK_LIST_CHANGE_LABELS.find(([lead]) => String(result || '').startsWith(lead))
  return found ? translateExecutionLabel(`toolLabels.${found[1]}`, found[2]) : ''
}

// A failed step with nothing to name (a terminal that did not open, a refused plan write) says why it failed.
const UNNAMED_FAILURE_REASON_MAX_CHARS = 160
function unnamedFailureReason({ toolKind, toolName, state, identity, result }) {
  if ((toolKind !== 'command' && toolName !== 'plan_document_write') || identity || !['failed', 'error'].includes(state)) return ''
  const line = String(result || '').replace(/^Tool error:\s*/i, '').split(/\r?\n/).find((entry) => entry.trim())?.trim() || ''
  return line.length > UNNAMED_FAILURE_REASON_MAX_CHARS ? `${line.slice(0, UNNAMED_FAILURE_REASON_MAX_CHARS - 1).trimEnd()}…` : line
}

// A finished command with a nonzero code did run, so it is no failure, but it did not succeed either.
function nonzeroExitNote({ toolKind, state, exitCode }) {
  if (toolKind !== 'command' || !['succeeded', 'done', 'completed', 'success'].includes(state)) return ''
  if (!Number.isInteger(exitCode) || exitCode === 0) return ''
  return i18n?.isInitialized
    ? i18n.t('core:backgroundJobs.status.exitedCode', { defaultValue: 'Exited with code {{code}}', code: exitCode, lng: executionLabelLanguage() })
    : `Exited with code ${exitCode}`
}

function buildToolItem(session = {}) {
  const toolKind = String(session?.toolKind || 'tool').trim().toLowerCase()
  const state = normalizeState(session?.state || session?.status)
  const presentation = resolveToolStatusPresentation(state)
  const outputs = Array.isArray(session?.outputs) ? session.outputs : []
  const toolName = String(session?.toolName || '').trim().toLowerCase()
  const hideEvidence = toolKind === 'agent_message_received'
  const input = hideEvidence
    ? ''
    : (stripInternalApprovalDetail(session?.inputDetail)
      || extractToolIdentityDetail({
        detail: session?.detail,
        toolKind,
      })
      || (toolName === 'plan_document_write' && !['failed', 'error'].includes(state) ? 'Plan.md' : ''))
  // A delegation step's input is planner counters, not a name worth a tooltip.
  // The display path shortens attachment mirrors and managed plans, so counts use the raw path.
  const pathKey = toolKind === 'agent' || hideEvidence ? '' : stripInternalApprovalDetail(session?.fullIdentity ?? input)
  const fullIdentity = resolveToolDisplayPath(pathKey)
  const result = hideEvidence ? '' : stripInternalApprovalDetail(session?.detail)
  const expandedEvidence = {
    input: fullIdentity || (toolKind === 'browser' ? browserActionSelector(session?.toolInput) : ''),
    outputs: hideEvidence ? [] : outputs,
    outputTruncated: hideEvidence ? false : session?.outputTruncated === true,
    result,
    exitCode: session?.exitCode,
    durationMs: session?.durationMs,
    approvalWaitMs: session?.approvalWaitMs,
    startedAt: Number(session?.startedAt || 0) || 0,
    completedAt: Number(session?.completedAt || 0) || 0,
    // The step started but its completion was never recorded (the agent moved on or the run ended).
    completionMissing: session?.toolOutcome?.code === 'agent_tool_completion_missing',
  }
  // A screenshot shows its picture under the row; the text beside it is written for the model.
  const imageId = toolKind === 'browser' ? String(session?.capturedImageId || '') : ''
  // A form filled in only in part, or that changed by itself, keeps it: the picture does not say which fields.
  const needsText = toolKind === 'browser' && Boolean(partlyFilled(session?.toolInput, result) || changedUnasked(session?.toolInput, result))
  const evidenceSections = hideEvidence || (imageId && !needsText)
    ? []
    : buildExecutionEvidenceSections({
      toolKind,
      evidence: expandedEvidence,
    })
  const identity = resolveShortToolIdentity(toolKind, input)
  if (toolKind === 'command_summary') {
    const summary = input || result || 'Command summary'
    return {
      id: `tool:${String(session?.id || '')}`,
      kind: 'tool',
      sessionId: String(session?.id || ''),
      toolKind,
      state,
      label: summary,
      verb: summary,
      identity: '',
      fullIdentity: '',
      statusMark: '',
      accessibleStatus: '',
      expandable: false,
      expandedEvidence,
      evidenceSections: [],
    }
  }
  const failedLike = ['failed', 'error', 'cancelled', 'canceled', 'interrupted'].includes(state)
  // The app's own drawing instructions say nothing about the work, and two of them read as one step repeated.
  if (toolKind === 'guide_read' && !failedLike) return null
  // Drop unnamed generic tool failures/orphans — they render as "Tool failed" noise.
  // Keep successful generic "Ran tool" rows for provider-parity fixtures.
  if (
    toolKind === 'tool'
    && failedLike
    && !identity
    && !hasUsefulExecutionEvidence(evidenceSections)
  ) {
    return null
  }
  // Also hide active unnamed generic placeholders ("Running tool…") with no evidence yet.
  if (
    toolKind === 'tool'
    && ['queued', 'active', 'running', 'pending'].includes(state)
    && !identity
    && !hasUsefulExecutionEvidence(evidenceSections)
  ) {
    return null
  }
  // Pre-execution browser input/element misses arrive via approval policy checks, not user or policy denials.
  const effectiveDenyReason = ['browser_invalid_input', 'browser_element_not_found'].includes(session.failureReasonCode)
    ? ''
    : session.denyReason
  // The recorded failure category (rate limit, blocked page, budget); older records have none.
  const failureCategory = String(session.toolOutcome?.category || '')
  const genericLabelParts = resolveExecutionToolLabelParts({
    toolKind,
    state,
    inputDetail: input,
    denyReason: effectiveDenyReason,
    category: failureCategory,
    agentName: session.agentName,
    awaitingApproval: session.awaitingApproval === true,
    failureReasonCode: session.failureReasonCode || '',
  })
  const terminalActionLabel = !genericLabelParts.identity && !effectiveDenyReason
    ? resolveTerminalActionLabel(session.terminalAction, state)
    : ''
  // A browser step is named by its action and target; a denied or waiting one keeps the shared wording.
  const browserLabelParts = toolKind === 'browser' && !effectiveDenyReason && session.awaitingApproval !== true
    ? resolveBrowserActionLabelParts({ toolInput: session.toolInput, state, result })
    : null
  const backgroundStopParts = !effectiveDenyReason && session.awaitingApproval !== true
    ? resolveBackgroundStopLabelParts({ toolName, state, inputDetail: input }) : null
  const backgroundStartParts = toolKind === 'command' && backgroundStartJob(result)
    ? resolveBackgroundStartLabelParts({ state, inputDetail: input }) : null
  const commandReasonParts = resolveCommandReasonLabelParts({
    toolKind, toolInput: session.toolInput, state, parts: backgroundStartParts || genericLabelParts, startedInBackground: Boolean(backgroundStartParts),
  })
  // One patch can change several files; with no single name to show, the row counts them as a group does.
  const patch = session.toolInput?.args || session.toolInput
  const severalFiles = toolKind === 'file_edit' && ['succeeded', 'completed', 'done'].includes(state)
    && !genericLabelParts.identity && !effectiveDenyReason && patch?.targetPaths?.length > 1
    ? formatToolClusterSummary([{ toolKind, state, toolInput: session.toolInput }]) : ''
  const taskListLabel = !effectiveDenyReason ? taskListChangeLabel(toolKind, state, result) : ''
  const failureReason = effectiveDenyReason ? '' : unnamedFailureReason({ toolKind, toolName, state, identity: genericLabelParts.identity, result })
  const failureLabel = failureReason ? `${genericLabelParts.label} · ${failureReason}` : ''
  const labelParts = failureLabel ? { label: failureLabel, verb: failureLabel, identity: '' } : terminalActionLabel
    ? { label: terminalActionLabel, verb: terminalActionLabel, identity: '' }
    : taskListLabel || severalFiles ? { label: taskListLabel || severalFiles, verb: taskListLabel || severalFiles, identity: '' }
      : commandReasonParts || backgroundStopParts || backgroundStartParts || browserLabelParts || genericLabelParts
  const targetQualifier = labelParts.identity && !effectiveDenyReason && session.awaitingApproval !== true
    ? resolveReadTargetQualifier({ toolKind, toolInput: session.toolInput, result })
    : { suffix: '', line: undefined, column: undefined }
  const baseLabel = labelParts.label || formatExecutionToolLabel({
    toolKind,
    state,
    inputDetail: input,
  })
  const exitNote = nonzeroExitNote({ toolKind, state, exitCode: session.exitCode })
  const fullLabel = targetQualifier.suffix ? `${baseLabel} ${targetQualifier.suffix}` : baseLabel
  return {
    id: `tool:${String(session?.id || '')}`,
    kind: 'tool',
    ...(Number.isFinite(session.agentCount) ? { agentCount: session.agentCount } : {}),
    ...(session.agentStarted > 0 ? { agentStarted: session.agentStarted } : {}),
    ...(session.agentStopped > 0 ? { agentStopped: session.agentStopped } : {}),
    ...(session.agentCutOff > 0 ? { agentCutOff: session.agentCutOff } : {}),
    ...(session.agentFailed > 0 ? { agentFailed: session.agentFailed } : {}),
    ...(session.agentName ? { agentName: session.agentName } : {}),
    ...(session.delegationId ? { delegationId: session.delegationId } : {}),
    ...(Array.isArray(session.agentRunIds) && session.agentRunIds.length > 0 ? { agentRunIds: session.agentRunIds } : {}),
    sessionId: String(session?.id || ''),
    toolKind,
    state,
    failureClass: session.failureClass || '',
    failureStage: session.failureStage || '',
    failureReasonCode: session.failureReasonCode || '',
    ...(failureCategory ? { failureCategory } : {}),
    toolName: session.toolName || '',
    toolInput: session.toolInput || null,
    createdFilePaths: session.createdFilePaths || [],
    label: fullLabel,
    ...(backgroundStartParts ? { startedInBackground: true } : {}),
    ...(commandReasonParts ? { namedByReason: true } : {}),
    verb: labelParts.verb,
    identity: labelParts.identity,
    ...(targetQualifier.suffix ? { identitySuffix: targetQualifier.suffix } : {}),
    ...(targetQualifier.line ? { targetLine: targetQualifier.line } : {}),
    ...(targetQualifier.column ? { targetColumn: targetQualifier.column } : {}),
    fullIdentity,
    pathKey,
    ...presentation,
    ...(exitNote ? { exitNote, statusMark: '', accessibleStatus: exitNote } : {}),
    ...(effectiveDenyReason ? { statusMark: '–', accessibleStatus: labelParts.verb, denyReason: effectiveDenyReason } : {}),
    ...(session.awaitingApproval === true ? { awaitingApproval: true } : {}),
    ...(imageId ? { imageId } : {}),
    expandable: hasUsefulExecutionEvidence(evidenceSections),
    expandedEvidence,
    evidenceSections,
  }
}

function isExecutionAnswerCommentary(messageId = '', role = '') {
  const normalizedMessageId = String(messageId || '').trim()
  const normalizedRole = String(role || '').trim().toLowerCase()
  if (normalizedRole === 'stage') return false
  return normalizedMessageId.startsWith('execution_commentary:')
}

function shouldRenderReasoningStreamItem({ messageId = '', role = '', capabilityProfile = {} } = {}) {
  const normalizedRole = String(role || '').trim().toLowerCase()
  const normalizedMessageId = String(messageId || '').trim()
  if (normalizedRole === 'stage') {
    return capabilityProfile?.reasoning !== false || capabilityProfile?.commentary !== false
  }
  if (normalizedMessageId.startsWith('execution_reasoning:')) {
    return capabilityProfile?.reasoning !== false
  }
  if (isExecutionAnswerCommentary(normalizedMessageId, normalizedRole)) {
    return capabilityProfile?.commentary !== false
  }
  return capabilityProfile?.reasoning !== false
}

function buildReasoningItem(reasoning = {}, turn = {}) {
  const role = String(reasoning?.role || 'commentary').trim().toLowerCase()
  if (role === 'stage' && String(turn?.status || '').trim().toLowerCase() !== 'active') return null
  // Assistant prose (commentary) passes verbatim to FinalAnswerDocument; only private thoughts run
  // reasoning preview normalization.
  const rawDetail = String(reasoning?.detail || '')
  const detail = role === 'reasoning' ? normalizeReasoningPreview(rawDetail) : rawDetail.trim()
  if (!detail) return null
  const reasoningId = String(reasoning?.id || '')
  const explicitPhase = String(reasoning?.phase || '').trim().toLowerCase()
  const inferredPhase = explicitPhase
    || (reasoning?.isTerminalAnswer === true || /:final$/.test(reasoningId) ? 'final_answer' : '')
  return setItemRawText({
    id: `reasoning:${reasoningId}`,
    kind: role === 'stage' ? 'stage' : (role === 'reasoning' ? 'reasoning' : 'commentary'),
    label: detail,
    ...(inferredPhase ? { phase: inferredPhase } : {}),
    ...(reasoning?.isTerminalAnswer === true ? { isTerminalAnswer: true } : {}),
    // A thought being written shows how long it has run.
    startedAt: Number(reasoning?.createdAt || 0) || 0,
    statusMark: '',
    accessibleStatus: '',
    expandable: false,
  }, rawDetail)
}

function isCommentaryStreamFragment(text = '') {
  const value = String(text || '').trim()
  if (!value) return true
  if (value === '**' || value === '.**' || value === '**.') return true
  if (/^\*\*[\s\S]*\*\*$/.test(value)) return false
  if (value.length <= 12 && !/\s/.test(value)) return true
  if (/^\s+\S+$/.test(value) && value.length <= 12) return true
  return false
}

const coalescedCommentaryPairCache = new WeakMap()

function mergeCommentaryPair(previous, item) {
  const prevRaw = getItemRawText(previous)
  const nextRaw = getItemRawText(item)
  let bySecond = coalescedCommentaryPairCache.get(previous)
  if (bySecond) {
    const hit = bySecond.get(item)
    if (hit && hit.prevRaw === prevRaw && hit.nextRaw === nextRaw) return hit.merged
  }
  const rawMerged = mergeReasoningChunks([prevRaw, nextRaw])
  const mergedPhase = (previous?.phase === 'final_answer' || item?.phase === 'final_answer')
    ? 'final_answer'
    : (item?.phase || previous?.phase || '')
  const merged = {
    ...previous,
    label: rawMerged,
    ...(mergedPhase ? { phase: mergedPhase } : {}),
    ...(item?.isTerminalAnswer === true ? { isTerminalAnswer: true } : {}),
  }
  delete merged.rawLabel
  setItemRawText(merged, rawMerged)
  if (!bySecond) {
    bySecond = new WeakMap()
    coalescedCommentaryPairCache.set(previous, bySecond)
  }
  bySecond.set(item, { prevRaw, nextRaw, merged })
  return merged
}

export function coalesceFragmentedCommentaryItems(items = []) {
  const next = []
  let hasOwnRawLabel = false
  for (const item of items) {
    if (item && typeof item === 'object' && Object.prototype.hasOwnProperty.call(item, 'rawLabel')) {
      hasOwnRawLabel = true
    }
    if (item?.kind !== 'commentary') {
      next.push(item)
      continue
    }
    const previous = next.at(-1)
    const shouldMerge = previous?.kind === 'commentary'
      && (isCommentaryStreamFragment(item.label) || isCommentaryStreamFragment(previous.label))
    if (shouldMerge) {
      next[next.length - 1] = mergeCommentaryPair(previous, item)
      continue
    }
    next.push(item)
  }
  if (!hasOwnRawLabel) return next
  return next.map((item) => {
    if (!Object.prototype.hasOwnProperty.call(item || {}, 'rawLabel')) return item
    const renderItem = { ...item }
    delete renderItem.rawLabel
    return renderItem
  })
}

// A live turn rebuilds its items on every event. A tool session the event did not touch is the same
// object (the reducer copies only what changes), so its item is reused while the label language is
// the same. Items are never changed after they are built.
const toolItemCache = new WeakMap()
function cachedToolItem(session) {
  const language = executionLabelLanguage()
  const hit = toolItemCache.get(session)
  if (hit && hit.language === language) return hit.item
  const item = buildToolItem(session)
  toolItemCache.set(session, { language, item })
  return item
}

// Same rule for reasoning: an untouched round is the same object, and its normalized label is reused.
// Only a stage row also reads the turn (it shows while the turn is active), so that is part of the key.
const reasoningItemCache = new WeakMap()
function cachedReasoningItem(reasoning, turn) {
  const turnActive = String(turn?.status || '').trim().toLowerCase() === 'active'
  const hit = reasoningItemCache.get(reasoning)
  if (hit && hit.turnActive === turnActive) return hit.item
  const item = buildReasoningItem(reasoning, turn)
  reasoningItemCache.set(reasoning, { turnActive, item })
  return item
}

const userMessageItemCache = new WeakMap()
function cachedUserMessageItem(itemId, message) {
  const canCache = Boolean(message && typeof message === 'object')
  if (canCache) {
    const hit = userMessageItemCache.get(message)
    if (hit && hit.itemId === itemId) return hit.item
  }
  const attachments = Array.isArray(message?.attachments) ? message.attachments.filter(Boolean) : []
  const item = (message?.text || attachments.length > 0)
    ? {
        id: itemId,
        kind: 'user_message',
        label: String(message?.text || ''),
        ...(attachments.length > 0 ? { attachments } : {}),
        ...(message.emittedAt ? { at: message.emittedAt } : {}),
        statusMark: '',
        accessibleStatus: '',
        expandable: false,
      }
    : null
  if (canCache) userMessageItemCache.set(message, { itemId, item })
  return item
}

const compactionItemCache = new WeakMap()
function cachedCompactionItem(itemId, compaction) {
  const canCache = Boolean(compaction && typeof compaction === 'object')
  if (canCache) {
    const hit = compactionItemCache.get(compaction)
    if (hit && hit.itemId === itemId) return hit.item
  }
  const item = {
    id: itemId,
    kind: 'compaction',
    phase: compaction?.phase,
    result: compaction?.result || null,
    label: '',
    statusMark: '',
    accessibleStatus: '',
    expandable: false,
  }
  if (canCache) compactionItemCache.set(compaction, { itemId, item })
  return item
}

const DISAMBIGUABLE_FILE_KINDS = new Set(['file_read', 'file_outline', 'file_write', 'file_edit', 'file_delete', 'file_show', 'file_save_attachment', 'file_rollback'])
const disambiguatedItemCache = new WeakMap()

function normalizeDisplayPathSegments(value = '') {
  return String(value || '').trim().replace(/\\/g, '/').replace(/^(?:\.\/)+/, '').split('/').filter(Boolean)
}

function compactDisambiguatedPath(segments = [], depth = 1, maxLength = 48) {
  const joined = segments.slice(-depth).join('/')
  if (joined.length <= maxLength) return joined
  const leaf = segments[segments.length - 1] || joined
  const parent = segments[segments.length - depth] || ''
  if (depth > 2 && parent && parent.length + leaf.length + 3 <= maxLength) {
    return `${parent}/…/${leaf}`
  }
  return `…${joined.slice(-(maxLength - 1))}`
}

/**
 * When multiple distinct project files share the same basename within a turn (e.g. three
 * packages/…/index.ts reads), show the shortest distinguishing parent suffix on ONLY those
 * colliding rows while preserving referential stability for React.memo and group caches.
 */
function disambiguateFileIdentities(items = []) {
  const pathsByBasename = new Map()
  for (const item of items) {
    if (item?.kind !== 'tool' || !DISAMBIGUABLE_FILE_KINDS.has(item.toolKind)) continue
    if (!item.identity || !item.fullIdentity) continue
    const segments = normalizeDisplayPathSegments(item.fullIdentity)
    if (segments.length < 2) continue
    const baseKey = String(item.identity).trim().toLowerCase()
    const pathNorm = segments.join('/')
    let group = pathsByBasename.get(baseKey)
    if (!group) {
      group = new Map()
      pathsByBasename.set(baseKey, group)
    }
    group.set(pathNorm.toLowerCase(), segments)
  }

  const labelByPathKey = new Map()
  for (const group of pathsByBasename.values()) {
    if (group.size < 2) continue
    const entries = [...group.entries()]
    for (const [pathKey, segments] of entries) {
      let depth = 2
      while (depth < segments.length) {
        const candidate = segments.slice(-depth).join('/').toLowerCase()
        const collides = entries.some(([otherKey, otherSegs]) => (
          otherKey !== pathKey && otherSegs.slice(-depth).join('/').toLowerCase() === candidate
        ))
        if (!collides) break
        depth += 1
      }
      labelByPathKey.set(pathKey, compactDisambiguatedPath(segments, Math.min(depth, segments.length)))
    }
  }
  if (labelByPathKey.size === 0) return items

  return items.map((item) => {
    if (item?.kind !== 'tool' || !DISAMBIGUABLE_FILE_KINDS.has(item.toolKind) || !item.fullIdentity) return item
    const pathKey = normalizeDisplayPathSegments(item.fullIdentity).join('/').toLowerCase()
    const nextIdentity = labelByPathKey.get(pathKey)
    if (!nextIdentity || nextIdentity === item.identity) return item
    const cached = disambiguatedItemCache.get(item)
    if (cached && cached.identity === nextIdentity) return cached.item
    const baseLabel = item.verb ? `${item.verb} ${nextIdentity}` : nextIdentity
    const nextLabel = item.identitySuffix ? `${baseLabel} ${item.identitySuffix}` : baseLabel
    const updated = { ...item, identity: nextIdentity, label: nextLabel }
    disambiguatedItemCache.set(item, { identity: nextIdentity, item: updated })
    return updated
  })
}

export function buildExecutionStreamItems(turn = {}, capabilityProfile = {}, options = {}) {
  const items = []
  const orderedItemIds = Array.isArray(turn?.itemOrder) ? turn.itemOrder : []
  for (const itemId of orderedItemIds) {
    if (itemId.startsWith('tool:')) {
      if (capabilityProfile?.tools === false) continue
      const sessionId = itemId.slice('tool:'.length)
      const session = turn?.sessionsById?.[sessionId]
      if (session) {
        const item = cachedToolItem(session)
        if (item) items.push(item)
      }
      continue
    }
    if (itemId.startsWith('user_message:')) {
      const message = turn?.userMessagesById?.[itemId.slice('user_message:'.length)]
      if (message) {
        const item = cachedUserMessageItem(itemId, message)
        if (item) items.push(item)
      }
      continue
    }
    if (itemId.startsWith('compaction:')) {
      const compaction = turn?.compactionsById?.[itemId]
      if (compaction) items.push(cachedCompactionItem(itemId, compaction))
      continue
    }
    if (!itemId.startsWith('reasoning:')) continue
    const messageId = itemId.slice('reasoning:'.length)
    const reasoning = turn?.reasoningById?.[messageId]
    if (!reasoning) continue
    const role = String(reasoning?.role || 'commentary').trim().toLowerCase()
    if (!shouldRenderReasoningStreamItem({ messageId, role, capabilityProfile })) continue
    const item = cachedReasoningItem(reasoning, turn)
    if (item) items.push(item)
  }
  const coalesced = coalesceFragmentedCommentaryItems(mergeAdjacentThoughts(items))
  const disambiguated = disambiguateFileIdentities(coalesced)
  // Cluster settled contiguous tools even while the turn is still live so the
  // stream can incrementally collapse completed work (active tools stay visible).
  const collapseSettled = options.collapseSettled !== false
  return projectExecutionStreamClusters(disambiguated, {
    threshold: Number(options.clusterThreshold || 3) || 3,
    collapseSettled,
  })
}
