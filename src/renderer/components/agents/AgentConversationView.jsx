import React from 'react'
import { localModelWaitLabel } from './local-model-wait-label.mjs'
import { agentCutOffNotice } from './agent-cutoff-line.mjs'

import { buildCanonicalTurnFromEvents } from '../../../common/chat/canonical-turn-engine.mjs'
import { agentTurnDisplayStatus } from '../../store/agents/agent-display-status.mjs'
import { resolveCanonicalToolKind } from '../../store/chat/live-execution-store-activity.mjs'
import { extractToolIdentityDetail } from '../../../common/chat/tool-identity.mjs'
import useAgentRunStore from '../../store/useAgentRunStore.js'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { MemoMessageBubble } from '../chat/MessageBubble.jsx'
import { turnNotices } from '../chat/turn-notices.mjs'
import { collectPrompts } from '../chat/prompt-history.mjs'
import AgentAuthoredMessage from './AgentAuthoredMessage.jsx'
import TurnShell from '../chat/TurnShell.jsx'
import { hasVisibleMessageContent } from '../chat/message-content-visibility.mjs'
import { useChatPanelBottomAnchor } from '../chat/use-chat-panel-bottom-anchor.mjs'
import useTimelineVirtualization from '../chat/use-timeline-virtualization.jsx'
import { MenuRow, MenuSurface } from '../ui/MenuSurface.jsx'
import { AGENT_PLACEMENT_PANEL } from '../../store/agents/agent-conversation-placement-state.mjs'
import { readReadingAnchor, useRestoredReadingAnchor } from './use-agent-reading-anchor.mjs'
import ReplyQuoteLayer from '../chat/ReplyQuoteLayer.jsx'
import AgentConversationComposer from './AgentConversationComposer.jsx'
import { agentStatusDotClass } from './agent-status-tone.mjs'
import { PANE_SUBHEADER } from '../ui/pane-subheader.mjs'
import { runAgentConversationAction, listAgentConversationActions } from './agent-conversation-actions.mjs'
import useWorkspaceStore from '../../store/useWorkspaceStore.js'
import useVaultStore from '../../store/useVaultStore.js'
import UsageDetails from '../chat/TurnUsageDetails.jsx'
import { buildContextMeterUsage, providerSupportsContextMeter } from '../chat/chat-context-meter-usage.mjs'
import {
  agentConversationCanFollowup,
  agentConversationHasActiveTurn,
  agentConversationHasRunningTurn,
  buildAgentConversationTurnGroups,
  buildAgentTurnScopes,
  resolveAgentConversationRoutePresentation,
  resolveAgentDefinitionLabel,
  resolveAgentConversationSpend,
} from './agent-conversation-view-model.mjs'
import Icon from '../ui/Icon.jsx'
import ScrollTopFade from '../ui/ScrollTopFade.jsx'

function BackIcon() {
  return <Icon name="arrow-left" size={14} />
}

function MoreIcon() {
  return <Icon name="dots-three" size={14} />
}

function Breadcrumb({ ancestry, rootLabel }) {
  if (ancestry.length === 0) return null
  const trail = ancestry.length > 2 ? [{ nodeId: 'ellipsis', label: '…' }, ancestry.at(-1)] : ancestry
  return (
    <span className="flex min-w-0 items-center gap-1 text-[11px] text-text-tertiary @max-md/agent-head:hidden">
      <span className="truncate">{rootLabel}</span>
      {trail.map((entry) => <React.Fragment key={entry.nodeId}><span aria-hidden="true">›</span><span className="truncate">{entry.label}</span></React.Fragment>)}
      <span aria-hidden="true">›</span>
    </span>
  )
}

// Each header sits under another row of icons, so its buttons take that row's size and columns.
const headerButtonClass = (placement) => `inline-flex shrink-0 items-center justify-center rounded-md text-text-tertiary hover:text-text-secondary ${placement === AGENT_PLACEMENT_PANEL ? 'size-7' : 'size-6'}`

function AgentConversationOverflow({ conversation, node, hasCompletedTurn }) {
  const { t } = useRendererTranslation(['core'])
  const [open, setOpen] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState('')
  const rootRef = React.useRef(null)
  const actions = React.useMemo(() => listAgentConversationActions(node, { hasCompletedTurn }).filter((action) => action.kind !== 'message'), [node, hasCompletedTurn])
  const openThreadInChat = useWorkspaceStore((state) => state.openThreadInChat)

  React.useEffect(() => {
    if (!open) return undefined
    const close = (event) => {
      if (event.type === 'keydown' ? event.key === 'Escape' : !rootRef.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close) }
  }, [open])
  if (actions.length === 0) return null

  const invoke = async (action) => {
    const api = typeof window === 'undefined' ? null : window?.addom?.agentRuns
    if (!api || busy) return
    setBusy(true); setError('')
    try {
      const result = await runAgentConversationAction({ agentRunsApi: api, scope: {
        projectId: conversation.projectId, threadId: conversation.threadId,
        runId: conversation.runId, nodeId: conversation.nodeId,
      }, action })
      if (result?.supported === false) throw new Error(result.reason || 'Conversation promotion is unavailable')
      if (action.kind === 'promote' && result?.thread?.id) await openThreadInChat(result.thread.id)
      setOpen(false)
    } catch {
      setError(t('core:agentConversation.actions.failure', { defaultValue: 'The agent action could not be completed.' }))
    } finally { setBusy(false) }
  }
  return (
    <div ref={rootRef} className="relative flex shrink-0">
      <button type="button" aria-haspopup="menu" aria-expanded={open} disabled={busy} onClick={() => setOpen((value) => !value)} className={`${headerButtonClass(conversation.placement)} disabled:opacity-50`} aria-label={t('core:agentConversation.actions.menu', { defaultValue: 'Agent actions' })} data-ui="agent-conversation-overflow"><MoreIcon /></button>
      {open ? <MenuSurface role="menu" className="absolute right-0 top-full z-40 mt-1 w-max min-w-[8rem] max-w-[min(20rem,calc(100vw-16px))]" data-ui="agent-conversation-overflow-menu">{actions.map((action) => <MenuRow key={action.id} role="menuitem" disabled={busy} onClick={() => { void invoke(action) }}>{t(`core:agentConversation.actions.${action.id}`, { defaultValue: action.id })}</MenuRow>)}</MenuSurface> : null}
      {error ? <span className="absolute right-0 top-full z-40 mt-8 max-w-[12rem] rounded-md bg-surface-panel px-2 py-1 text-[10px] text-danger" role="alert">{error}</span> : null}
    </div>
  )
}

export function AgentConversationTurn({ group, threadId = '', parentLabel = '', parentNodeId = '', failureText = '', agentScope = null }) {
  const authoredMessages = group.messages.filter((message) => message.role === 'user')
  const assistantMessages = group.messages.filter((message) => message.role === 'assistant')
  const attempt = useAgentRunStore((state) => state.attemptsById[group.turn.executionAttemptId] || null)
  const turnStatus = agentTurnDisplayStatus(group.turn, attempt)
  const { t, locale } = useRendererTranslation(['core'])
  // A step the run linked to an agent (started, waited for, messaged, or received from) is named after it.
  const linkedNodeIds = React.useMemo(() => [...new Set(group.executionItems
    .flatMap((item) => [item?.childNodeId, item?.targetNodeId, item?.peerNodeId]).filter(Boolean).map(String))], [group.executionItems])
  const runIdForTurn = String(group.executionItems[0]?.runId || agentScope?.runId || '')
  const rootNodeId = useAgentRunStore((state) => (runIdForTurn ? String(state.runsById[runIdForTurn]?.rootNodeId || '') : ''))
  const linkedNodesInfo = useAgentRunStore((state) => JSON.stringify(linkedNodeIds
    .map((nodeId) => {
      const linked = state.nodesById[nodeId]
      const isRoot = Boolean(linked && !linked.parentNodeId && Number(linked.depth || 0) === 0)
      return [nodeId, resolveAgentDefinitionLabel(linked) || '', isRoot]
    })))
  const executionTurn = React.useMemo(() => {
    const turn = buildCanonicalTurnFromEvents(group.executionItems, { status: turnStatus })
    const linkedMeta = new Map(JSON.parse(linkedNodesInfo).map(([nodeId, label, isRoot]) => [nodeId, { label, isRoot }]))
    // The main chat is the assistant here, as over the messages it sends.
    const assistantLabel = t('core:agentConversation.assistantLabel', { defaultValue: 'Assistant' })
    const labelOf = (nodeId) => {
      const linked = linkedMeta.get(nodeId)
      return nodeId && (nodeId === rootNodeId || linked?.isRoot) ? assistantLabel : (linked?.label || '')
    }
    // Agent events carry the raw tool name; the stream labels steps by the same kinds as the chat.
    // The recorded input names what the step acted on, as the chat's step rows do.
    const sessionsById = Object.fromEntries(Object.entries(turn.sessionsById || {}).map(([id, session]) => {
      const toolKind = resolveCanonicalToolKind({ toolName: session.toolKind })
      const inputDetail = toolKind === 'agent_message_received'
        ? ''
        : (session.inputDetail || extractToolIdentityDetail({ toolInput: session.toolInput, toolKind }))
      const agentName = labelOf(String((toolKind === 'agent_message_received'
        ? session.peerNodeId
        : session.childNodeId || session.targetNodeId) || ''))
      return [id, { ...session, toolKind, inputDetail, ...(agentName ? { agentName } : {}) }]
    }))
    // The header times the turn from its first to its last event, as the chat does from the turn record.
    const times = group.executionItems.map((item) => Number(item?.createdAt || 0)).filter((value) => value > 0)
    const timing = times.length > 0 ? { createdAt: Math.min(...times), completedAt: Math.max(...times) } : {}
    // A finished turn folds its work in the chat's own words for it.
    const status = turnStatus === 'completed' ? 'done' : turn.status
    return { ...turn, status, ...timing, sessionsById, turnId: group.turn.id, ...(threadId ? { threadId } : {}), agentScope }
  }, [agentScope, group.executionItems, group.turn.id, linkedNodesInfo, rootNodeId, t, threadId, turnStatus])
  const isLiveTurn = agentConversationHasActiveTurn([group.turn])
  const finalAnswerStarted = assistantMessages.some(hasVisibleMessageContent)
  // A failed agent turn says so as the chat does: a plain sentence, the provider's text under details.
  const failed = turnStatus === 'failed' && !finalAnswerStarted && Boolean(failureText)
  // A cut-off turn says where it stopped outside the agent's own text, from the recorded attempt.
  const cutOffNotice = turnStatus === 'cut_off' ? agentCutOffNotice(attempt?.stopReason, t, {
    hasPartialResults: finalAnswerStarted,
  }) : ''
  const notices = React.useMemo(() => [
    ...(cutOffNotice ? [{ id: 'agent-cutoff-notice', tone: 'warning', text: cutOffNotice }] : []),
    ...(failed ? turnNotices({ role: 'assistant', status: 'error', failureReason: 'agent_failed', content: failureText }, { t, locale }) : []),
  ], [cutOffNotice, failed, failureText, locale, t])
  return (
    <div className="space-y-4" data-agent-turn-id={group.turn.id}>
      {authoredMessages.map((message) => <AgentAuthoredMessage key={message.id} message={message} parentLabel={parentLabel} parentNodeId={parentNodeId} />)}
      <TurnShell
        turnId={group.turn.id}
        isLiveTurn={isLiveTurn}
        executionTurn={executionTurn}
        finalAnswerStarted={finalAnswerStarted}
        notices={notices}
      >
        {assistantMessages.length > 0
          ? assistantMessages.map((message) => <MemoMessageBubble key={message.id} message={message} />)
          : null}
      </TurnShell>
    </div>
  )
}

export default function AgentConversationView({ conversation }) {
  const { t } = useRendererTranslation(['core'])
  const {
    missing, node, ancestry, items, pending, error, close,
    durableConversation, submitting, stopping, submitFollowup, sendMessage,
    stopActiveTurn, turnMessageQueue, draftText, setDraftText, quotes, setQuotes, runningTurn: hookRunningTurn,
  } = conversation
  const providers = useVaultStore((state) => state.providers)
  const inPanel = conversation.placement === AGENT_PLACEMENT_PANEL
  const backRef = React.useRef(null)
  const moveRef = React.useRef(null)
  const scrollContainerRef = React.useRef(null)
  const followingRef = React.useRef(true)
  const focusTarget = useAgentRunStore((state) => state.conversationFocus)
  React.useEffect(() => {
    if (!focusTarget) return
    const target = focusTarget === 'move' ? moveRef.current : backRef.current
    target?.focus()
    useAgentRunStore.getState().requestConversationFocus('')
  }, [focusTarget])
  const turnGroups = React.useMemo(() => buildAgentConversationTurnGroups({
    turns: durableConversation?.turns,
    messages: durableConversation?.messages,
    executionItems: items,
    threadId: conversation.threadId,
    t,
  }), [conversation.threadId, durableConversation?.messages, durableConversation?.turns, items, t])
  // The agents this agent started show under the turn that started them, as the chat's do.
  const timelineBlocks = React.useMemo(() => {
    const scopes = buildAgentTurnScopes(turnGroups, { runId: conversation.runId, nodeId: conversation.nodeId })
    return turnGroups.map((group, index) => ({ id: `agent-turn:${group.turn.id}`, group, agentScope: scopes[index] }))
  }, [conversation.nodeId, conversation.runId, turnGroups])
  const {
    renderedBlockEntries,
    timelineBlocksContainerStyle,
    wrapTimelineBlock,
    scrollHandlers,
  } = useTimelineVirtualization({ timelineBlocks, scrollContainerRef, followingRef })
  const activeTurn = agentConversationHasActiveTurn(durableConversation?.turns)
  const runningTurn = typeof hookRunningTurn === 'boolean'
    ? hookRunningTurn
    : agentConversationHasRunningTurn(durableConversation?.turns)
  const followupSupported = agentConversationCanFollowup(node, { missing })
  const canStop = Boolean(conversation.stoppableTurn) && node?.capabilitySnapshot?.childCancellation === true
  const latestTurn = durableConversation?.turns?.at(-1) || null
  const executingTurn = durableConversation?.turns?.find((turn) => ['running', 'waiting', 'queued'].includes(String(turn?.status || ''))) || null
  const rawActiveStatus = String(executingTurn?.status || latestTurn?.status || 'running')
  const displayStatus = activeTurn
    ? (rawActiveStatus === 'pending' ? 'queued' : rawActiveStatus)
    : String(conversation.displayStatus || node?.status || '')
  const composerKey = durableConversation?.conversation?.id || node?.conversationId || `${conversation.runId}:${conversation.nodeId}`
  const anchorMessages = React.useMemo(
    () => turnGroups.flatMap((group) => group.messages),
    [turnGroups],
  )
  // The user's own follow-ups, for Up and Down in the composer; briefs from the assistant or a parent agent are not theirs.
  const userPrompts = React.useMemo(
    () => collectPrompts(anchorMessages.filter((message) => message?.authorKind === 'user')),
    [anchorMessages],
  )
  const activeStreamingTurnId = activeTurn ? String(executingTurn?.id || latestTurn?.id || '') : ''
  const { showJumpToLatest, handleJumpToLatest } = useChatPanelBottomAnchor({
    activeThreadId: composerKey,
    timeline: items,
    messages: anchorMessages,
    streamingId: activeStreamingTurnId,
    timelineScrollRef: scrollContainerRef,
    followingRef,
  })
  const composerPlaceholder = runningTurn
    ? t('core:chat.composer.placeholder.streamingSendIntoTurn', { defaultValue: 'Enter adds to this turn, Tab queues' })
    : t('core:agentConversation.actions.messagePlaceholder', { defaultValue: 'Write a concise instruction…' })
  const composerSendTitle = runningTurn
    ? t('core:chat.turnMessages.sendIntoTurnEnter', { defaultValue: 'Send into this turn (Enter). Tab queues it for after the turn. Esc stops the turn.' })
    : t('core:agentConversation.actions.send', { defaultValue: 'Send' })
  useRestoredReadingAnchor({ selectionKey: conversation.selectionKey, scrollContainerRef, ready: turnGroups.length > 0 })
  const viewRef = React.useRef(null)
  const handleQuote = React.useCallback((quote) => {
    setQuotes((current) => [...current, quote])
    viewRef.current?.querySelector('[data-ui="agent-conversation-composer"] textarea')?.focus()
  }, [setQuotes])
  const messageCount = turnGroups.reduce((total, group) => total + group.messages.length, 0)
  const routePresentation = React.useMemo(() => resolveAgentConversationRoutePresentation({
    node,
    providers,
    t,
  }), [node, providers, t])
  const contextMeterUsage = React.useMemo(() => {
    const rawUsage = durableConversation?.contextUsage
    if (!rawUsage || typeof rawUsage !== 'object') return null
    const providerId = String(node?.providerId || rawUsage.providerId || '').trim().toLowerCase()
    const modelId = String(node?.modelId || rawUsage.modelId || '').trim()
    const providerRow = (Array.isArray(providers) ? providers : [])
      .find((entry) => String(entry?.id || '').trim().toLowerCase() === providerId) || null
    if (!providerSupportsContextMeter(providerRow)) return null
    const modelManifest = (Array.isArray(providerRow?.models) ? providerRow.models : [])
      .find((entry) => String(entry?.id || '').trim() === modelId) || null
    return buildContextMeterUsage(rawUsage, modelManifest, {
      selectedProviderId: providerId,
      selectedModelId: modelId,
      selectedAuthMethod: String(rawUsage.authMethod || providerRow?.authMethod || '').trim().toLowerCase(),
      threadIsEmpty: rawUsage.threadOccupancyAvailable !== true,
    })
  }, [durableConversation?.contextUsage, node?.modelId, node?.providerId, providers])
  const spend = resolveAgentConversationSpend(node)
  // What the agent used, and what it may do with files, behind the chat's own details icon.
  const accessNote = routePresentation?.fileScopeLabel || ''
  const usageDetails = spend || accessNote
    ? <UsageDetails spend={spend} note={accessNote} />
    : null
  const headerWaitLabel = node ? localModelWaitLabel(node, t) : ''
  const backLabel = inPanel
    ? t('core:agentConversation.backToAgents', { defaultValue: 'Back to agents' })
    : t('core:agentConversation.back', { defaultValue: 'Back' })
  const moveLabel = inPanel
    ? t('core:agentConversation.openFull', { defaultValue: 'Open in full view' })
    : t('core:agentConversation.openInPanel', { defaultValue: 'Show in side panel' })
  const headerStatusText = headerWaitLabel || t(`core:agentNavigator.status.${displayStatus}`, { defaultValue: displayStatus })

  return (
    <section ref={viewRef} className="absolute inset-0 z-30 flex flex-col overflow-clip bg-surface" aria-label={t('core:agentConversation.regionLabel', { defaultValue: 'Agent conversation' })} data-ui="agent-conversation" data-placement={inPanel ? 'panel' : 'main'}>
      <div className="@container/agent-head shrink-0">
      <div className={`flex ${PANE_SUBHEADER} items-center ${inPanel ? 'gap-1' : 'gap-2'} border-b border-divider pl-3 pr-2`}>
        <button ref={backRef} type="button" onClick={close} className={`inline-flex shrink-0 items-center rounded-md text-[11px] text-text-secondary hover:text-text-primary ${inPanel ? 'size-7 justify-center' : 'gap-1 px-1.5 py-1'}`} title={inPanel ? backLabel : undefined} aria-label={backLabel} data-ui="agent-conversation-back"><BackIcon />{inPanel ? null : backLabel}</button>
        <div className="flex min-w-0 flex-1 items-center gap-1.5"><Breadcrumb ancestry={ancestry} rootLabel={t('core:agentConversation.rootLabel', { defaultValue: 'Thread' })} /><span className="truncate text-xs font-medium text-text-primary" title={resolveAgentDefinitionLabel(node) || undefined}>{resolveAgentDefinitionLabel(node) || conversation.nodeId}</span></div>
        <div className="flex shrink-0 items-center">
          {node ? <span className="me-1 flex h-7 min-w-7 @max-sm/agent-head:me-0 shrink-0 items-center justify-center gap-1.5 text-[11px] text-text-tertiary" title={headerStatusText}><span aria-hidden="true" data-agent-status={displayStatus} className={agentStatusDotClass(displayStatus)} /><span className="[text-box:trim-both_cap_alphabetic] @max-sm/agent-head:sr-only">{headerStatusText}</span></span> : null}
          {conversation.move ? (
            <button ref={moveRef} type="button" onClick={() => conversation.move(followingRef.current ? null : readReadingAnchor(scrollContainerRef.current))} title={moveLabel} aria-label={moveLabel} className={headerButtonClass(conversation.placement)} data-ui="agent-conversation-move">
              <Icon name={inPanel ? 'lucide:square-arrow-out-up-left' : 'lucide:panel-right'} size={14} />
            </button>
          ) : null}
          {!missing && node ? <AgentConversationOverflow conversation={conversation} node={node} hasCompletedTurn={durableConversation?.turns?.some((turn) => turn.status === 'completed') === true} /> : null}
        </div>
      </div>
      </div>
      {followupSupported && setQuotes ? <ReplyQuoteLayer key={conversation.selectionKey} rootRef={scrollContainerRef} onQuote={handleQuote} /> : null}
      <div className="relative flex min-h-0 flex-1 flex-col">
        {/* As in the main chat: a 10px gutter on both edges plus 6px padding equals the composer's 16px. */}
        <div ref={scrollContainerRef} data-text-selection-surface="agent-conversation" data-selection-thread-id={conversation.threadId || undefined} onScroll={scrollHandlers.onScroll} onFocusCapture={scrollHandlers.onFocusCapture} onBlurCapture={scrollHandlers.onBlurCapture} className="min-h-0 flex-1 overflow-y-auto [overflow-anchor:none] [scrollbar-gutter:stable_both-edges] px-1.5 py-3 select-text" data-ui="agent-conversation-body" data-scroll-fade-root="">
          <ScrollTopFade inset="-top-3 -mx-1.5" />
          <div className="mx-auto w-full space-y-2" style={{ ...timelineBlocksContainerStyle, maxWidth: 'var(--app-chat-content-max-width)' }}>
            {/* The composer's own line names the route; without a composer it is named here. */}
            {!missing && !followupSupported && (routePresentation || usageDetails) ? (
              <div className="min-w-0 break-words pb-2 text-[11px] text-text-tertiary">
                {routePresentation ? <span data-ui="agent-conversation-route">{routePresentation.label}</span> : null}
                {usageDetails ? <div className="-my-1.5 ms-0.5 inline-block align-middle">{usageDetails}</div> : null}
              </div>
            ) : null}
            {missing ? <div className="mx-auto max-w-xl pt-10 text-center"><p className="text-xs font-medium text-text-secondary">{t('core:agentConversation.unavailableTitle', { defaultValue: 'Agent unavailable' })}</p><p className="mt-1 text-[11px] text-text-muted">{t('core:agentConversation.unavailableBody', { defaultValue: 'This agent is no longer part of the run.' })}</p></div> : null}
            {!missing && node?.taskSummary && !pending && messageCount === 0 ? <p className="mb-3 text-[11px] text-text-tertiary" data-ui="agent-conversation-task">{node.taskSummary}</p> : null}
            {!missing && renderedBlockEntries.map(({ block, blockId }) => (
              wrapTimelineBlock(blockId, blockId, <AgentConversationTurn group={block.group} threadId={conversation.threadId || ''} parentLabel={ancestry.at(-1)?.label || ''} parentNodeId={ancestry.at(-1)?.nodeId || ''}
                failureText={block.group.turn.id === latestTurn?.id && node?.status === 'failed' ? node.errorSummary || '' : ''} agentScope={block.agentScope} />)
            ))}
            {!missing && pending && messageCount === 0 ? <p className="text-[11px] text-text-muted">{t('core:agentConversation.loading', { defaultValue: 'Loading transcript…' })}</p> : null}
            {!missing && !pending && !error && messageCount === 0 ? <p className="text-[11px] text-text-muted">{t('core:agentConversation.empty', { defaultValue: 'No transcript recorded yet.' })}</p> : null}
            {error ? <p className="text-[11px] text-danger" role="status">{t('core:agentConversation.error', { defaultValue: "Could not load this agent's transcript." })}</p> : null}
            {conversation.actionError ? <p className="text-[11px] text-danger" role="status" data-ui="agent-conversation-action-error">{conversation.actionError}</p> : null}
            {!missing && !followupSupported ? <p className="mt-3 text-[11px] text-text-muted" data-ui="agent-conversation-followup-unavailable">{t('core:agentConversation.unavailableBody', { defaultValue: 'This agent conversation is read-only.' })}</p> : null}
          </div>
        </div>
        {showJumpToLatest ? (
          <div className="pointer-events-none absolute inset-x-0 bottom-3 z-10 px-4">
            <div className="mx-auto flex w-full justify-center" style={{ maxWidth: 'var(--app-chat-composer-max-width)' }}>
              <button
                type="button"
                onClick={() => handleJumpToLatest()}
                className="pointer-events-auto inline-flex h-8 w-8 items-center justify-center rounded-full border border-surface-border bg-surface-panel text-text-secondary shadow-[0_4px_12px_rgb(var(--theme-shadow-rgb)_/_0.18)] transition-colors hover:border-border-hover hover:text-text-primary"
                aria-label={t('core:commandPalette.commands.chat.jumpToLatest.title', { defaultValue: 'Jump to latest' })}
                title={t('core:commandPalette.commands.chat.jumpToLatest.title', { defaultValue: 'Jump to latest' })}
                data-ui="agent-jump-to-latest"
              >
                <Icon name="arrow-down" size={14} aria-hidden="true" />
              </button>
            </div>
          </div>
        ) : null}
      </div>
      {followupSupported ? <AgentConversationComposer key={composerKey} taskDockKey={composerKey} taskList={durableConversation?.taskList || null} taskRunning={activeTurn} contextUsage={contextMeterUsage} usageDetails={usageDetails} route={routePresentation} active={canStop} running={runningTurn} submitting={submitting} stopping={stopping} queue={turnMessageQueue || null} draftText={setDraftText ? draftText : undefined} quotes={quotes} onQuotesChange={setQuotes} prompts={userPrompts} onDraftChange={setDraftText || null} placeholder={composerPlaceholder} sendLabel={t('core:agentConversation.actions.send', { defaultValue: 'Send' })} sendTitle={composerSendTitle} sendingLabel={t('core:agentConversation.actions.sending', { defaultValue: 'Sending…' })} stopLabel={t('core:agentConversation.actions.interrupt', { defaultValue: 'Stop' })} stoppingLabel={t('core:agentConversation.actions.stopping', { defaultValue: 'Stopping…' })} onSubmit={sendMessage || submitFollowup} onStop={stopActiveTurn} /> : null}
    </section>
  )
}
