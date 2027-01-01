import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import useAgentRunStore from '../../store/useAgentRunStore.js'
import useAppStore from '../../store/useAppStore.js'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { splitReplyQuotes } from '../../../common/chat/reply-quotes.mjs'
import { createReplyQuoteBlock } from '../chat/composer-segments.mjs'
import { startsWithSlashCommand } from '../chat/slash-command-registry.mjs'
import { agentDisplayStatus } from '../../store/agents/agent-display-status.mjs'
import {
  selectAgentAncestry,
  selectThreadSelectedAgentRoute,
} from '../../store/agents/agent-run-selectors.mjs'
import {
  mergeConversationTranscriptItems,
  mergeLatestConversationTranscriptPage,
  readCompleteConversationTranscript,
} from './agent-conversation-transcript-state.mjs'
import {
  agentConversationHasRunningTurn,
  buildAgentQueuedFollowups,
} from './agent-conversation-view-model.mjs'
import {
  TURN_MESSAGE_STATUS,
  fitsRunningTurn,
} from '../../../common/chat/turn-user-message.mjs'
import { AGENT_PLACEMENT_MAIN, AGENT_PLACEMENT_PANEL } from '../../store/agents/agent-conversation-placement-state.mjs'
import { moveAgentConversation, readCarriedConversation } from './agent-conversation-placement.mjs'
import { conversationRefreshDelay, createConversationRefreshScheduler } from './agent-conversation-refresh-gate.mjs'

const PAGE_LIMIT = 200
const EMPTY_ITEMS = []
const NO_QUOTES = Object.freeze([])

function selectionKeyOf(state, threadId) {
  const route = selectThreadSelectedAgentRoute(state, threadId)
  return route ? `${route.runId}\u0000${route.nodeId}` : ''
}

function agentRunsApi() {
  return typeof window === 'undefined' ? null : window?.addom?.agentRuns || null
}

/**
 * Owns the opened agent for the active thread: which node is selected, whether its canonical
 * transcript is loaded, and how its internal pages are hydrated. Selection survives reload through persisted
 * presentation state, so a node that no longer exists is reported as missing rather than replaced.
 * The side panel and the chat each call it with their placement; only the one showing the agent loads it.
 */
export default function useSelectedAgentConversation({ placement = AGENT_PLACEMENT_MAIN } = {}) {
  const projectId = useAppStore((state) => state.activeProjectId)
  const threadId = useAppStore((state) => state.activeThreadId)
  const selectionKey = useAgentRunStore((state) => (
    state.conversationPlacement === placement ? selectionKeyOf(state, threadId) : ''
  ))
  const [runId, nodeId] = selectionKey ? selectionKey.split('\u0000') : ['', '']

  const selectedNode = useAgentRunStore((state) => (nodeId ? state.nodesById[nodeId] || null : null))
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [actionError, setActionError] = useState('')
  const { t } = useRendererTranslation(['core'])
  const [durableConversation, setDurableConversation] = useState(null)
  const [executionPage, setExecutionPage] = useState({
    selectionKey: '', items: EMPTY_ITEMS, hasMore: false, nextCursor: null, pagingStarted: false,
  })
  const [submitting, setSubmitting] = useState(false)
  const [stopping, setStopping] = useState(false)
  const draftText = useAgentRunStore((state) => state.conversationDrafts[selectionKey] || '')
  const setDraftText = useCallback((next) => {
    useAgentRunStore.getState().setConversationDraft(selectionKey, next)
  }, [selectionKey])
  const quotes = useAgentRunStore((state) => state.conversationQuotes[selectionKey] || NO_QUOTES)
  const setQuotes = useCallback((next) => {
    useAgentRunStore.getState().setConversationQuotes(selectionKey, next)
  }, [selectionKey])
  // A message brought back for editing: its text goes over what is typed, its quotes are chips again.
  const restoreDraft = useCallback((message) => {
    const restored = splitReplyQuotes(message)
    setDraftText((current) => (current.trim() ? `${restored.text}\n${current}` : restored.text))
    if (restored.quotes.length) setQuotes((current) => [...restored.quotes.map((quote) => createReplyQuoteBlock(quote)), ...current])
  }, [setDraftText, setQuotes])
  const [optimisticSending, setOptimisticSending] = useState([])
  const [withdrawingIds, setWithdrawingIds] = useState(() => new Set())
  const refreshGenerationRef = useRef(0)
  const submitGenerationRef = useRef(0)
  const stopGenerationRef = useRef(0)
  const submittingRef = useRef(false)
  const stoppingRef = useRef(false)
  const historyHydrationRef = useRef({ selectionKey: '', promise: null })
  const selectionKeyRef = useRef(selectionKey)
  selectionKeyRef.current = selectionKey

  const activeDurableConversation = durableConversation?.nodeId === nodeId ? durableConversation : null
  const latestExecutionNodeId = useMemo(() => {
    const turns = activeDurableConversation?.turns || []
    for (let index = turns.length - 1; index >= 0; index -= 1) {
      const candidateId = String(turns[index]?.executionNodeId || '').trim()
      if (candidateId) return candidateId
    }
    return ''
  }, [activeDurableConversation])
  // The selected agent and the agents its follow-up turns ran in: only their events change this transcript.
  const conversationNodeIdsRef = useRef(new Set())
  conversationNodeIdsRef.current = useMemo(() => new Set([
    nodeId,
    ...(activeDurableConversation?.turns || []).map((turn) => String(turn?.executionNodeId || '').trim()),
  ].filter(Boolean)), [nodeId, activeDurableConversation])
  const latestNode = useAgentRunStore((state) => (latestExecutionNodeId ? state.nodesById[latestExecutionNodeId] || null : null))
  const node = latestNode || selectedNode
  const attempt = useAgentRunStore((state) => state.attemptsById[node?.attemptId] || null)
  const missing = Boolean(selectionKey) && !selectedNode

  const refreshConversation = useCallback(async ({ silent = false } = {}) => {
    const api = agentRunsApi()
    if (!api || !projectId || !threadId || !runId || !nodeId) return
    const generation = ++refreshGenerationRef.current
    if (!silent) setPending(true)
    try {
      const [projection, page] = await Promise.all([
        api.getConversation({ projectId, threadId, runId, nodeId }),
        api.getConversationTranscriptPage({ projectId, threadId, runId, nodeId, limit: PAGE_LIMIT }),
      ])
      if (generation !== refreshGenerationRef.current) return
      setDurableConversation(projection || null)
      setExecutionPage((current) => mergeLatestConversationTranscriptPage(current, page, selectionKey))
      if (historyHydrationRef.current.selectionKey !== selectionKey) {
        const promise = readCompleteConversationTranscript({
          initialPage: page,
          selectionKey,
          readPage: (cursor) => api.getConversationTranscriptPage({
            projectId, threadId, runId, nodeId, cursor, limit: PAGE_LIMIT,
          }),
        })
        historyHydrationRef.current = { selectionKey, promise }
        void promise.then((complete) => {
          if (historyHydrationRef.current.selectionKey !== selectionKey) return
          setExecutionPage((current) => (
            current.selectionKey !== selectionKey
              ? current
              : {
                  ...complete,
                  items: mergeConversationTranscriptItems(complete.items, current.items),
                }
          ))
        }).catch((cause) => {
          if (historyHydrationRef.current.selectionKey === selectionKey) {
            historyHydrationRef.current = { selectionKey: '', promise: null }
            setError(String(cause?.message || cause || 'Transcript unavailable'))
          }
        })
      }
      setError('')
    } catch (cause) {
      if (generation === refreshGenerationRef.current) {
        setError(String(cause?.message || cause || 'Conversation unavailable'))
      }
    } finally {
      if (generation === refreshGenerationRef.current) setPending(false)
    }
  }, [projectId, threadId, runId, nodeId, selectionKey])

  useEffect(() => {
    historyHydrationRef.current = { selectionKey: '', promise: null }
    submitGenerationRef.current += 1
    stopGenerationRef.current += 1
    submittingRef.current = false
    stoppingRef.current = false
    const carried = readCarriedConversation(selectionKey)
    setDurableConversation(carried?.durableConversation || null)
    setExecutionPage(carried?.executionPage || {
      selectionKey: '', items: EMPTY_ITEMS, hasMore: false, nextCursor: null, pagingStarted: false,
    })
    setError('')
    setActionError('')
    setSubmitting(false)
    setStopping(false)
    setOptimisticSending([])
    setWithdrawingIds(new Set())
  }, [selectionKey])

  useEffect(() => {
    if (!selectionKey || missing) return undefined
    const api = agentRunsApi()
    if (!api || !projectId || !threadId) return undefined
    let disposed = false
    let unsubscribe = null
    const scheduler = createConversationRefreshScheduler(() => {
      if (!disposed) void refreshConversation({ silent: true })
    })
    void refreshConversation()
    void api.subscribe({ projectId, threadId }, (event) => {
      if (disposed) return
      const delay = conversationRefreshDelay(event, conversationNodeIdsRef.current)
      if (delay != null) scheduler.request(delay)
    }).then((cleanup) => {
      if (disposed) void cleanup?.()
      else unsubscribe = cleanup
    }).catch(() => {})
    return () => {
      disposed = true
      refreshGenerationRef.current += 1
      scheduler.cancel()
      void unsubscribe?.()
    }
  }, [selectionKey, missing, projectId, threadId, refreshConversation])

  const close = useCallback(() => {
    if (!runId) return
    const store = useAgentRunStore.getState()
    store.setPresentation({
      threadId,
      runId,
      returnAnchor: { focusNodeId: nodeId, focusSurface: placement === AGENT_PLACEMENT_PANEL ? 'navigator' : 'stream' },
    })
    store.selectNavigatorNode({ threadId, runId, nodeId: '' })
  }, [placement, threadId, runId, nodeId])

  const move = useCallback((readingAnchor = null) => {
    moveAgentConversation({
      placement: placement === AGENT_PLACEMENT_PANEL ? AGENT_PLACEMENT_MAIN : AGENT_PLACEMENT_PANEL,
      selectionKey, durableConversation, executionPage, readingAnchor,
    })
  }, [durableConversation, executionPage, placement, selectionKey])

  const submitFollowup = useCallback(async (text) => {
    const api = agentRunsApi()
    if (!api || !projectId || !threadId || !runId || !nodeId || submittingRef.current) return false
    const generation = ++submitGenerationRef.current
    submittingRef.current = true
    setSubmitting(true)
    setActionError('')
    try {
      const result = await api.followup({ projectId, threadId, runId, nodeId, text })
      if (result?.supported === false) {
        throw new Error(result.message || result.reason || 'Conversation follow-up is unavailable')
      }
      if (generation === submitGenerationRef.current) {
        await refreshConversation({ silent: true })
      }
      return true
    } catch (cause) {
      if (generation === submitGenerationRef.current) {
        setActionError(String(cause?.message || cause || 'Conversation unavailable'))
      }
      return false
    } finally {
      if (generation === submitGenerationRef.current) {
        submittingRef.current = false
        setSubmitting(false)
      }
    }
  }, [projectId, threadId, runId, nodeId, refreshConversation])

  const runningTurn = useMemo(
    () => agentConversationHasRunningTurn(activeDurableConversation?.turns || []),
    [activeDurableConversation?.turns],
  )
  const activeItems = executionPage.selectionKey === selectionKey ? executionPage.items : EMPTY_ITEMS
  const durableQueuedFollowups = useMemo(
    () => buildAgentQueuedFollowups({
      turns: activeDurableConversation?.turns,
      messages: activeDurableConversation?.messages,
      mailbox: activeDurableConversation?.mailbox,
    }),
    [activeDurableConversation?.mailbox, activeDurableConversation?.messages, activeDurableConversation?.turns],
  )
  const serverTurnMessageState = activeDurableConversation?.turnMessageState || null
  const inTurnMessages = useMemo(() => {
    const serverInTurn = Array.isArray(serverTurnMessageState?.inTurn) ? serverTurnMessageState.inTurn : []
    const serverIds = new Set(serverInTurn.map((item) => item.id))
    const merged = [
      ...serverInTurn.map((item) => ({
        ...item,
        status: withdrawingIds.has(item.id) ? 'withdrawing' : (item.status || TURN_MESSAGE_STATUS.pending),
      })),
      ...optimisticSending.filter((item) => !serverIds.has(item.id)),
    ]
    return merged
  }, [optimisticSending, serverTurnMessageState?.inTurn, withdrawingIds])
  const pausedServerItems = useMemo(
    () => (Array.isArray(serverTurnMessageState?.paused?.items) ? serverTurnMessageState.paused.items : []),
    [serverTurnMessageState?.paused?.items],
  )
  const pausedServerReason = String(serverTurnMessageState?.paused?.reason || '')

  const sendMessage = useCallback(async (text, { queue = false } = {}) => {
    const trimmed = String(text || '').trim()
    if (!trimmed) return false
    // Commands belong to the main chat; sent from here one would only cost the agent a turn.
    if (startsWithSlashCommand(trimmed)) {
      setActionError(t('core:agentConversation.actions.commandsInMainChat'))
      return false
    }
    const api = agentRunsApi()
    if (!api || !projectId || !threadId || !runId || !nodeId) return false
    const shouldSteer = runningTurn && !queue && fitsRunningTurn(trimmed) && typeof api.sendTurnMessage === 'function'
    if (!shouldSteer) return submitFollowup(trimmed)
    const clientMessageId = `agent_turn_msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
    setActionError('')
    setOptimisticSending((current) => [...current, { id: clientMessageId, text: trimmed, status: 'sending' }])
    try {
      const result = await api.sendTurnMessage({ projectId, threadId, runId, nodeId, clientMessageId, text: trimmed })
      setOptimisticSending((current) => current.filter((item) => item.id !== clientMessageId))
      if (result?.status === TURN_MESSAGE_STATUS.pending || result?.status === TURN_MESSAGE_STATUS.delivered) {
        await refreshConversation({ silent: true })
        return true
      }
      return submitFollowup(trimmed)
    } catch {
      setOptimisticSending((current) => current.filter((item) => item.id !== clientMessageId))
      return submitFollowup(trimmed)
    }
  }, [nodeId, projectId, refreshConversation, runId, runningTurn, submitFollowup, t, threadId])

  const withdrawInTurn = useCallback(async (id, { edit = false } = {}) => {
    const api = agentRunsApi()
    const item = inTurnMessages.find((entry) => entry.id === id)
    if (!api || !item || typeof api.withdrawTurnMessage !== 'function') return
    setWithdrawingIds((current) => new Set([...current, id]))
    try {
      const result = await api.withdrawTurnMessage({ projectId, threadId, runId, nodeId, clientMessageId: id })
      if (result?.withdrawn && edit) restoreDraft(result.text || item.text)
      await refreshConversation({ silent: true })
    } finally {
      setWithdrawingIds((current) => {
        if (!current.has(id)) return current
        const next = new Set(current)
        next.delete(id)
        return next
      })
    }
  }, [inTurnMessages, nodeId, projectId, refreshConversation, restoreDraft, runId, threadId])

  const removeQueued = useCallback(async (id, { edit = false } = {}) => {
    const api = agentRunsApi()
    const queuedItem = [...durableQueuedFollowups, ...pausedServerItems].find((entry) => entry.id === id)
    if (!api || !queuedItem || typeof api.cancelQueuedFollowup !== 'function') return
    try {
      const result = await api.cancelQueuedFollowup({ projectId, threadId, runId, nodeId, turnId: queuedItem.turnId || queuedItem.id })
      if (result?.cancelled && edit) restoreDraft(result.text || queuedItem.text)
      await refreshConversation({ silent: true })
    } catch (cause) {
      setActionError(String(cause?.message || cause || 'Could not remove queued message'))
    }
  }, [durableQueuedFollowups, nodeId, pausedServerItems, projectId, refreshConversation, restoreDraft, runId, threadId])

  const sendQueuedNow = useCallback(async (id) => {
    const api = agentRunsApi()
    const queuedItem = [...durableQueuedFollowups, ...pausedServerItems].find((entry) => entry.id === id)
    if (!api || !queuedItem || typeof api.cancelQueuedFollowup !== 'function') return
    try {
      const result = await api.cancelQueuedFollowup({ projectId, threadId, runId, nodeId, turnId: queuedItem.turnId || queuedItem.id })
      if (result?.cancelled) {
        await refreshConversation({ silent: true })
        await sendMessage(result.text || queuedItem.text, { queue: false })
      }
    } catch (cause) {
      setActionError(String(cause?.message || cause || 'Could not send queued message'))
    }
  }, [durableQueuedFollowups, nodeId, pausedServerItems, projectId, refreshConversation, runId, sendMessage, threadId])

  const sendPausedNext = useCallback(async () => {
    const next = pausedServerItems[0]
    if (!next) return
    await sendQueuedNow(next.id)
  }, [pausedServerItems, sendQueuedNow])

  const turnMessageQueue = useMemo(() => {
    const queued = [...durableQueuedFollowups, ...pausedServerItems]
    if (queued.length === 0 && inTurnMessages.length === 0) return null
    const paused = pausedServerItems.length > 0 && durableQueuedFollowups.length === 0 && !runningTurn
    return {
      inTurn: inTurnMessages,
      queued,
      paused,
      pausedReason: paused ? (pausedServerReason || 'stopped') : '',
      isStreaming: runningTurn,
      supportsTurnMessages: true,
      actions: {
        editInTurn: (id) => { void withdrawInTurn(id, { edit: true }) },
        removeInTurn: (id) => { void withdrawInTurn(id, { edit: false }) },
        edit: (id) => { void removeQueued(id, { edit: true }) },
        remove: (id) => { void removeQueued(id, { edit: false }) },
        sendNow: (id) => { void sendQueuedNow(id) },
        sendNext: () => { void sendPausedNext() },
      },
    }
  }, [durableQueuedFollowups, inTurnMessages, pausedServerItems, pausedServerReason, removeQueued, runningTurn, sendPausedNext, sendQueuedNow, withdrawInTurn])

  const stoppableTurn = useMemo(() => (
    activeDurableConversation?.turns?.find((turn) => (
      ['queued', 'running', 'waiting'].includes(String(turn?.status || ''))
      && turn.executionRunId
      && turn.executionNodeId
    )) || null
  ), [activeDurableConversation?.turns])

  const stopActiveTurn = useCallback(async () => {
    const api = agentRunsApi()
    if (!api || !stoppableTurn || stoppingRef.current) return false
    const generation = ++stopGenerationRef.current
    stoppingRef.current = true
    setStopping(true)
    setActionError('')
    try {
      await api.control({
        projectId,
        threadId,
        runId: stoppableTurn.executionRunId,
        nodeId: stoppableTurn.executionNodeId,
        action: 'interrupt',
        reason: 'user',
      })
      if (generation === stopGenerationRef.current) {
        await refreshConversation({ silent: true })
      }
      return true
    } catch (cause) {
      if (generation === stopGenerationRef.current) {
        setActionError(String(cause?.message || cause || 'Conversation unavailable'))
      }
      return false
    } finally {
      if (generation === stopGenerationRef.current) {
        stoppingRef.current = false
        setStopping(false)
      }
    }
  }, [stoppableTurn, projectId, threadId, refreshConversation])

  const ancestry = useMemo(() => (
    selectedNode ? selectAgentAncestry(useAgentRunStore.getState(), runId, nodeId) : EMPTY_ITEMS
  ), [selectedNode, runId, nodeId])

  return {
    active: Boolean(selectionKey),
    placement,
    selectionKey,
    missing,
    projectId,
    threadId,
    runId: node?.runId || runId,
    nodeId: node?.id || nodeId,
    selectedRunId: runId,
    selectedNodeId: nodeId,
    node,
    displayStatus: agentDisplayStatus(node || {}, attempt),
    ancestry,
    durableConversation: activeDurableConversation,
    stoppableTurn,
    items: activeItems,
    pending,
    error,
    actionError,
    submitting,
    stopping,
    runningTurn,
    draftText,
    setDraftText,
    quotes,
    setQuotes,
    turnMessageQueue,
    sendMessage,
    submitFollowup,
    stopActiveTurn,
    close,
    move,
  }
}
