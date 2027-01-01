import { create } from 'zustand'
import { normalizeComposerRoleTargets } from '../../common/chat/composer-role-targets.mjs'
import { persist } from 'zustand/middleware'
import { now, resolveStreamingIndexes, withActivityTimestamp, toTimelineMessage, toTimelineTool, upsertTimelineMessage } from './chat/activity-builders.mjs'
import { createEmptyContextUsage, createEmptyCostEstimate } from './chat/usage-normalizers.mjs'
import { mapTimelineFromPersistedEvents } from './chat/timeline-hydration.mjs'
import {
  appendCappedItem,
  appendTimelineRow,
  primeModelCapabilities,
  canonicalizeSelectedModel,
  normalizePendingContextPrefixPayload,
  normalizeStreamMetaPatch,
  computeDerivedStreamMeta,
  updateMessageAndTimelineById,
  createUsageContinuityActions,
} from './chat/use-chat-store-helpers.mjs'
import { dedupeWriteConflicts, normalizeWriteConflict } from './chat/write-conflict-utils.mjs'
import { rememberSettledWriteConflict, withoutSettledWriteConflicts } from './chat/settled-write-conflicts.mjs'
import {
  createEmptyLiveExecutionState,
  upsertLiveExecutionActivity,
  appendLiveExecutionToolOutput,
  reconcileFinalAssistantTextInLiveExecution,
} from './chat/live-execution-store.mjs'
import { appendExecutionCommentaryToLiveExecution } from './chat/use-chat-store-reasoning-live.mjs'
import {
  buildChatRouteRestoreState,
  buildThreadSelectionState,
  createEmptyThreadSession,
  getThreadSessionSnapshot,
  normalizeThreadSessionId,
  resolveAppActiveThreadId,
  resolveTargetThreadIdForMessage,
  resolveThreadSessionId,
  removeThreadSessionState,
  threadSessionHasLiveState,
  updateThreadSessionState,
} from './chat/thread-session-store-utils.mjs'
import { createChatStorePersistConfig } from './chat/use-chat-store-persist-config.mjs'
import { createNoticeActions } from './chat/use-chat-store-notice-actions.mjs'
import { createReasoningActions } from './chat/use-chat-store-reasoning-actions.mjs'
import { createMessageLifecycleActions } from './chat/use-chat-store-message-lifecycle-actions.mjs'
import { createTurnMessageActions } from './chat/use-chat-store-turn-message-actions.mjs'
import { createBackgroundJobMessageActions } from './chat/background-job-message-actions.mjs'
import { ASSISTANT_PHASE_COMMENTARY, normalizeAssistantPhase } from '../../common/chat/assistant-phase.mjs'
import useAppStore from './useAppStore.js'
import { normalizeQuestionUserRequest } from '../../common/chat/question-user-request.mjs'
import { createProcessingModeStoreActions, INITIAL_CHAT_PROCESSING_MODE_STATE } from './chat/chat-processing-mode-store.mjs'
import { createChatModeStoreActions, INITIAL_CHAT_MODE_STATE } from './chat/chat-mode-store.mjs'
import { normalizeExplicitRoute } from './chat/new-thread-route.mjs'
import { saveThreadRoute } from './chat/thread-route-save.mjs'
import { evictColdThreadHistories, noteThreadVisit } from './chat/thread-history-cursor.mjs'
import { isAwaitingReattach } from './chat/live-turn-reattach.mjs'
import { providersEqual, terminalDockStatesEqual, toolActivityRenderFieldsEqual } from './chat/store-render-equality.mjs'

const CHAT_STORAGE_KEY = 'addom-chat-store-v1'

let _threadDebugEnabled = false
let lastSyncedThreadSessionId = ''
/** Call once after settings hydration; checked at mutation time. */
export function setThreadSessionDebug(enabled) { _threadDebugEnabled = !!enabled }
function getThreadSessionDebugEnabled() { return _threadDebugEnabled }

const MAX_TOOL_ACTIVITY_ITEMS = 500
const MAX_NOTICES = 8
const MAX_SUPPRESSED_NOTICE_KEYS = 64

/**
 * useChatStore - chat UI state.
 */
let recentThreadIds = []

const useChatStore = create(persist((set, get) => ({
  providers: [],
  selectedProvider: null,
  selectedModel: null,
  modelByProvider: {},
  // The route the user last picked by hand; a new thread starts on it (see new-thread-route.mjs).
  lastExplicitRoute: null,
  ...INITIAL_CHAT_MODE_STATE,
  ...INITIAL_CHAT_PROCESSING_MODE_STATE,

  pendingContextPrefix: '',

  setProviders: (providers) => {
    const normalizedProviders = Array.isArray(providers) ? providers : []
    set((state) => (
      providersEqual(state.providers, normalizedProviders)
        ? state
        : { providers: normalizedProviders }
    ))
  },

  setSelectedProvider: (id, options = {}) => {
    const state = get()
    const { providers } = state
    const targetSession = getThreadSessionSnapshot(state, String(options?.threadId || '').trim())
    const activeThreadId = targetSession.threadId
    const selectedProvider = String(targetSession.selectedProvider || '')
    const selectedModel = String(targetSession.selectedModel || '')
    const provider = providers.find((p) => p.id === id)
    const rememberedModel = targetSession.modelByProvider?.[id]
    const nextModel = rememberedModel || provider?.defaultModel || null

    if (options?.explicit === true && id) {
      set({ lastExplicitRoute: normalizeExplicitRoute({ providerId: id, model: nextModel }) })
      saveThreadRoute(activeThreadId, id, nextModel)
    }
    set((s) => updateThreadSessionState(s, activeThreadId, (thread) => ({
      selectedProvider: id,
      selectedModel: nextModel,
      modelByProvider: {
        ...thread.modelByProvider,
        ...(selectedProvider && selectedModel ? { [selectedProvider]: selectedModel } : {}),
        ...(id && nextModel ? { [id]: nextModel } : {}),
      },
    })))
    primeModelCapabilities(id, nextModel)
  },

  setSelectedModel: (model, options = {}) => {
    const state = get()
    const targetSession = getThreadSessionSnapshot(state, String(options?.threadId || '').trim())
    const selectedProvider = String(targetSession.selectedProvider || '')
    const normalized = canonicalizeSelectedModel(selectedProvider, model)
    const next = String(normalized.modelId || model || '')
    if (options?.explicit === true && selectedProvider && next) {
      set({ lastExplicitRoute: normalizeExplicitRoute({ providerId: selectedProvider, model: next }) })
      saveThreadRoute(targetSession.threadId, selectedProvider, next)
    }
    set((s) => updateThreadSessionState(s, targetSession.threadId, (thread) => ({
      selectedModel: next || null,
      modelByProvider: {
        ...thread.modelByProvider,
        ...(selectedProvider && next ? { [selectedProvider]: next } : {}),
      },
    })))
    primeModelCapabilities(selectedProvider, next)
  },

  // A thread's provider and model in one update and one capability probe (a thread switch applies
  // both; two setters would store twice and probe the provider's default model on the way).
  setThreadRoute: ({ providerId = '', model = '' } = {}, options = {}) => {
    const state = get()
    const targetSession = getThreadSessionSnapshot(state, String(options?.threadId || '').trim())
    const previousProvider = String(targetSession.selectedProvider || '')
    const previousModel = String(targetSession.selectedModel || '')
    const provider = String(providerId || '').trim() || previousProvider
    const requested = String(model || '').trim() || (provider === previousProvider
      ? previousModel
      : targetSession.modelByProvider?.[provider] || state.providers.find((p) => p.id === provider)?.defaultModel || '')
    const normalized = canonicalizeSelectedModel(provider, requested)
    const next = String(normalized.modelId || requested || '') || null
    set((s) => updateThreadSessionState(s, targetSession.threadId, (thread) => ({
      selectedProvider: provider || null,
      selectedModel: next,
      modelByProvider: {
        ...thread.modelByProvider,
        ...(previousProvider && previousModel && previousProvider !== provider ? { [previousProvider]: previousModel } : {}),
        ...(provider && next ? { [provider]: next } : {}),
      },
    })))
    primeModelCapabilities(provider, next)
  },

  setPendingContextPrefix: (value, options = {}) => set((s) => updateThreadSessionState(
    s,
    String(options?.threadId || '').trim() || s.activeThreadId,
    () => ({
    pendingContextPrefix: normalizePendingContextPrefixPayload(value),
    }),
  )),
  consumePendingContextPrefix: (options = {}) => {
    const state = get()
    const targetThreadId = String(options?.threadId || '').trim() || state.activeThreadId
    const targetSession = getThreadSessionSnapshot(state, targetThreadId)
    const payload = normalizePendingContextPrefixPayload(targetSession.pendingContextPrefix)
    set((s) => updateThreadSessionState(s, targetThreadId, () => ({
      pendingContextPrefix: '',
    })))
    return payload || null
  },

  setActiveThread: (threadId) => {
    const state = get()
    const nextState = buildThreadSelectionState(state, threadId)
    if (_threadDebugEnabled) {
      console.debug('[thread-session] setActiveThread', { from: state.activeThreadId, to: nextState.activeThreadId })
    }
    // Only the most recently opened threads keep their loaded history in memory.
    recentThreadIds = noteThreadVisit(recentThreadIds, nextState.activeThreadId)
    nextState.threadStateById = evictColdThreadHistories(nextState.threadStateById, {
      recentThreadIds,
      activeThreadId: nextState.activeThreadId,
      isProtected: (id, session) => threadSessionHasLiveState(session) || isAwaitingReattach(id),
    })
    set(nextState)
  },

  // Where the thread's loaded history ends (null: load it whole next time). It lives on the
  // thread's own session entry, which every switch keeps; it is not a projected field. A thread
  // whose rows were cleared since (Clear, a reset) no longer holds what the cursor describes.
  getThreadHistoryCursor: (threadId = '') => {
    const state = get()
    const id = String(threadId || '').trim()
    const cursor = state.threadStateById?.[id]?.historyCursor || null
    if (!cursor || cursor.lastEventId === 0) return cursor
    const session = getThreadSessionSnapshot(state, id)
    return (session.timeline?.length || session.messages?.length) ? cursor : null
  },
  setThreadHistoryCursor: (threadId, cursor = null) => {
    const id = String(threadId || '').trim()
    if (!id) return
    set((s) => updateThreadSessionState(s, id, (thread) => (
      thread.historyCursor === cursor ? null : { historyCursor: cursor }
    )))
  },

  removeThread: (threadId, { successorThreadId = '' } = {}) => {
    set((state) => removeThreadSessionState(state, threadId, successorThreadId))
  },

  restoreChatRoute: (snapshot) => {
    const nextState = buildChatRouteRestoreState(get(), snapshot)
    set(nextState)
    lastSyncedThreadSessionId = resolveThreadSessionId(nextState, nextState.activeThreadId)
  },

  ...createChatModeStoreActions({ get, set }),
  ...createProcessingModeStoreActions({ get, set }),

  activeThreadId: resolveThreadSessionId({}, resolveAppActiveThreadId()),
  threadStateById: (() => {
    const initialThreadId = resolveThreadSessionId({}, resolveAppActiveThreadId())
    return {
      [initialThreadId]: createEmptyThreadSession(),
    }
  })(),
  messages: [],
  timeline: [],
  streamingId: null,
  streamingMessageIndex: null,
  streamingTimelineIndex: null,
  toolActivity: [],
  liveExecution: createEmptyLiveExecutionState(),
  contextUsage: createEmptyContextUsage(),
  costEstimate: createEmptyCostEstimate(),
  threadUsageTotals: {},
  notices: [],
  suppressedNoticeKeys: [],
  pendingQuestionUser: null,
  pendingPlanDirection: null,
  agentFanoutConfirmRequest: null,
  writeConflicts: [],

  pushWriteConflict: (conflict = {}, options = {}) => {
    const targetThreadId = String(options?.threadId || conflict.threadId || '').trim()
    const entry = normalizeWriteConflict(conflict, { threadId: targetThreadId })
    if (!entry) return
    set((s) => updateThreadSessionState(s, targetThreadId, (thread) => ({
      writeConflicts: dedupeWriteConflicts([
        ...(Array.isArray(thread.writeConflicts) ? thread.writeConflicts : []),
        entry,
      ]),
    })))
  },

  resolveWriteConflict: (conflictId, options = {}) => {
    const id = String(conflictId || '').trim()
    if (!id) return
    rememberSettledWriteConflict(id)
    const targetThreadId = String(options?.threadId || '').trim()
    set((s) => updateThreadSessionState(s, targetThreadId || s.activeThreadId, (thread) => ({
      writeConflicts: (Array.isArray(thread.writeConflicts) ? thread.writeConflicts : []).map((c) => (
        c.id === id ? { ...c, resolved: true } : c
      )),
    })))
  },

  dismissWriteConflict: (conflictId, options = {}) => {
    const id = String(conflictId || '').trim()
    if (!id) return
    rememberSettledWriteConflict(id)
    const targetThreadId = String(options?.threadId || '').trim()
    set((s) => updateThreadSessionState(s, targetThreadId || s.activeThreadId, (thread) => ({
      writeConflicts: (Array.isArray(thread.writeConflicts) ? thread.writeConflicts : []).filter((c) => c.id !== id),
    })))
  },

  setConflictMergeProposal: (conflictId, proposal = null, options = {}) => {
    const id = String(conflictId || '').trim()
    if (!id) return
    const targetThreadId = String(options?.threadId || '').trim()
    set((s) => updateThreadSessionState(s, targetThreadId || s.activeThreadId, (thread) => ({
      writeConflicts: (Array.isArray(thread.writeConflicts) ? thread.writeConflicts : []).map((c) => {
        if (c.id !== id) return c
        return {
          ...c,
          mergeProposal: proposal && typeof proposal === 'object'
            ? {
              content: typeof proposal.content === 'string' ? proposal.content : '',
              explanation: String(proposal.explanation || '').trim(),
              error: String(proposal.error || '').trim(),
              errorKind: String(proposal.errorKind || '').trim(),
              status: String(proposal.status || 'ready').trim(),
              generatedAt: Number(proposal.generatedAt || Date.now()) || Date.now(),
            }
            : null,
        }
      }),
    })))
  },

  hydrateFromTimeline: (events = [], options = {}) => {
    const threadId = typeof options === 'string'
      ? options
      : String(options?.threadId || '')
    const mapped = mapTimelineFromPersistedEvents(events, { threadId })
    if (_threadDebugEnabled) {
      console.debug('[thread-session] hydrateFromTimeline', { threadId, eventCount: events.length, messageCount: mapped.messages.length })
    }
    set((s) => {
      const resolvedThreadId = resolveThreadSessionId(s, threadId)
      const existingThread = getThreadSessionSnapshot(s, resolvedThreadId)
      const existingPendingQuestionUser = normalizeQuestionUserRequest(existingThread.pendingQuestionUser)
      const shouldPreserveBridgePendingQuestionUser = (
        !mapped.pendingQuestionUser
        && String(existingPendingQuestionUser?.source || '').trim().toLowerCase() === 'openai_account_bridge'
      )
      const nextContextUsage = mapped.contextUsage || createEmptyContextUsage()
      const nextThreadUsageTotals = {
        inputTokens: Number(nextContextUsage.rollingInputTokens || 0) || 0,
        outputTokens: Number(nextContextUsage.rollingOutputTokens || 0) || 0,
        reasoningTokens: Number(nextContextUsage.rollingReasoningTokens || 0) || 0,
        totalTokens: Number(nextContextUsage.rollingTotalTokens || 0) || 0,
      }
      const nextState = updateThreadSessionState(s, resolvedThreadId, () => ({
        messages: mapped.messages,
        toolActivity: mapped.toolActivity,
        liveExecution: mapped.liveExecution || createEmptyLiveExecutionState(),
        timeline: mapped.timeline,
        contextUsage: nextContextUsage,
        costEstimate: mapped.costEstimate || createEmptyCostEstimate(),
        streamingId: null,
        streamingMessageIndex: null,
        streamingTimelineIndex: null,
        pendingQuestionUser: mapped.pendingQuestionUser ?? (
          shouldPreserveBridgePendingQuestionUser
            ? existingPendingQuestionUser
            : null
        ),
        pendingPlanDirection: mapped.pendingPlanDirection || null,
        notices: mapped.notices,
        suppressedNoticeKeys: mapped.notices.map(notice => `image_resize:${notice.meta.imageResizeKey}`),
        agentFanoutConfirmRequest: null,
        writeConflicts: withoutSettledWriteConflicts(dedupeWriteConflicts(mapped.writeConflicts)),
      }))
      return {
        ...nextState,
        threadUsageTotals: {
          ...(s.threadUsageTotals && typeof s.threadUsageTotals === 'object' ? s.threadUsageTotals : {}),
          [resolvedThreadId]: nextThreadUsageTotals,
        },
      }
    })
  },

  pushToolActivity: (entry) => {
    if (!entry || typeof entry !== 'object') return
    const normalized = withActivityTimestamp({
      id: String(entry.id || crypto.randomUUID()),
      ...entry,
    })
    const targetThreadId = String(normalized.threadId || '').trim()
    set((s) => updateThreadSessionState(s, targetThreadId, (thread) => {
      if (!normalized.authMethod && thread.costEstimate?.turnId === normalized.turnId) {
        normalized.authMethod = thread.costEstimate.authMethod
      }
      const shouldCoalesce = normalized.coalesce === true
      const normalizedId = String(normalized.id || '').trim()
      const resetActiveRoundDraft = (activity) => {
        const eventKind = String(activity?.eventKind || '').trim().toLowerCase()
        const type = String(activity?.type || '').trim().toLowerCase()
        const startsTool = eventKind === 'tool_pending' || eventKind === 'tool_executing'
          || eventKind === 'provider_tool_status' || type === 'pending' || type === 'executing'
        if (!startsTool || !thread.streamingId || !activity?.turnId) return null
        const { messageIndex } = resolveStreamingIndexes(thread, thread.streamingId)
        const target = messageIndex >= 0 ? thread.messages[messageIndex] : null
        if (!target || String(target?.streamMeta?.turnId || '').trim() !== String(activity.turnId).trim()) return null
        if (!String(target?.content || '')) return null
        return updateMessageAndTimelineById(thread, thread.streamingId, (current) => ({ ...current, content: '' }))
      }
      if (shouldCoalesce && normalizedId) {
        const existingIdx = thread.toolActivity.findIndex((activity) => String(activity?.id || '').trim() === normalizedId)
        if (existingIdx >= 0) {
          const existing = thread.toolActivity[existingIdx]
          if (toolActivityRenderFieldsEqual(existing, normalized)) {
            return null
          }
          const updated = {
            ...existing,
            ...normalized,
            id: existing.id,
            createdAt: existing.createdAt,
          }
          const nextTools = [...thread.toolActivity]
          nextTools[existingIdx] = updated

          const cleared = resetActiveRoundDraft(updated)
          const baseTimeline = cleared?.timeline || thread.timeline
          const timelineIdx = baseTimeline.findIndex(
            (row) => row?.kind === 'tool' && String(row?.activity?.id || '').trim() === normalizedId,
          )
          let nextTimeline = baseTimeline
          if (timelineIdx >= 0) {
            nextTimeline = [...baseTimeline]
            nextTimeline[timelineIdx] = {
              ...nextTimeline[timelineIdx],
              activity: updated,
            }
          }

          return ({
            ...(cleared ? { messages: cleared.messages } : {}),
            toolActivity: nextTools,
            liveExecution: upsertLiveExecutionActivity(thread.liveExecution || createEmptyLiveExecutionState(), updated),
            timeline: nextTimeline,
          })
        }
      }

      const cleared = resetActiveRoundDraft(normalized)
      const nextTools = appendCappedItem(thread.toolActivity, normalized, MAX_TOOL_ACTIVITY_ITEMS)
      const nextTimeline = appendTimelineRow(cleared?.timeline || thread.timeline, toTimelineTool(normalized))
      return ({
        ...(cleared ? { messages: cleared.messages } : {}),
        toolActivity: nextTools,
        liveExecution: upsertLiveExecutionActivity(thread.liveExecution || createEmptyLiveExecutionState(), normalized),
        timeline: nextTimeline,
      })
    }))
  },

  clearToolActivity: (threadId = '') => set((s) => updateThreadSessionState(s, threadId, () => ({
    toolActivity: [],
    liveExecution: createEmptyLiveExecutionState(),
  }))),
  getThreadState: (threadId = '') => {
    const state = get()
    return getThreadSessionSnapshot(state, threadId)
  },
  hasLiveThreadSession: (threadId = '') => {
    const state = get()
    const session = getThreadSessionSnapshot(state, threadId)
    return threadSessionHasLiveState(session)
  },
  appendLiveExecutionToolOutput: (payload = {}) => set((s) => updateThreadSessionState(
    s,
    String(payload.threadId || '').trim(),
    (thread) => ({
      liveExecution: appendLiveExecutionToolOutput(thread.liveExecution || createEmptyLiveExecutionState(), payload),
    }),
  )),
  // Buffered pieces of one thread (stdout and stderr in turn) land in one store update.
  appendLiveExecutionToolOutputs: (threadId = '', payloads = []) => set((s) => updateThreadSessionState(
    s,
    String(threadId || '').trim(),
    (thread) => ({
      liveExecution: payloads.reduce(
        (liveExecution, payload) => appendLiveExecutionToolOutput(liveExecution, payload),
        thread.liveExecution || createEmptyLiveExecutionState(),
      ),
    }),
  )),

  ...createNoticeActions({
    set,
    get,
    now,
    appendCappedItem,
    maxNotices: MAX_NOTICES,
    maxSuppressedNoticeKeys: MAX_SUPPRESSED_NOTICE_KEYS,
    resolveThreadSessionId,
    updateThreadSessionState,
  }),

  setAgentFanoutConfirmRequest: (payload = null) => {
    if (!payload || typeof payload !== 'object') {
      set((s) => updateThreadSessionState(s, s.activeThreadId, () => ({
        agentFanoutConfirmRequest: null,
      })))
      return
    }
    set((s) => updateThreadSessionState(
      s,
      String(payload.threadId || '').trim(),
      () => ({
        agentFanoutConfirmRequest: {
          ...payload,
          requestId: String(payload.requestId || ''),
          decisionOptions: ['launch_all', 'limit', 'without_agents', 'stop_turn'],
        },
      }),
    ))
  },

  clearAgentFanoutConfirmRequest: (threadId = '') => set((s) => updateThreadSessionState(s, threadId, () => ({
    agentFanoutConfirmRequest: null,
  }))),
  ...createUsageContinuityActions({
    set,
    get,
    resolveThreadSessionId,
    updateThreadSessionState,
  }),

  setPendingQuestionUser: (questionUser = null, options = {}) => set((s) => updateThreadSessionState(
    s,
    String(options?.threadId || '').trim() || s.activeThreadId,
    () => ({
      pendingQuestionUser: normalizeQuestionUserRequest(questionUser),
    }),
  )),
  clearPendingQuestionUser: (options = {}) => set((s) => updateThreadSessionState(
    s,
    String(options?.threadId || '').trim() || s.activeThreadId,
    () => ({
      pendingQuestionUser: null,
    }),
  )),
  setPendingPlanDirection: (plan = null, options = {}) => set((s) => updateThreadSessionState(
    s,
    String(options?.threadId || '').trim() || s.activeThreadId,
    () => ({ pendingPlanDirection: plan && typeof plan === 'object' ? plan : null }),
  )),
  setTerminalDockState: (patch = {}, options = {}) => set((s) => updateThreadSessionState(
    s,
    String(options?.threadId || '').trim() || s.activeThreadId,
    (thread) => {
      const currentTerminalDock = thread.terminalDock && typeof thread.terminalDock === 'object'
        ? thread.terminalDock
        : {}
      const nextTerminalDock = {
        ...currentTerminalDock,
        ...(patch && typeof patch === 'object' ? patch : {}),
      }
      if (terminalDockStatesEqual(currentTerminalDock, nextTerminalDock)) return null
      return {
        terminalDock: nextTerminalDock,
      }
    },
  )),
  setTerminalDockSelectedTab: (selectedTabId = '', options = {}) => set((s) => updateThreadSessionState(
    s,
    String(options?.threadId || '').trim() || s.activeThreadId,
    (thread) => {
      const nextSelectedTabId = String(selectedTabId || '').trim()
      const currentTerminalDock = thread.terminalDock && typeof thread.terminalDock === 'object'
        ? thread.terminalDock
        : {}
      if (String(currentTerminalDock.selectedTabId || '').trim() === nextSelectedTabId) return null
      return {
        terminalDock: {
          ...currentTerminalDock,
          selectedTabId: nextSelectedTabId,
        },
      }
    },
  )),

  addUserMessage: (content, options = {}) => {
    const id = crypto.randomUUID()
    // content may be a string or an array of content parts (text + attachments)
    const message = { id, role: 'user', content, status: 'done', createdAt: now(), composerRoleTargets: normalizeComposerRoleTargets(options.composerRoleTargets), ...(options.timelineAction ? { timelineAction: options.timelineAction } : {}), ...(options.modelContent ? { modelContent: options.modelContent } : {}), ...(options.retryOfTurnId ? { retryOfTurnId: options.retryOfTurnId } : {}), ...(Array.isArray(options.reviewNotes) && options.reviewNotes.length > 0 ? { reviewNotes: options.reviewNotes } : {}) }
    set((s) => updateThreadSessionState(
      s,
      String(options?.threadId || '').trim() || s.activeThreadId,
      (thread) => ({
        messages: appendCappedItem(thread.messages, message),
        timeline: appendTimelineRow(thread.timeline, toTimelineMessage(message, now())),
        pendingQuestionUser: null,
      }),
    ))
    return id
  },

  addAssistantPlaceholder: (options = {}) => {
    const id = crypto.randomUUID()
    if (_threadDebugEnabled) {
      console.debug('[thread-session] stream:start', { threadId: String(options?.threadId || '').trim(), messageId: id })
    }
    const message = {
      id,
      role: 'assistant',
      content: '',
      status: 'streaming',
      createdAt: now(),
      phase: '',
      reasoning: '',
      reasoningDone: false,
      reasoningMeta: {
        mode: 'none',
        chunkCount: 0,
        charsStreamed: 0,
      },
      streamMeta: {},
    }
    set((s) => updateThreadSessionState(
      s,
      String(options?.threadId || '').trim() || s.activeThreadId,
      (thread) => {
        const nextMessages = appendCappedItem(thread.messages, message)
        const nextTimeline = appendTimelineRow(thread.timeline, toTimelineMessage(message, now()))
        const msgIndex = nextMessages.length - 1
        const timelineIndex = nextTimeline.length - 1
        return {
          messages: nextMessages,
          timeline: nextTimeline,
          streamingId: id,
          streamingMessageIndex: msgIndex >= 0 ? msgIndex : null,
          streamingTimelineIndex: timelineIndex >= 0 ? timelineIndex : null,
          costEstimate: createEmptyCostEstimate(),
        }
      },
    ))
    return id
  },

  ensureAssistantPlaceholder: ({ messageId = '', threadId = '', turnId = '' } = {}) => {
    const id = String(messageId || '').trim()
    if (!id) return null
    set((s) => updateThreadSessionState(
      s,
      String(threadId || '').trim() || s.activeThreadId,
      (thread) => {
        const existingIndex = thread.messages.findIndex((m) => m && m.id === id)
        if (existingIndex >= 0) {
          // The turn's closing events can arrive after the answer is final; it must not read as running again.
          if (thread.messages[existingIndex].status !== 'streaming') return null
          const existingTimelineIndex = thread.timeline.findIndex((row) => (
            row?.kind === 'message' && row?.message?.id === id
          ))
          return {
            streamingId: id,
            streamingMessageIndex: existingIndex,
            streamingTimelineIndex: existingTimelineIndex >= 0 ? existingTimelineIndex : null,
          }
        }
        const message = {
          id,
          role: 'assistant',
          content: '',
          status: 'streaming',
          createdAt: now(),
          phase: null,
          reasoning: '',
          reasoningDone: false,
          reasoningMeta: {
            mode: 'none',
            chunkCount: 0,
            charsStreamed: 0,
          },
          streamMeta: turnId ? { turnId } : {},
        }
        const nextMessages = appendCappedItem(thread.messages, message)
        const nextTimeline = appendTimelineRow(thread.timeline, toTimelineMessage(message, now()))
        const msgIndex = nextMessages.length - 1
        const timelineIndex = nextTimeline.length - 1
        return {
          messages: nextMessages,
          timeline: nextTimeline,
          streamingId: id,
          streamingMessageIndex: msgIndex >= 0 ? msgIndex : null,
          streamingTimelineIndex: timelineIndex >= 0 ? timelineIndex : null,
        }
      },
    ))
    return id
  },

  appendChunk: (id, chunk, options = {}) => {
    const delta = String(chunk ?? '')
    if (!delta && options?.replace !== true) return
    const requestedThreadId = String(options?.threadId || '').trim()
    const phase = normalizeAssistantPhase(options?.phase)
    set((s) => updateThreadSessionState(
      s,
      resolveTargetThreadIdForMessage(s, requestedThreadId, id),
      (thread) => {
        const streamMeta = options?.streamMeta && typeof options.streamMeta === 'object' ? options.streamMeta : null
        const { messageIndex } = resolveStreamingIndexes(thread, id)
        const existingTarget = messageIndex >= 0 ? thread.messages[messageIndex] : null
        const turnId = String(options?.turnId || streamMeta?.turnId || existingTarget?.streamMeta?.turnId || '').trim()
        const threadId = String(requestedThreadId || streamMeta?.threadId || existingTarget?.streamMeta?.threadId || '').trim()
        const messagePatch = updateMessageAndTimelineById(thread, id, (target) => ({
          ...target,
          ...(options?.replace === true
            ? { content: delta }
            : phase !== ASSISTANT_PHASE_COMMENTARY
              ? { content: String(target?.content || '') + delta }
              : {}),
          ...(streamMeta ? { streamMeta: computeDerivedStreamMeta(normalizeStreamMetaPatch(target?.streamMeta, streamMeta)) } : {}),
        }))
        let liveExecution = thread.liveExecution || createEmptyLiveExecutionState()
        if (turnId) {
          if (options?.replace === true) {
            liveExecution = reconcileFinalAssistantTextInLiveExecution(liveExecution, {
              turnId,
              discardTrailing: true,
            })
          }
          if (delta) {
            const eventAt = Number(options?.emittedAt || streamMeta?.lastChunkAt || streamMeta?.startedAt || 0) || now()
            liveExecution = appendExecutionCommentaryToLiveExecution(liveExecution, {
              threadId,
              turnId,
              round: options?.round ?? streamMeta?.round ?? 0,
              phase,
              chunk: delta,
              emittedAt: eventAt,
              streamMeta: {
                ...(streamMeta || {}),
                threadId,
                turnId,
                ...(options?.round != null ? { round: Math.max(0, Number(options.round) || 0) } : {}),
                ...(options?.reasoningSegment != null ? { reasoningSegment: Math.max(0, Number(options.reasoningSegment) || 0) } : {}),
                lastChunkAt: eventAt,
              },
            })
          }
        }
        return {
          ...messagePatch,
          ...(liveExecution !== thread.liveExecution ? { liveExecution } : {}),
        }
      },
    ))
  },

  ...createReasoningActions({
    set,
    now,
    updateMessageAndTimelineById,
    updateThreadSessionState,
    resolveThreadSessionId,
    normalizeStreamMetaPatch,
    computeDerivedStreamMeta,
  }),
  ...createTurnMessageActions({ set, createEmptyLiveExecutionState, updateMessageAndTimelineById, updateThreadSessionState }),
  ...createBackgroundJobMessageActions({ set, updateThreadSessionState, appendCappedItem, appendTimelineRow }),
  ...createMessageLifecycleActions({
    set,
    now,
    createEmptyLiveExecutionState,
    createEmptyContextUsage,
    createEmptyCostEstimate,
      resolveStreamingIndexes,
    resolveThreadSessionId,
    resolveTargetThreadIdForMessage,
    updateMessageAndTimelineById,
    updateThreadSessionState,
    upsertTimelineMessage,
    normalizeAssistantPhase,
    normalizeStreamMetaPatch,
    computeDerivedStreamMeta,
    getThreadDebugEnabled: getThreadSessionDebugEnabled,
    normalizeQuestionUserRequest,
  }),
}), createChatStorePersistConfig({
  chatStorageKey: CHAT_STORAGE_KEY,
  canonicalizeSelectedModel,
})))

lastSyncedThreadSessionId = resolveThreadSessionId(
  useChatStore.getState(),
  resolveAppActiveThreadId(),
)

useAppStore.subscribe((nextState) => {
  const targetThreadId = resolveThreadSessionId(
    useChatStore.getState(),
    normalizeThreadSessionId(nextState?.activeThreadId),
  )
  if (targetThreadId === lastSyncedThreadSessionId) return
  lastSyncedThreadSessionId = targetThreadId
  useChatStore.getState().setActiveThread(targetThreadId)
})

export default useChatStore
