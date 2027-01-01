import React from 'react'
import { ExecutionRowCaret } from '../chat/ExecutionStatusMark.jsx'
import { ExecutionRowMeta, RUNNING_ROW_TEXT } from '../chat/ExecutionToolRowLabel.jsx'

import useAgentRunStore from '../../store/useAgentRunStore.js'
import useAppStore from '../../store/useAppStore.js'
import {
  allReferencesTerminal,
  highestAttentionStatus,
} from '../../store/agents/agent-stream-references.mjs'
import { presentationKey } from '../../store/agents/agent-run-normalizers.mjs'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { isAgentRowMoving } from './agent-row-state.mjs'
import { localModelWaitLabel } from './local-model-wait-label.mjs'
import { plainAgentPreview } from './plain-agent-preview.mjs'
import { agentCutOffLine } from './agent-cutoff-line.mjs'
import { planStreamReturnFocus } from './agent-stream-return-focus.mjs'
import useVaultStore from '../../store/useVaultStore.js'
import { openAgentConversation } from './agent-conversation-placement.mjs'
import { resolveAgentConversationRoutePresentation } from './agent-conversation-view-model.mjs'
import { RowHeading } from '../chat/LiveTurnTail.jsx'
import AgentDelegationNotice from './AgentDelegationNotice.jsx'
import { delegationNoticeFacts, selectDelegationNotice } from './agent-delegation-notice.mjs'
import { AGENT_DELEGATION_SETTINGS_TARGET } from '../settings/settings-reveal.mjs'

const EMPTY_REFERENCES = Object.freeze([])

const ATTENTION_STATUSES = new Set(['approval_required', 'waiting', 'paused'])

// One line per agent: its name, then what it is doing while it works and how it ended after that. Its
// model, effort and words are in its own chat, which the row opens.
function ReferenceRow({ reference, onOpen, buttonRef }) {
  const { t } = useRendererTranslation(['core'])
  const providers = useVaultStore((state) => state.providers)
  const route = resolveAgentConversationRoutePresentation({ node: reference, providers, t })
  const { status } = reference
  const moving = isAgentRowMoving(reference)
  const statusLabel = localModelWaitLabel(reference, t) || (status === 'completed'
    ? t('core:agentStream.done', { defaultValue: 'Done' })
    : t(`core:agentNavigator.status.${status}`, { defaultValue: status }))
  const task = React.useMemo(() => plainAgentPreview(reference.task), [reference.task])
  const preview = React.useMemo(() => plainAgentPreview(reference.preview), [reference.preview])
  // An agent whose own helper needs an answer says so, though it is itself still running.
  const attention = ATTENTION_STATUSES.has(status) ? status : moving && reference.attentionStatus === 'approval_required' ? reference.attentionStatus : ''
  const line = attention && attention !== status
    ? t(`core:agentNavigator.status.${attention}`, { defaultValue: attention })
    : moving
      ? (status === 'running' && task !== reference.label && task) || statusLabel
      : agentCutOffLine(reference.cutOffReason, t) || (status === 'failed' && preview ? `${statusLabel}: ${preview}` : statusLabel)
  const rolls = moving && !attention
  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={() => onOpen(reference)}
      className="group flex min-h-7 w-full items-center gap-1.5 rounded-sm px-2 py-0.5 text-left outline-none transition-colors hover:bg-surface-panel/35"
      data-ui="agent-stream-reference"
      data-agent-node={reference.nodeId}
      data-agent-status={status}
      title={[preview || task, route?.label].filter(Boolean).join('\n') || undefined}
      aria-label={[reference.label, route?.label, line, line === statusLabel ? '' : statusLabel].filter(Boolean).join(', ')}
    >
      <span className="chat-typo-exec-row-label flex min-w-0 items-baseline">
        <span className="max-w-[24rem] shrink-0 truncate font-medium text-text-secondary">{reference.label}</span>
        <span className="chat-typo-exec-row-meta-sep text-text-tertiary" aria-hidden="true">·</span>
        <span
          data-ui="agent-stream-reference-line"
          className={`min-w-0 truncate ${rolls ? RUNNING_ROW_TEXT : attention ? 'text-warning' : 'text-text-tertiary'}`}
        >
          {line}
        </span>
        {/* The helpers this agent started, so the turn shows who did the work. */}
        {reference.descendantAgents > 0 ? (
          <ExecutionRowMeta data-ui="agent-stream-reference-subagents">
            {t('core:executionStream.clusters.subagents', {
              count: reference.descendantAgents,
              defaultValue: `${reference.descendantAgents} subagent${reference.descendantAgents === 1 ? '' : 's'}`,
            })}
          </ExecutionRowMeta>
        ) : null}
      </span>
      <ExecutionRowCaret />
    </button>
  )
}

/**
 * Direct children of this turn, shown where the delegation happened. One agent is its own row; several
 * share a line that names them and collapses once they all settled, unless the user chose otherwise.
 */
export default function AgentStreamReferenceGroup({ item }) {
  const { t } = useRendererTranslation(['core'])
  const references = Array.isArray(item?.references) ? item.references : EMPTY_REFERENCES
  const settled = allReferencesTerminal(references)
  const attention = highestAttentionStatus(references)
  const groupId = String(item?.id || '')
  const runId = String(references[0]?.runId || '')
  const activeThreadId = useAppStore((state) => state.activeThreadId)
  const setPresentation = useAgentRunStore((state) => state.setPresentation)
  const presentation = useAgentRunStore((state) => (
    runId ? state.presentationByScope[presentationKey(activeThreadId, runId)] || null : null
  ))
  const runsById = useAgentRunStore((state) => state.runsById)
  const notice = React.useMemo(() => {
    const grant = settled ? null : selectDelegationNotice(runsById, runId)
    return grant && delegationNoticeFacts(grant)?.limited ? grant : null
  }, [runsById, runId, settled])
  const preference = presentation?.streamGroupCollapsePreference
  const hasUserPreference = Boolean(
    groupId
    && preference
    && typeof preference === 'object'
    && Object.prototype.hasOwnProperty.call(preference, groupId),
  )
  const several = references.length > 1
  const collapsed = several && (hasUserPreference ? preference[groupId] === true : settled)
  const refButtons = React.useRef(new Map())

  const handleOpen = React.useCallback((reference) => {
    openAgentConversation({
      threadId: activeThreadId,
      runId: reference.runId,
      nodeId: reference.nodeId,
    })
  }, [activeThreadId])

  const persistCollapsed = React.useCallback((nextCollapsed) => {
    if (!runId || !groupId) return
    setPresentation({
      threadId: activeThreadId,
      runId,
      streamGroupCollapsePreference: { [groupId]: nextCollapsed === true },
    })
  }, [activeThreadId, groupId, runId, setPresentation])

  // Back from a child expands this group first; focus runs only after the panel is visible.
  React.useEffect(() => {
    const anchor = presentation?.returnAnchor
    const focusNodeId = String(anchor?.focusNodeId || '')
    const action = planStreamReturnFocus({
      focusNodeId,
      focusSurface: anchor?.focusSurface,
      collapsed,
      referencesContainFocus: references.some((reference) => reference.nodeId === focusNodeId),
    })
    if (!action) return
    if (action.type === 'expand') {
      persistCollapsed(false)
      return
    }
    const button = refButtons.current.get(action.focusNodeId)
    if (button && typeof button.focus === 'function') {
      button.focus()
      setPresentation({ threadId: activeThreadId, runId, returnAnchor: null })
    }
  }, [
    presentation?.returnAnchor,
    references,
    collapsed,
    persistCollapsed,
    activeThreadId,
    runId,
    setPresentation,
  ])

  if (references.length === 0) return null

  const panelId = `agents-group-${String(item.id).replace(/[^a-z0-9_-]/gi, '-')}`
  const title = t('core:agentStream.title', {
    count: references.length,
    defaultValue: 'Agents · {{count}}',
  })
  // Closed, it also keeps the helpers they started, as each row does open.
  const descendantTotal = references.reduce((total, reference) => total + (Number(reference.descendantAgents) > 0 ? Math.trunc(reference.descendantAgents) : 0), 0)
  // Closed, a settled group says in words what did not go well; a cut-off or waiting agent has its own.
  const outcome = attention || (settled
    ? ['failed', 'cancelled'].find((status) => references.some((reference) => reference.status === status)) || ''
    : '')
  const statusName = (status) => t(`core:agentNavigator.status.${status}`, { defaultValue: status })
  // Closed, the group still says who it holds, and which of them ended that way when not all did.
  const named = references.filter((reference) => reference.label)
  const mixed = Boolean(outcome) && new Set(named.map((reference) => reference.status === outcome)).size > 1
  const nameLabel = named.map((reference) => (
    mixed && reference.status === outcome ? `${reference.label} (${statusName(outcome)})` : reference.label
  )).join(', ')

  return (
    <div data-ui="agent-stream-group" data-collapsed={collapsed ? 'true' : 'false'}>
      {several ? <RowHeading><button
        type="button"
        className="group flex min-h-7 w-full items-center rounded-sm px-2 py-0.5 text-left outline-none transition-colors hover:bg-surface-panel/35"
        aria-expanded={!collapsed}
        aria-controls={panelId}
        onClick={() => persistCollapsed(!collapsed)}
      >
        <span className="flex min-w-0 flex-1 items-center gap-1.5">
          <span className="chat-typo-exec-row-label chat-typo-exec-row-verb min-w-0 truncate text-text-tertiary">
            {title}
            {' '}
            {collapsed && nameLabel ? (
              <span className="ml-1 text-text-secondary" title={nameLabel} data-ui="agent-stream-group-names">{nameLabel}</span>
            ) : null}
            {' '}
            {collapsed && descendantTotal > 0 ? (
              <span className="ml-1 text-text-secondary" data-ui="agent-stream-group-subagents">
                {t('core:executionStream.clusters.subagents', {
                  count: descendantTotal,
                  defaultValue: `${descendantTotal} subagent${descendantTotal === 1 ? '' : 's'}`,
                })}
              </span>
            ) : null}
            {' '}
            {collapsed && outcome && !mixed ? (
              <span className={`ml-1 ${attention ? 'text-warning' : 'text-text-secondary'}`} data-ui="agent-stream-group-outcome">
                {statusName(outcome)}
              </span>
            ) : null}
          </span>
          <ExecutionRowCaret open={!collapsed} />
        </span>
      </button></RowHeading> : null}
      <div
        id={panelId}
        className={collapsed ? 'hidden' : several ? 'ml-3 border-l border-divider pl-1' : undefined}
        hidden={collapsed}
      >
        {notice ? (
          <div className="px-2 pb-0.5">
            <AgentDelegationNotice policy={notice.policy} consumedExtraAgents={notice.consumedExtraAgents}
              onChange={() => useAppStore.getState().openSettingsTarget(AGENT_DELEGATION_SETTINGS_TARGET)} />
          </div>
        ) : null}
        {references.map((reference) => {
          const row = <ReferenceRow
            key={reference.key}
            reference={reference}
            onOpen={handleOpen}
            buttonRef={(node) => {
              if (node) refButtons.current.set(reference.nodeId, node)
              else refButtons.current.delete(reference.nodeId)
            }}
          />
          return several ? row : <RowHeading key={reference.key}>{row}</RowHeading>
        })}
      </div>
    </div>
  )
}
