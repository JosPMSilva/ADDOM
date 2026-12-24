import {
  createTextComposerBlock,
  createCodeComposerBlock,
} from './composer-segments.mjs'
import { normalizeAssistantPhase } from '../../../common/chat/assistant-phase.mjs'
import { normalizeProviderProcessingMode } from '../../../common/api-clients/provider-processing-mode.mjs'
import {
  buildAttachmentPart,
  sanitizeHistoryMessageForModel,
  summarizePendingAttachments,
} from './chat-panel-attachment-utils.mjs'
import { collectTurnFileChanges } from './turn-file-changes.mjs'
import { attachTurnExecutionNotes } from './stopped-turn-history-note.mjs'
import { isWakeTimelineAction } from '../../../common/chat/turn-user-message.mjs'
import { normalizeTimelineUserAction } from '../../../common/chat/timeline-user-action.mjs'
import { buildComposerRoleDelegation, composerRoleTargetsFromDelegation } from '../../../common/chat/composer-role-targets.mjs'
export {
  isPdfAttachment,
  partitionAttachmentsByCapability,
  resolveAttachmentCapabilityGates,
  supportsPdfAttachmentsForSelection,
} from './chat-panel-attachment-utils.mjs'
export { buildContextMeterUsage } from './chat-context-meter-usage.mjs'

export function normalizeComposerAgentRoles(rawRoles = []) {
  if (!Array.isArray(rawRoles)) return []
  return rawRoles
    .filter((role) => role && typeof role === 'object')
    .map((role) => ({
      id: String(role.id || '').trim(),
      name: String(role.name || '').trim(),
      providerId: String(role.providerId || '').trim(),
      model: String(role.model || '').trim(),
      canWriteFiles: !!role.canWriteFiles,
      reasoningEffort: String(role.reasoningEffort || '').trim(),
    }))
    .filter((role) => role.id && role.name)
}

export function normalizeHiddenPreludePayload(value) {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const text = String(value.text || '').trim()
    if (!text) return null
    return { kind: 'editor_selection_prelude', text }
  }

  const text = String(value || '').trim()
  if (!text) return null
  return { kind: 'editor_selection_prelude', text }
}

export function resolveQuestionUserCardDisabled({
  disabled = false,
  isStreaming = false,
} = {}) {
  return disabled === true || isStreaming === true
}

export function buildHiddenPreludeHistoryMessage(payload) {
  const normalized = normalizeHiddenPreludePayload(payload)
  if (!normalized) return null

  return {
    role: 'user',
    content: `[Editor Selection Task Context]
Use this hidden editor action context to answer the user's next visible message (which contains only the selected code snippet).
Treat the visible snippet as the primary code to operate on, and use the metadata/context/diagnostics below to guide the response.

${normalized.text}`,
  }
}

export function buildToolFreeCommandTurnOptions(turnOptions = {}) {
  const source = turnOptions && typeof turnOptions === 'object' && !Array.isArray(turnOptions)
    ? turnOptions
    : {}
  const command = source.command && typeof source.command === 'object' && !Array.isArray(source.command)
    ? source.command
    : {}
  return {
    ...source,
    command: {
      ...command,
      disableTools: true,
    },
  }
}

export function normalizePendingEditorDraftPrelude(payload = {}) {
  if (!payload || typeof payload !== 'object') return null
  const hiddenPrefix = normalizeHiddenPreludePayload(payload.hiddenPrefix)
  if (!hiddenPrefix || hiddenPrefix.kind !== 'editor_selection_prelude') return null
  const guardVisibleText = String(payload.guardVisibleText || '').trim()
  const blockIds = Array.isArray(payload.blockIds)
    ? payload.blockIds
      .map((value) => String(value || '').trim())
      .filter(Boolean)
    : (Array.isArray(payload.segmentIds)
      ? payload.segmentIds
        .map((value) => String(value || '').trim())
        .filter(Boolean)
      : [])
  return {
    id: String(payload.id || '').trim() || `editor_prelude_${Date.now()}`,
    hiddenPrefix,
    blockIds,
    guardVisibleText,
    createdAt: Number(payload.requestedAt || Date.now()) || Date.now(),
  }
}

export function normalizeInjectedComposerBlocksPayload(rawBlocks = []) {
  return (Array.isArray(rawBlocks) ? rawBlocks : [])
    .filter((block) => block && typeof block === 'object')
    .map((block) => {
      const typeValue = String(block.type || 'text').trim().toLowerCase()
      if (typeValue === 'code') {
        return createCodeComposerBlock({
          language: block.language,
          code: block.code,
          label: block.label,
        })
      }
      return createTextComposerBlock(block.text || '', '', block.label)
    })
}

function sameActivities(left = [], right = []) {
  if (left.length !== right.length) return false
  for (let index = left.length - 1; index >= 0; index -= 1) {
    if (left[index] !== right[index]) return false
  }
  return true
}

// A turn whose steps did not change keeps its arrays and file changes, so a new
// event costs one turn's work however long the thread is.
// Shared empty rows: a turn without them keeps one identity across timeline rebuilds.
const NO_TURN_ROWS = Object.freeze([])

export function buildTimelineTurnIndex(sourceTimeline = [], previous = null) {
  const activitiesByTurn = new Map()
  const firstEventIdByTurn = new Map()
  const fileChangesByTurn = new Map()

  const rows = Array.isArray(sourceTimeline) ? sourceTimeline : []
  for (const entry of rows) {
    if (!(entry?.kind === 'tool' && entry?.activity)) continue
    const turnId = String(entry.activity.turnId || '').trim()
    if (!turnId) continue
    if (!activitiesByTurn.has(turnId)) activitiesByTurn.set(turnId, [])
    activitiesByTurn.get(turnId).push(entry.activity)
    if (!firstEventIdByTurn.has(turnId)) {
      firstEventIdByTurn.set(turnId, String(entry.id || ''))
    }
  }

  for (const [turnId, activities] of activitiesByTurn.entries()) {
    const known = previous?.activitiesByTurn?.get(turnId)
    if (known && sameActivities(known, activities)) {
      activitiesByTurn.set(turnId, known)
      fileChangesByTurn.set(turnId, previous.fileChangesByTurn.get(turnId))
      continue
    }
    fileChangesByTurn.set(turnId, collectTurnFileChanges(activities))
  }

  return {
    activitiesByTurn,
    firstEventIdByTurn,
    fileChangesByTurn,
  }
}

function timelineMessageTurnId(message = null) {
  return String(message?.streamMeta?.turnId || (message?.role === 'user' ? message.id : '') || '').trim()
}

// Fast check for streaming chunk updates: when timeline length is unchanged and only existing
// message entries changed content/meta (same id, role, turnId), neither the turn index nor the
// timeline block structure needs a full rebuild.
function findMessageOnlyTimelineUpdates(previousTimeline = null, nextTimeline = []) {
  if (!Array.isArray(previousTimeline) || !Array.isArray(nextTimeline)) return null
  if (previousTimeline === nextTimeline) return []
  if (previousTimeline.length !== nextTimeline.length) return null
  const changedIndices = []
  for (let index = 0; index < nextTimeline.length; index += 1) {
    const prev = previousTimeline[index]
    const next = nextTimeline[index]
    if (prev === next) continue
    if (prev?.kind !== 'message' || next?.kind !== 'message') return null
    if (String(prev?.id || '') !== String(next?.id || '')) return null
    if (String(prev?.message?.role || '') !== String(next?.message?.role || '')) return null
    if (timelineMessageTurnId(prev?.message) !== timelineMessageTurnId(next?.message)) return null
    changedIndices.push(index)
  }
  return changedIndices
}

const timelineBlocksCacheByTurnIndex = new WeakMap()

export function buildTimelineBlocksWithMeta(renderedTimeline = [], { fullTimeline = null, turnIndex = null } = {}) {
  const rows = Array.isArray(renderedTimeline) ? renderedTimeline : []
  if (fullTimeline == null && turnIndex && typeof turnIndex === 'object') {
    const cached = timelineBlocksCacheByTurnIndex.get(turnIndex)
    if (cached) {
      const changedIndices = findMessageOnlyTimelineUpdates(cached.timeline, rows)
      if (changedIndices !== null) {
        if (changedIndices.length === 0) {
          cached.timeline = rows
          return cached.result
        }
        let canPatch = true
        const nextBlocks = cached.result.blocks.slice()
        for (const timelineIndex of changedIndices) {
          const blockIndex = cached.entryBlockIndexByTimelineIndex.get(timelineIndex)
          const existing = Number.isInteger(blockIndex) ? nextBlocks[blockIndex] : null
          if (!existing || existing.kind !== 'entry') {
            canPatch = false
            break
          }
          nextBlocks[blockIndex] = {
            ...existing,
            entry: rows[timelineIndex],
          }
        }
        if (canPatch) {
          cached.timeline = rows
          cached.result = {
            blocks: nextBlocks,
            meta: cached.result.meta,
          }
          return cached.result
        }
      }
    }
  }

  const blocks = []
  const sourceTimeline = Array.isArray(fullTimeline) ? fullTimeline : rows
  const resolvedTurnIndex = turnIndex && typeof turnIndex === 'object'
    ? turnIndex
    : buildTimelineTurnIndex(sourceTimeline)
  const activitiesByTurn = resolvedTurnIndex.activitiesByTurn instanceof Map
    ? resolvedTurnIndex.activitiesByTurn
    : new Map()
  const firstEventIdByTurn = resolvedTurnIndex.firstEventIdByTurn instanceof Map
    ? resolvedTurnIndex.firstEventIdByTurn
    : new Map()
  const fileChangesByTurn = resolvedTurnIndex.fileChangesByTurn instanceof Map
    ? resolvedTurnIndex.fileChangesByTurn
    : new Map()
  const assistantMessageTurnIds = new Set()
  const userMessageTurnIds = new Set()
  for (const entry of rows) {
    if (entry?.kind === 'message' && entry?.message?.role === 'user') {
      const turnId = timelineMessageTurnId(entry.message)
      if (turnId) userMessageTurnIds.add(turnId)
    }
    if (!(entry?.kind === 'message' && entry?.message?.role === 'assistant')) continue
    const turnId = String(entry?.message?.streamMeta?.turnId || '').trim()
    if (turnId) assistantMessageTurnIds.add(turnId)
  }

  const seenTurnIds = new Set()
  const pendingRunbooksByTurn = new Map()
  const runbookTurnIds = []
  let lastRunbookIndex = -1

  for (const entry of rows) {
    if (entry?.kind === 'tool' && entry?.activity) {
      const turnId = String(entry.activity.turnId || '').trim()
      if (turnId && !seenTurnIds.has(turnId)) {
        seenTurnIds.add(turnId)
        const runbookBlock = {
          kind: 'runbook',
          id: `runbook:${turnId}:${firstEventIdByTurn.get(turnId) || String(entry.id || '') || blocks.length}`,
          turnId,
          activities: activitiesByTurn.get(turnId) || NO_TURN_ROWS,
          fileChanges: fileChangesByTurn.get(turnId) || NO_TURN_ROWS,
        }
        const existingAnchorBlockIndex = blocks.findIndex((block) => (
          block?.kind === 'entry'
          && block?.entry?.kind === 'message'
          && (block?.entry?.message?.role === 'assistant' || (!assistantMessageTurnIds.has(turnId) && block?.entry?.message?.role === 'user'))
          && timelineMessageTurnId(block.entry.message) === turnId
        ))
        if (existingAnchorBlockIndex >= 0) {
          blocks.splice(existingAnchorBlockIndex + 1, 0, runbookBlock)
          runbookTurnIds.push(turnId)
        } else if (assistantMessageTurnIds.has(turnId) || userMessageTurnIds.has(turnId)) pendingRunbooksByTurn.set(turnId, runbookBlock)
        else {
          blocks.push(runbookBlock)
          runbookTurnIds.push(turnId)
        }
      }
      continue
    }

    blocks.push({
      kind: 'entry',
      id: String(entry?.id || `entry-${blocks.length}`),
      entry,
    })

    if (entry?.kind === 'message') {
      const isUser = entry?.message?.role === 'user'
      const turnId = timelineMessageTurnId(entry.message)
      if (!turnId) continue
      if (isUser && assistantMessageTurnIds.has(turnId)) continue
      const runbookBlock = pendingRunbooksByTurn.get(turnId)
      if (!runbookBlock) continue
      blocks.push(runbookBlock)
      runbookTurnIds.push(turnId)
      pendingRunbooksByTurn.delete(turnId)
    }
  }

  for (const [turnId, block] of pendingRunbooksByTurn.entries()) {
    blocks.push(block)
    runbookTurnIds.push(turnId)
  }

  lastRunbookIndex = blocks.reduce(
    (resolved, block, index) => (block?.kind === 'runbook' ? index : resolved),
    -1,
  )

  const result = {
    blocks,
    meta: {
      assistantMessageTurnIds: Array.from(assistantMessageTurnIds),
      runbookTurnIds,
      lastRunbookIndex,
    },
  }
  if (fullTimeline == null && turnIndex && typeof turnIndex === 'object') {
    const entryBlockIndexByTimelineIndex = new Map()
    let rowCursor = 0
    for (let blockIndex = 0; blockIndex < blocks.length; blockIndex += 1) {
      const block = blocks[blockIndex]
      if (block?.kind !== 'entry') continue
      while (rowCursor < rows.length && rows[rowCursor] !== block.entry) {
        rowCursor += 1
      }
      if (rowCursor < rows.length) {
        if (block.entry?.kind === 'message') {
          entryBlockIndexByTimelineIndex.set(rowCursor, blockIndex)
        }
        rowCursor += 1
      }
    }
    timelineBlocksCacheByTurnIndex.set(turnIndex, {
      timeline: rows,
      result,
      entryBlockIndexByTimelineIndex,
    })
  }
  return result
}

export function buildTimelineBlocks(renderedTimeline = [], options = {}) {
  return buildTimelineBlocksWithMeta(renderedTimeline, options).blocks
}

export function createTimelineTurnIndexer() {
  let previousTimeline = null
  let previous = null
  return (sourceTimeline = []) => {
    const rows = Array.isArray(sourceTimeline) ? sourceTimeline : []
    if (previous && findMessageOnlyTimelineUpdates(previousTimeline, rows) !== null) {
      previousTimeline = rows
      return previous
    }
    previousTimeline = rows
    previous = buildTimelineTurnIndex(rows, previous)
    return previous
  }
}

export function buildChatTimelineViewModel(timeline = []) {
  const visibleTimeline = Array.isArray(timeline) ? timeline : []
  const turnIndex = buildTimelineTurnIndex(visibleTimeline)
  const { blocks, meta } = buildTimelineBlocksWithMeta(visibleTimeline, { turnIndex })

  return {
    visibleTimelineLength: visibleTimeline.length,
    timelineBlocks: blocks,
    timelineBlockMeta: meta,
  }
}

function normalizeMode(mode, fallbackMode = 'execute') {
  if (mode === 'plan' || mode === 'thinking' || mode === 'execute') return mode
  return fallbackMode === 'plan' || fallbackMode === 'thinking' || fallbackMode === 'execute'
    ? fallbackMode
    : 'execute'
}

export async function submitQuestionUserAnswer({
  request = null,
  answer = '',
  activeThreadId = '',
  sendMessage = () => false,
  clearPendingQuestionUser = () => {},
} = {}) {
  const normalizedAnswer = String(answer || '').trim()
  if (!normalizedAnswer) return false

  const normalizedRequest = request && typeof request === 'object' ? request : null
  const threadId = String(normalizedRequest?.threadId || activeThreadId || '').trim()
  const threadOptions = threadId ? { threadId } : undefined
  const sent = sendMessage(normalizedAnswer, normalizeMode(normalizedRequest?.originMode, 'execute'))
  if (sent) clearPendingQuestionUser(threadOptions)
  return sent
}

export async function confirmComposerTurnReplacement({
  isStreaming = false,
  activeThreadId = '',
  getActiveThreadId = () => activeThreadId,
  requestConfirm = async () => false,
  t = (_key, options) => options.defaultValue,
} = {}) {
  if (!isStreaming) return true
  const confirmed = await requestConfirm({
    title: t('core:chat.sendReplacement.title', { defaultValue: 'Stop the current response?' }),
    message: t('core:chat.sendReplacement.message', { defaultValue: 'Sending now stops the current response. Its work may be incomplete. Your draft and attachments will stay here if you keep it running.' }),
    confirmLabel: t('core:chat.sendReplacement.confirm', { defaultValue: 'Stop and send' }),
    cancelLabel: t('core:chat.sendReplacement.cancel', { defaultValue: 'Keep running' }),
    tone: 'warning',
  })
  return confirmed === true && String(getActiveThreadId() || '') === String(activeThreadId || '')
}

export function executeSendMessage({
  rawContent,
  modeOverride,
  options = {},
  isStreaming = false,
  selectedProvider = '',
  selectedModel = '',
  activeThreadId = '',
  projectFolder = '',
  chatMode = 'execute',
  processingMode = 'standard',
  activeProjectId = '',
  attachedImagesRef = { current: [] },
  consumePendingContextPrefix = () => null,
  addUserMessage = () => '',
  setAttachedImages = () => {},
  addAssistantPlaceholder = () => {},
  getChatState = () => ({ messages: [] }),
  chatStream = () => {},
  autoTitleThread = null,
} = {}) {
  void isStreaming
  if (!selectedProvider) return false
  if (!activeThreadId) return false

  const content = String(rawContent ?? '').trim()
  const pendingImagesSnapshot = Array.isArray(options.attachmentsOverride)
    ? options.attachmentsOverride
    : (options.preserveComposerContext !== true && Array.isArray(attachedImagesRef?.current)
      ? attachedImagesRef.current
      : [])
  const hasOverrideAttachments = Array.isArray(options.historyContentOverride)
    && options.historyContentOverride.some((part) => ['image', 'file', 'image_ref', 'file_ref'].includes(part?.type))
  if (!content && pendingImagesSnapshot.length === 0 && !hasOverrideAttachments) return false

  const historyRole = options?.historyRole === 'system' ? 'system' : 'user'
  const echoUser = options?.echoUser !== false
  const timelineAction = normalizeTimelineUserAction(options?.turnOptions?.timelineAction)
  const echoAssistant = options?.echoAssistant !== false
  const omitTurnHistoryMessage = options?.omitTurnHistoryMessage === true
  const currentUserMessage = Object.prototype.hasOwnProperty.call(options || {}, 'currentUserMessage')
    ? String(options.currentUserMessage ?? '')
    : historyRole === 'user'
      ? (content || summarizePendingAttachments(pendingImagesSnapshot))
      : ''

  const state = getChatState() || { messages: [] }
  const preserveHistory = options?.turnOptions?.command?.preserveHistory !== false
  // Turns the provider declined before anything ran stay on screen but are not sent again.
  const messageTurnId = (m) => String(m.streamMeta?.turnId || (m.role === 'user' ? m.id : '') || '').trim()
  const refusedTurnIds = new Set((Array.isArray(state.messages) ? state.messages : [])
    .filter((m) => m.leftOutOfHistory === true).map(messageTurnId).filter(Boolean))
  const priorMessages = Array.isArray(state.messages)
    && preserveHistory
    ? attachTurnExecutionNotes(state.messages
      .filter((m) => (m.role === 'user' || m.role === 'assistant' || m.backgroundJobNotice) && m.status !== 'background_pending'
        && (m.backgroundJobNotice || isWakeTimelineAction(m.timelineAction) || !refusedTurnIds.has(messageTurnId(m))))
      .map((m) => {
        const sanitized = sanitizeHistoryMessageForModel(m)
        const turnId = messageTurnId(m)
        return sanitized && turnId
          ? { ...sanitized, addomHistory: { ...sanitized.addomHistory, turnId, providerId: m.streamMeta?.providerId || '', authMethod: m.streamMeta?.authMethod || '',
            ...(Number.isSafeInteger(m.sourceEventId) && m.sourceEventId > 0 ? { sourceEventId: m.sourceEventId } : {}) } }
          : sanitized
      })
      .filter(Boolean), state.liveExecution)
    : []
  const activeMode = normalizeMode(modeOverride, chatMode)
  const contextPrefix = options.preserveComposerContext === true ? null : consumePendingContextPrefix({ threadId: activeThreadId })
  const hiddenPreludeMessage = buildHiddenPreludeHistoryMessage(contextPrefix)
  const extraHiddenPreludeMessages = Array.isArray(options.hiddenPreludeMessages)
    ? options.hiddenPreludeMessages.filter((m) => m && typeof m === 'object' && m.role && m.content)
    : []

  const baseUserContent = (historyRole === 'user' && pendingImagesSnapshot.length > 0)
    ? [
      ...(content ? [{ type: 'text', text: content }] : []),
      ...pendingImagesSnapshot.map((attachment) => buildAttachmentPart(attachment)),
    ]
    : content

  let userContent = baseUserContent
  if (Object.prototype.hasOwnProperty.call(options || {}, 'historyContentOverride')) {
    const overrideContent = options.historyContentOverride
    if (historyRole === 'user' && pendingImagesSnapshot.length > 0 && typeof overrideContent === 'string') {
      userContent = [
        ...(overrideContent ? [{ type: 'text', text: overrideContent }] : []),
        ...pendingImagesSnapshot.map((attachment) => buildAttachmentPart(attachment)),
      ]
    } else {
      userContent = overrideContent
    }
  }
  const echoedUserContent = Object.prototype.hasOwnProperty.call(options || {}, 'displayContentOverride')
    ? options.displayContentOverride
    : userContent

  const threadOptions = activeThreadId ? { threadId: activeThreadId } : undefined
  const turnId = timelineAction
    ? addUserMessage('', {
      ...threadOptions,
      timelineAction,
      reviewNotes: options?.turnOptions?.planAction?.reviewNotes,
      ...(!omitTurnHistoryMessage && historyRole === 'user' && userContent ? { modelContent: userContent } : {}),
    })
    : echoUser ? addUserMessage(echoedUserContent, { ...threadOptions, composerRoleTargets: composerRoleTargetsFromDelegation(options?.turnOptions?.requiredAgentDelegation), retryOfTurnId: options?.turnOptions?.retryOfTurnId }) : ''
  if (options.preserveComposerContext !== true) setAttachedImages([])
  const assistantId = echoAssistant ? addAssistantPlaceholder(threadOptions) : ''

  const history = [
    ...priorMessages.map((m) => ({
      role: m.role,
      content: m.content,
      ...(m.addomHistory ? { addomHistory: m.addomHistory } : {}),
      ...(m.role === 'assistant' && normalizeAssistantPhase(m.phase)
        ? { phase: normalizeAssistantPhase(m.phase) }
        : {}),
      ...(m.providerHistoryParts ? { providerHistoryParts: m.providerHistoryParts } : {}),
    })),
    ...(hiddenPreludeMessage ? [hiddenPreludeMessage] : []),
    ...extraHiddenPreludeMessages,
    ...(!omitTurnHistoryMessage ? [{ role: historyRole, content: userContent, ...(turnId ? { addomHistory: { turnId } } : {}) }] : []),
  ]

  const mergedTurnOptions = {
    ...(options?.turnOptions && typeof options.turnOptions === 'object' ? options.turnOptions : {}),
    processingMode: normalizeProviderProcessingMode(processingMode),
  }

  chatStream(
    selectedProvider,
    selectedModel,
    history,
    projectFolder,
    activeMode,
    activeProjectId || '',
    activeThreadId || '',
    turnId || '',
    currentUserMessage,
    assistantId,
    mergedTurnOptions,
  )
  if (historyRole === 'user' && echoUser && typeof autoTitleThread === 'function') {
    void Promise.resolve(autoTitleThread({
      projectId: activeProjectId,
      threadId: activeThreadId,
      prompt: currentUserMessage,
    })).catch(() => {})
  }
  return true
}

export async function executeCompactionCommand({
  rawContent,
  modeOverride,
  options = {},
  providerId = '',
  isStreaming = false,
  activeThreadId = '',
  addUserMessage = () => '',
  addAssistantPlaceholder = () => '',
  markError = () => {},
  parseCompactionCommandFn = () => null,
  sendMessage = () => false,
} = {}) {
  if (isStreaming) return false
  if (!activeThreadId) return false

  const content = String(rawContent ?? '').trim()
  if (!content) return false

  const parsed = parseCompactionCommandFn(content, { providerId })
  if (!parsed) return false

  if (!parsed.ok) {
    const threadOptions = activeThreadId ? { threadId: activeThreadId } : undefined
    addUserMessage(content, threadOptions)
    const assistantId = addAssistantPlaceholder(threadOptions)
    markError(assistantId, parsed.message || 'Invalid compaction command.', threadOptions)
    return true
  }

  return sendMessage(content, modeOverride, {
    ...options,
    displayContentOverride: content,
    historyContentOverride: String(parsed.prompt || ''),
    currentUserMessage: String(parsed.prompt || ''),
    omitTurnHistoryMessage: !String(parsed.prompt || '').trim(),
    turnOptions: buildToolFreeCommandTurnOptions(parsed.turnOptions || {}),
  })
}

export async function executeOrchestratedAgentCommand({
  rawContent,
  roleTargets = [],
  t,
  isStreaming = false,
  activeThreadId = '',
  projectFolder = '',
  addUserMessage = () => '',
  addAssistantPlaceholder = () => '',
  markError = () => {},
  isDirectAgentCommandTextFn = () => false,
  parseDirectAgentCommandFn = () => null,
  moaRoles = [],
  sendMessage = async () => false,
} = {}) {
  if (isStreaming) return false
  if (!activeThreadId) return false
  if (!projectFolder) return false

  const content = String(rawContent ?? '').trim()
  if (!content || (!roleTargets.length && !isDirectAgentCommandTextFn(content))) return false

  const parsed = buildComposerRoleDelegation(content, roleTargets, moaRoles, t) || parseDirectAgentCommandFn(content, moaRoles)
  if (!parsed) return false

  if (!parsed.ok) {
    const threadOptions = activeThreadId ? { threadId: activeThreadId } : undefined
    addUserMessage(content, threadOptions)
    const assistantId = addAssistantPlaceholder(threadOptions)
    markError(assistantId, parsed.message || 'Invalid agent command.', threadOptions)
    return true
  }

  // A typed /agent or @role command is sent like an agent pick: its agents travel as the delegation
  // (shown as chips) and the message holds the instruction alone.
  await sendMessage(String(parsed.instruction || content), 'execute', {
    turnOptions: {
      requiredAgentDelegation: {
        route: parsed.route,
        tasks: parsed.tasks,
      },
    },
  })
  return true
}

export function applyChatCommandPaletteEvent({
  event = null,
  handledEventIdRef,
  focusComposerDraftInput = () => {},
  handleJumpToLatest = () => {},
  handleCreateThread = async () => {},
  handleRenameThread = async () => {},
  openDeleteThreadModal = () => {},
} = {}) {
  const eventId = String(event?.id || '').trim()
  if (!eventId) return false
  if (handledEventIdRef?.current === eventId) return false
  if (handledEventIdRef) handledEventIdRef.current = eventId

  const type = String(event?.type || '').trim()
  if (!type) return false

  if (type === 'chat.focusComposer') {
    focusComposerDraftInput()
    return true
  }
  if (type === 'chat.jumpToLatest') {
    handleJumpToLatest()
    return true
  }
  if (type === 'chat.thread.new') {
    void handleCreateThread()
    return true
  }
  if (type === 'chat.thread.rename') {
    void handleRenameThread()
    return true
  }
  if (type === 'chat.thread.delete') {
    openDeleteThreadModal()
    return true
  }
  return false
}
