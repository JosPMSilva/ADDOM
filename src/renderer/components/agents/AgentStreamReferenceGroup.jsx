import React from 'react'
import ExecutionStatusMark, { ExecutionRowCaret } from '../chat/ExecutionStatusMark.jsx'

import useAgentRunStore from '../../store/useAgentRunStore.js'
import useAppStore from '../../store/useAppStore.js'
import {
  allReferencesTerminal,
  highestAttentionStatus,
} from '../../store/agents/agent-stream-references.mjs'
import { presentationKey } from '../../store/agents/agent-run-normalizers.mjs'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { agentStatusDotClass } from './agent-status-tone.mjs'
import { localModelWaitLabel } from './local-model-wait-label.mjs'
import { plainAgentPreview } from './plain-agent-preview.mjs'
import { agentCutOffLine } from './agent-cutoff-line.mjs'
import { planStreamReturnFocus } from './agent-stream-return-focus.mjs'
import useVaultStore from '../../store/useVaultStore.js'
import { openAgentConversation } from './agent-conversation-placement.mjs'
import { resolveAgentConversationRoutePresentation } from './agent-conversation-view-model.mjs'
import AgentDelegationNotice from './AgentDelegationNotice.jsx'
import { selectDelegationNotice } from './agent-delegation-notice.mjs'
import { AGENT_DELEGATION_SETTINGS_TARGET } from '../settings/settings-reveal.mjs'

const EMPTY_REFERENCES = Object.freeze([])

function ReferenceRow({ reference, statusLabel, openLabel, onOpen, buttonRef }) {
  const { t } = useRendererTranslation(['core'])
  const providers = useVaultStore((state) => state.providers)
  const route = resolveAgentConversationRoutePresentation({ node: reference, providers, t })
  // Same plain text as the Agents panel row: Markdown marks are flattened, never shown.
  const summary = React.useMemo(() => agentCutOffLine(reference.cutOffReason, t)
    || plainAgentPreview(reference.preview || reference.task),
  [reference.cutOffReason, reference.preview, reference.task, t])
  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={() => onOpen(reference)}
      className="group flex min-h-7 w-full flex-col justify-center rounded-sm px-2 py-1 text-left outline-none transition-colors hover:bg-surface-panel/35"
      data-ui="agent-stream-reference"
      data-agent-node={reference.nodeId}
      aria-label={[reference.label, route?.label, statusLabel].filter(Boolean).join(', ')}
    >
      {/* The role leads; its route and task sit below it, aligned with the role's first letter. */}
      <span className="flex w-full min-w-0 items-center gap-2">
        <span
          aria-hidden="true"
          data-agent-status={reference.status}
          className={agentStatusDotClass(reference.status)}
        />
        <span className="chat-typo-exec-row-label min-w-0 flex-1 truncate font-medium text-text-secondary">
          {reference.label}
        </span>
        <span className="shrink-0 text-[10px] text-text-tertiary opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
          {openLabel}
        </span>
      </span>
      <span className="chat-typo-exec-row-label block w-full min-w-0 pl-3.5 text-text-tertiary" data-ui="agent-stream-reference-detail">
        {route ? <span className="block truncate" title={route.label} data-ui="agent-stream-reference-route">{route.label}</span> : null}
        {/* The status is a word, as in the Agents panel, not only the dot's colour. */}
        <span className="flex min-w-0 items-baseline gap-1.5">
          <span data-ui="agent-stream-reference-status" className="shrink-0 font-medium text-text-secondary">{statusLabel}</span>
          {/* The helpers this agent started, so the turn shows who did the work. */}
          {reference.descendantAgents > 0 ? (
            <span data-ui="agent-stream-reference-subagents" className="shrink-0">
              <span aria-hidden="true">· </span>{t('core:executionStream.clusters.subagents', {
                count: reference.descendantAgents,
                defaultValue: `${reference.descendantAgents} subagent${reference.descendantAgents === 1 ? '' : 's'}`,
              })}
            </span>
          ) : null}
          {summary
            ? <span className="block min-w-0 flex-1 truncate" title={summary}>{summary}</span>
            : null}
        </span>
      </span>
    </button>
  )
}

/**
 * Direct children of this turn, shown where the delegation happened. The group collapses on its own
 * once every child has settled, but an explicit choice is never overridden by later updates.
 */
export default function AgentStreamReferenceGroup({ item }) {
  const { t } = useRendererTranslation(['core'])
  const providers = useVaultStore((state) => state.providers)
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
  const notice = React.useMemo(() => (settled ? null : selectDelegationNotice(runsById, runId)), [runsById, runId, settled])
  const preference = presentation?.streamGroupCollapsePreference
  const hasUserPreference = Boolean(
    groupId
    && preference
    && typeof preference === 'object'
    && Object.prototype.hasOwnProperty.call(preference, groupId),
  )
  const collapsed = hasUserPreference ? preference[groupId] === true : settled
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
  const openLabel = t('core:agentStream.open', { defaultValue: 'Open' })
  const routeLabel = [...new Set(references.map((reference) => (
    resolveAgentConversationRoutePresentation({ node: reference, providers, t })?.label
  )).filter(Boolean))].join('; ')
  // Closed, the group still says who it holds, then on which route.
  const nameLabel = references.map((reference) => reference.label).filter(Boolean).join(', ')
  // Closed, it also keeps the helpers they started, as each row does open.
  const descendantTotal = references.reduce((total, reference) => total + (Number(reference.descendantAgents) > 0 ? Math.trunc(reference.descendantAgents) : 0), 0)
  // The same outcome mark as the other step groups once every agent settled; a cut-off
  // or waiting agent already says so in words.
  const statusMark = !settled ? ''
    : references.some((reference) => reference.status === 'failed') ? '×'
      : references.some((reference) => reference.status === 'cancelled') ? '–'
        : attention ? '' : '✓'

  return (
    <div data-ui="agent-stream-group" data-collapsed={collapsed ? 'true' : 'false'}>
      <button
        type="button"
        className="group flex min-h-7 w-full items-center rounded-sm px-2 py-0.5 text-left outline-none transition-colors hover:bg-surface-panel/35"
        aria-expanded={!collapsed}
        aria-controls={panelId}
        onClick={() => persistCollapsed(!collapsed)}
      >
        <span className="flex min-w-0 flex-1 items-center justify-between gap-3">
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
            {collapsed && routeLabel ? (
              <span className="ml-1 text-text-subtle" title={routeLabel} data-ui="agent-stream-group-route">{routeLabel}</span>
            ) : null}
            {' '}
            {collapsed && attention ? (
              <span className="ml-1 text-warning">
                {t(`core:agentNavigator.status.${attention}`, { defaultValue: attention })}
              </span>
            ) : null}
          </span>
          {/* Same caret as the other expandable rows in the turn: right while closed, down while open, on hover. */}
          <span className="flex shrink-0 items-center gap-1">
            <ExecutionRowCaret open={!collapsed} className="text-text-tertiary opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
            <ExecutionStatusMark mark={statusMark} aria-hidden="true" data-ui="agent-stream-group-mark" />
          </span>
        </span>
      </button>
      <div
        id={panelId}
        className={collapsed ? 'hidden' : 'space-y-0.5 pb-1'}
        hidden={collapsed}
      >
        {notice ? (
          <div className="px-2 pb-0.5">
            <AgentDelegationNotice policy={notice.policy} consumedExtraAgents={notice.consumedExtraAgents}
              onChange={() => useAppStore.getState().openSettingsTarget(AGENT_DELEGATION_SETTINGS_TARGET)} />
          </div>
        ) : null}
        {references.map((reference) => (
          <ReferenceRow
            key={reference.key}
            reference={reference}
            statusLabel={localModelWaitLabel(reference, t) || t(`core:agentNavigator.status.${reference.status}`, {
              defaultValue: reference.status,
            })}
            openLabel={openLabel}
            onOpen={handleOpen}
            buttonRef={(node) => {
              if (node) refButtons.current.set(reference.nodeId, node)
              else refButtons.current.delete(reference.nodeId)
            }}
          />
        ))}
      </div>
    </div>
  )
}
