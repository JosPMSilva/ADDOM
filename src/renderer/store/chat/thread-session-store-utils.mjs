import { createEmptyContextUsage, createEmptyCostEstimate } from './usage-normalizers.mjs'
import { normalizePendingContextPrefixPayload } from './use-chat-store-helpers.mjs'
import { createEmptyLiveExecutionState } from './live-execution-store.mjs'
import useAppStore from '../useAppStore.js'
import { normalizeQuestionUserRequest } from '../../../common/chat/question-user-request.mjs'
import { applyChatModeThreadRemoval, applyChatModeThreadSelection } from './chat-mode-store.mjs'
import {
  applyProcessingModeThreadRemoval,
  applyProcessingModeThreadSelection,
} from './chat-processing-mode-store.mjs'

const DEFAULT_THREAD_SESSION_ID = '__default__'
const DEFAULT_TERMINAL_BROWSER_SECTION = 'current_thread'

function normalizeTerminalBrowserSection(value = '') {
  const normalized = String(value || '').trim().toLowerCase()
  if (normalized === 'current_thread' || normalized === 'other_live' || normalized === 'history') {
    return normalized
  }
  return DEFAULT_TERMINAL_BROWSER_SECTION
}

// What the thread's terminal view shows. Whether it is shown is the side panel's state.
function normalizeTerminalDockState(input = null) {
  const source = input && typeof input === 'object' ? input : {}
  return {
    selectedTabId: String(source.selectedTabId || '').trim(),
    browserOpen: source.browserOpen === true,
    browserSection: normalizeTerminalBrowserSection(source.browserSection),
    browserSelectionSessionId: String(source.browserSelectionSessionId || '').trim(),
  }
}

// Every store update projects the thread session again. A value that is already normalized, or
// was normalized before, keeps its identity, so components that select it do not render again.
const normalizedValues = new WeakSet()
const normalizedBySource = new WeakMap()
function stableNormalized(value, normalize) {
  if (!value || typeof value !== 'object') return normalize(value)
  if (normalizedValues.has(value)) return value
  if (normalizedBySource.has(value)) return normalizedBySource.get(value)
  const normalized = normalize(value)
  if (normalized && typeof normalized === 'object') normalizedValues.add(normalized)
  normalizedBySource.set(value, normalized)
  return normalized
}

export function normalizeThreadSessionId(value) {
  const id = String(value ?? '').trim()
  return id || ''
}

export function resolveAppActiveThreadId() {
  try {
    return normalizeThreadSessionId(useAppStore.getState?.().activeThreadId)
  } catch {
    return ''
  }
}

export function resolveThreadSessionId(state, requestedThreadId = '') {
  return (
    normalizeThreadSessionId(requestedThreadId)
    || normalizeThreadSessionId(state?.activeThreadId)
    || resolveAppActiveThreadId()
    || DEFAULT_THREAD_SESSION_ID
  )
}

export function createEmptyThreadSession({
  selectedProvider = null,
  selectedModel = null,
} = {}) {
  return {
    selectedProvider: selectedProvider || null,
    selectedModel: selectedModel || null,
    modelByProvider: selectedProvider && selectedModel ? { [selectedProvider]: selectedModel } : {},
    pendingContextPrefix: '',
    messages: [],
    timeline: [],
    streamingId: null,
    streamingMessageIndex: null,
    streamingTimelineIndex: null,
    toolActivity: [],
    liveExecution: createEmptyLiveExecutionState(),
    contextUsage: createEmptyContextUsage(),
    costEstimate: createEmptyCostEstimate(),
    notices: [],
    suppressedNoticeKeys: [],
    pendingQuestionUser: null,
    pendingPlanDirection: null,
    agentFanoutConfirmRequest: null,
    writeConflicts: [],
    terminalDock: normalizeTerminalDockState(),
  }
}

export function buildThreadProjectionPatch(threadSession) {
  const normalized = threadSession && typeof threadSession === 'object'
    ? threadSession
    : createEmptyThreadSession()
  return {
    selectedProvider: normalized.selectedProvider || null,
    selectedModel: normalized.selectedModel || null,
    modelByProvider: normalized.modelByProvider || {},
    pendingContextPrefix: normalizePendingContextPrefixPayload(normalized.pendingContextPrefix),
    messages: Array.isArray(normalized.messages) ? normalized.messages : [],
    timeline: Array.isArray(normalized.timeline) ? normalized.timeline : [],
    streamingId: normalized.streamingId || null,
    streamingMessageIndex: Number.isInteger(normalized.streamingMessageIndex) ? normalized.streamingMessageIndex : null,
    streamingTimelineIndex: Number.isInteger(normalized.streamingTimelineIndex) ? normalized.streamingTimelineIndex : null,
    toolActivity: Array.isArray(normalized.toolActivity) ? normalized.toolActivity : [],
    liveExecution: normalized.liveExecution || createEmptyLiveExecutionState(),
    contextUsage: normalized.contextUsage || createEmptyContextUsage(),
    costEstimate: normalized.costEstimate || createEmptyCostEstimate(),
    notices: Array.isArray(normalized.notices) ? normalized.notices : [],
    suppressedNoticeKeys: Array.isArray(normalized.suppressedNoticeKeys) ? normalized.suppressedNoticeKeys : [],
    pendingQuestionUser: stableNormalized(normalized.pendingQuestionUser, normalizeQuestionUserRequest),
    pendingPlanDirection: normalized.pendingPlanDirection && typeof normalized.pendingPlanDirection === 'object' ? normalized.pendingPlanDirection : null,
    agentFanoutConfirmRequest: normalized.agentFanoutConfirmRequest ?? null,
    writeConflicts: Array.isArray(normalized.writeConflicts) ? normalized.writeConflicts : [],
    terminalDock: stableNormalized(normalized.terminalDock, normalizeTerminalDockState),
  }
}

export function snapshotProjectedThreadSession(state) {
  return {
    selectedProvider: state.selectedProvider || null,
    selectedModel: state.selectedModel || null,
    modelByProvider: state.modelByProvider || {},
    pendingContextPrefix: normalizePendingContextPrefixPayload(state.pendingContextPrefix),
    messages: Array.isArray(state.messages) ? state.messages : [],
    timeline: Array.isArray(state.timeline) ? state.timeline : [],
    streamingId: state.streamingId || null,
    streamingMessageIndex: Number.isInteger(state.streamingMessageIndex) ? state.streamingMessageIndex : null,
    streamingTimelineIndex: Number.isInteger(state.streamingTimelineIndex) ? state.streamingTimelineIndex : null,
    toolActivity: Array.isArray(state.toolActivity) ? state.toolActivity : [],
    liveExecution: state.liveExecution || createEmptyLiveExecutionState(),
    contextUsage: state.contextUsage || createEmptyContextUsage(),
    costEstimate: state.costEstimate || createEmptyCostEstimate(),
    notices: Array.isArray(state.notices) ? state.notices : [],
    suppressedNoticeKeys: Array.isArray(state.suppressedNoticeKeys) ? state.suppressedNoticeKeys : [],
    pendingQuestionUser: stableNormalized(state.pendingQuestionUser, normalizeQuestionUserRequest),
    pendingPlanDirection: state.pendingPlanDirection && typeof state.pendingPlanDirection === 'object' ? state.pendingPlanDirection : null,
    agentFanoutConfirmRequest: state.agentFanoutConfirmRequest ?? null,
    writeConflicts: Array.isArray(state.writeConflicts) ? state.writeConflicts : [],
    terminalDock: stableNormalized(state.terminalDock, normalizeTerminalDockState),
  }
}

export function buildThreadSelectionState(state, requestedThreadId = '') {
  const currentThreadId = resolveThreadSessionId(state, state?.activeThreadId)
  const nextThreadId = resolveThreadSessionId(state, requestedThreadId)
  const map = state?.threadStateById && typeof state.threadStateById === 'object'
    ? state.threadStateById
    : {}
  const nextMap = {
    ...map,
    [currentThreadId]: {
      ...(map[currentThreadId] || createEmptyThreadSession({
        selectedProvider: state?.selectedProvider || null,
        selectedModel: state?.selectedModel || null,
      })),
      ...snapshotProjectedThreadSession(state),
    },
  }
  const nextSession = nextMap[nextThreadId] || createEmptyThreadSession({
    selectedProvider: state?.selectedProvider || null,
    selectedModel: state?.selectedModel || null,
  })
  nextMap[nextThreadId] = nextSession
  return applyChatModeThreadSelection(state, applyProcessingModeThreadSelection(state, {
    activeThreadId: nextThreadId,
    threadStateById: nextMap,
    ...buildThreadProjectionPatch(nextSession),
  }))
}

export function removeThreadSessionState(state, removedThreadId = '', successorThreadId = '') {
  const removedId = normalizeThreadSessionId(removedThreadId)
  if (!removedId) return {}
  const activeThreadId = resolveThreadSessionId(state, state?.activeThreadId)
  const map = state?.threadStateById && typeof state.threadStateById === 'object'
    ? { ...state.threadStateById }
    : {}
  delete map[removedId]
  const totals = state?.threadUsageTotals && typeof state.threadUsageTotals === 'object'
    ? { ...state.threadUsageTotals }
    : {}
  delete totals[removedId]
  if (activeThreadId !== removedId) {
    return applyChatModeThreadRemoval(state, applyProcessingModeThreadRemoval(
      state,
      { threadStateById: map, threadUsageTotals: totals },
      removedId,
    ), removedId)
  }
  const nextThreadId = normalizeThreadSessionId(successorThreadId) || DEFAULT_THREAD_SESSION_ID
  const nextSession = map[nextThreadId] || createEmptyThreadSession()
  map[nextThreadId] = nextSession
  return applyChatModeThreadRemoval(state, applyProcessingModeThreadRemoval(state, {
    activeThreadId: nextThreadId,
    threadStateById: map,
    threadUsageTotals: totals,
    ...buildThreadProjectionPatch(nextSession),
  }, removedId), removedId)
}

export function captureChatRouteState(state) {
  return {
    activeThreadId: normalizeThreadSessionId(state?.activeThreadId),
    session: snapshotProjectedThreadSession(state),
  }
}

export function buildChatRouteRestoreState(state, snapshot = {}) {
  const activeThreadId = normalizeThreadSessionId(snapshot.activeThreadId)
  const session = snapshot.session && typeof snapshot.session === 'object'
    ? snapshot.session
    : createEmptyThreadSession()
  const map = state?.threadStateById && typeof state.threadStateById === 'object'
    ? state.threadStateById
    : {}
  return applyChatModeThreadSelection(state, {
    activeThreadId,
    threadStateById: activeThreadId ? { ...map, [activeThreadId]: session } : map,
    ...buildThreadProjectionPatch(session),
  })
}

// One field of a thread's session, read without building the whole snapshot: a selector that runs
// on every store update stays cheap.
export function selectThreadSessionField(state, requestedThreadId = '', field = '') {
  const threadId = resolveThreadSessionId(state, requestedThreadId)
  if (threadId === resolveThreadSessionId(state, state?.activeThreadId)) return state?.[field]
  return state?.threadStateById?.[threadId]?.[field]
}

export function getThreadSessionSnapshot(state, requestedThreadId = '') {
  const threadId = resolveThreadSessionId(state, requestedThreadId)
  const activeThreadId = resolveThreadSessionId(state, state?.activeThreadId)
  if (threadId === activeThreadId) {
    return {
      threadId,
      ...snapshotProjectedThreadSession(state),
    }
  }
  const map = state?.threadStateById && typeof state.threadStateById === 'object'
    ? state.threadStateById
    : {}
  const session = map[threadId] || createEmptyThreadSession({
    selectedProvider: state?.selectedProvider || null,
    selectedModel: state?.selectedModel || null,
  })
  return {
    threadId,
    ...buildThreadProjectionPatch(session),
  }
}

function hasActiveLiveExecution(threadSession = {}) {
  const liveExecution = threadSession?.liveExecution
  const turnsById = liveExecution?.turnsById && typeof liveExecution.turnsById === 'object'
    ? liveExecution.turnsById
    : {}
  return Object.values(turnsById).some((turn) => {
    const status = String(turn?.status || '').trim().toLowerCase()
    if (!['active', 'started', 'running'].includes(status)) return false
    const eventIds = Array.isArray(turn?.eventOrder) ? turn.eventOrder : []
    const eventsById = turn?.eventsById && typeof turn.eventsById === 'object'
      ? turn.eventsById
      : {}
    const hasTerminalEvent = eventIds.some((eventId) => {
      const event = eventsById[eventId]
      const eventKind = String(event?.activity?.eventKind || event?.eventKind || '').trim().toLowerCase()
      return eventKind === 'turn_completed'
        || eventKind === 'turn_cancelled'
        || eventKind === 'turn_interrupted'
        || eventKind === 'moa_delegation_done'
    })
    if (hasTerminalEvent) return false
    return eventIds.some((eventId) => {
      const event = eventsById[eventId]
      return String(event?.status || '').trim().toLowerCase() === 'active'
    })
  })
}

export function threadSessionHasLiveState(threadSession = {}) {
  const streamingId = String(threadSession?.streamingId || '').trim()
  const messages = Array.isArray(threadSession?.messages) ? threadSession.messages : []
  if (messages.some((message) => {
    if (String(message?.status || '').trim().toLowerCase() !== 'streaming') return false
    if (!streamingId) return true
    return String(message?.id || '').trim() === streamingId
  })) return true
  return hasActiveLiveExecution(threadSession)
}

export function updateThreadSessionState(state, targetThreadId, updater) {
  const threadId = resolveThreadSessionId(state, targetThreadId)
  const activeThreadId = resolveThreadSessionId(state, state?.activeThreadId)
  const map = state?.threadStateById && typeof state.threadStateById === 'object'
    ? state.threadStateById
    : {}
  const seededSession = map[threadId] || createEmptyThreadSession({
    selectedProvider: state?.selectedProvider || null,
    selectedModel: state?.selectedModel || null,
  })
  const baseSession = threadId === activeThreadId
    ? { ...seededSession, ...snapshotProjectedThreadSession(state) }
    : seededSession
  const patch = typeof updater === 'function' ? updater(baseSession, threadId) : null
  if (!patch || typeof patch !== 'object') return {}
  const nextSession = {
    ...baseSession,
    ...patch,
  }
  const nextThreadStateById = {
    ...map,
    [threadId]: nextSession,
  }
  if (threadId !== activeThreadId) {
    return { threadStateById: nextThreadStateById }
  }
  return {
    threadStateById: nextThreadStateById,
    ...buildThreadProjectionPatch(nextSession),
  }
}

export function findThreadIdByMessageId(state, messageId) {
  const targetId = String(messageId || '').trim()
  const activeThreadId = resolveThreadSessionId(state, state?.activeThreadId)
  if (!targetId) return activeThreadId
  const activeMessages = Array.isArray(state?.messages) ? state.messages : []
  if (activeMessages.some((entry) => String(entry?.id || '').trim() === targetId)) {
    return activeThreadId
  }
  const map = state?.threadStateById && typeof state.threadStateById === 'object'
    ? state.threadStateById
    : {}
  for (const [threadId, threadState] of Object.entries(map)) {
    const rows = Array.isArray(threadState?.messages) ? threadState.messages : []
    if (rows.some((entry) => String(entry?.id || '').trim() === targetId)) {
      return resolveThreadSessionId(state, threadId)
    }
  }
  return activeThreadId
}

function threadContainsMessageId(state, threadId, messageId) {
  const targetThreadId = resolveThreadSessionId(state, threadId)
  const targetMessageId = String(messageId || '').trim()
  if (!targetThreadId || !targetMessageId) return false
  const activeThreadId = resolveThreadSessionId(state, state?.activeThreadId)
  if (targetThreadId === activeThreadId) {
    const activeMessages = Array.isArray(state?.messages) ? state.messages : []
    return activeMessages.some((entry) => String(entry?.id || '').trim() === targetMessageId)
  }
  const map = state?.threadStateById && typeof state.threadStateById === 'object'
    ? state.threadStateById
    : {}
  const rows = Array.isArray(map?.[targetThreadId]?.messages) ? map[targetThreadId].messages : []
  return rows.some((entry) => String(entry?.id || '').trim() === targetMessageId)
}

export function resolveTargetThreadIdForMessage(state, explicitThreadId = '', messageId = '') {
  const requested = String(explicitThreadId || '').trim()
  const targetMessageId = String(messageId || '').trim()
  if (!requested) return findThreadIdByMessageId(state, targetMessageId)
  const resolvedRequested = resolveThreadSessionId(state, requested)
  if (!targetMessageId) return resolvedRequested
  if (threadContainsMessageId(state, resolvedRequested, targetMessageId)) {
    return resolvedRequested
  }
  const byMessageId = findThreadIdByMessageId(state, targetMessageId)
  if (threadContainsMessageId(state, byMessageId, targetMessageId)) {
    return byMessageId
  }
  return resolvedRequested
}
