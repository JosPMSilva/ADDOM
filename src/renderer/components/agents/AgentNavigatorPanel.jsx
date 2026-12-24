import React from 'react'

import useAppStore from '../../store/useAppStore.js'
import useAgentRunStore from '../../store/useAgentRunStore.js'
import {
  DEFAULT_COMPLETED_BATCH_SIZE,
  nextNavigatorExpansion,
  selectAgentNavigatorModel,
} from '../../store/agents/agent-navigator-view-model.mjs'
import { presentationKey } from '../../store/agents/agent-run-normalizers.mjs'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { formatDurationMs } from '../../i18n/formatters.mjs'
import Icon from '../ui/Icon.jsx'
import ScrollTopFade from '../ui/ScrollTopFade.jsx'
import AgentNavigatorRow, { AGENT_NAVIGATOR_ROW_HEIGHT } from './AgentNavigatorRow.jsx'
import AgentNavigatorSection from './AgentNavigatorSection.jsx'
import { openAgentConversation } from './agent-conversation-placement.mjs'
import { localModelWaitLabel } from './local-model-wait-label.mjs'
import {
  focusAgentNavigatorIndex,
  settleAgentNavigatorFocus,
} from './agent-navigator-focus.mjs'
import { resolveNavigatorKeyCommand } from './agent-navigator-keyboard.mjs'

const AGE_TICK_MS = 15_000

function CloseIcon() {
  return (
    <Icon name="x" size={14} />
  )
}

// The same minutes-and-seconds form as the turn header ("1m 50s"), so a run near a time limit
// does not read as "1m".
function formatDuration(durationMs, locale = '') {
  if (durationMs === null || durationMs === undefined) return ''
  return formatDurationMs(durationMs, { locale, maxParts: 2, fallback: '' })
}

export default function AgentNavigatorPanel({ onClose, embeddedInCompanion = false }) {
  const { t, locale } = useRendererTranslation(['core'])
  const activeProjectId = useAppStore((state) => state.activeProjectId)
  const activeThreadId = useAppStore((state) => state.activeThreadId)
  const openSettingsTarget = useAppStore((state) => state.openSettingsTarget)
  const setPresentation = useAgentRunStore((state) => state.setPresentation)

  // Narrow slices keep the navigator off the transcript and event write paths.
  const runsById = useAgentRunStore((state) => state.runsById)
  const nodesById = useAgentRunStore((state) => state.nodesById)
  const attemptsById = useAgentRunStore((state) => state.attemptsById)
  const childIdsByParent = useAgentRunStore((state) => state.childIdsByParent)
  const runIdsByScope = useAgentRunStore((state) => state.runIdsByScope)
  const presentationByScope = useAgentRunStore((state) => state.presentationByScope)

  const [nowTick, setNowTick] = React.useState(() => Date.now())

  const model = React.useMemo(() => selectAgentNavigatorModel(
    { runsById, nodesById, attemptsById, childIdsByParent, runIdsByScope, presentationByScope },
    { projectId: activeProjectId, threadId: activeThreadId, now: nowTick },
  ), [
    runsById, nodesById, attemptsById, childIdsByParent, runIdsByScope, presentationByScope,
    activeProjectId, activeThreadId, nowTick,
  ])

  const rows = React.useMemo(() => [...model.active, ...model.done], [model.active, model.done])
  React.useEffect(() => {
    const timer = setInterval(() => setNowTick(Date.now()), model.active.length ? 1000 : AGE_TICK_MS)
    return () => clearInterval(timer)
  }, [model.active.length])
  const [focusedIndex, setFocusedIndex] = React.useState(0)
  const rowRefs = React.useRef(new Map())
  const pendingFocusIndexRef = React.useRef(null)
  const viewportRef = React.useRef(null)
  const [scroll, setScroll] = React.useState({ top: 0, height: 0 })

  React.useEffect(() => {
    if (focusedIndex > rows.length - 1) setFocusedIndex(Math.max(0, rows.length - 1))
  }, [focusedIndex, rows.length])

  const handleSelect = React.useCallback((row) => {
    if (row.selected) return
    openAgentConversation({ threadId: activeThreadId, runId: row.runId, nodeId: row.nodeId })
  }, [activeThreadId])

  const handleToggle = React.useCallback((row) => {
    const presentation = useAgentRunStore.getState()
      .presentationByScope[presentationKey(activeThreadId, row.runId)] || {}
    setPresentation({
      threadId: activeThreadId,
      runId: row.runId,
      ...nextNavigatorExpansion(presentation, row.nodeId, !row.expanded),
    })
  }, [activeThreadId, setPresentation])

  const handleKeyDown = React.useCallback((event) => {
    const command = resolveNavigatorKeyCommand(event.key, { rows, index: focusedIndex })
    if (command.type === 'none') return
    event.preventDefault()
    if (command.type === 'focus') {
      pendingFocusIndexRef.current = command.index
      setFocusedIndex(command.index)
      focusAgentNavigatorIndex({
        index: command.index,
        rowRefs: rowRefs.current,
        viewport: viewportRef.current,
        rowHeight: AGENT_NAVIGATOR_ROW_HEIGHT,
        requestFrame: (callback) => window.requestAnimationFrame(callback),
      })
      return
    }
    const row = rows[command.index]
    if (!row) return
    if (command.type === 'select') handleSelect(row)
    else handleToggle(row)
  }, [focusedIndex, handleSelect, handleToggle, rows])

  React.useLayoutEffect(() => {
    const index = pendingFocusIndexRef.current
    if (index === null) return
    if (settleAgentNavigatorFocus({ index, rowRefs: rowRefs.current })) {
      pendingFocusIndexRef.current = null
    }
  }, [focusedIndex, rows.length, scroll.top])

  const handleShowMoreCompleted = React.useCallback(() => {
    const nextSize = model.doneTotal + DEFAULT_COMPLETED_BATCH_SIZE
    for (const runId of model.runIds) {
      setPresentation({ threadId: activeThreadId, runId, completedBatchSize: nextSize })
    }
  }, [activeThreadId, model.doneTotal, model.runIds, setPresentation])

  // Stream return-focus is owned by AgentStreamReferenceGroup. Navigator handles navigator
  // surfaces immediately, and stream anchors that remain after a tick (no mounted group claimed them).
  const returnFocus = React.useMemo(() => {
    const prefix = `${activeThreadId}:`
    for (const [key, value] of Object.entries(presentationByScope)) {
      if (key.startsWith(prefix) && value?.returnAnchor?.focusNodeId) {
        return {
          nodeId: String(value.returnAnchor.focusNodeId),
          surface: String(value.returnAnchor.focusSurface || 'navigator'),
        }
      }
    }
    return null
  }, [presentationByScope, activeThreadId])

  React.useEffect(() => {
    if (!returnFocus?.nodeId) return

    const restoreNavigatorRow = () => {
      const index = rows.findIndex((row) => (
        row.nodeId === returnFocus.nodeId
        || row.memberNodeIds?.includes(returnFocus.nodeId)
      ))
      if (index >= 0) {
        setFocusedIndex(index)
        rowRefs.current.get(index)?.focus()
      }
      for (const runId of model.runIds) {
        setPresentation({ threadId: activeThreadId, runId, returnAnchor: null })
      }
    }

    if (returnFocus.surface !== 'stream') {
      restoreNavigatorRow()
      return undefined
    }

    const handle = window.setTimeout(() => {
      const scope = useAgentRunStore.getState().presentationByScope || {}
      const still = Object.entries(scope).some(([key, value]) => (
        key.startsWith(`${activeThreadId}:`)
        && String(value?.returnAnchor?.focusNodeId || '') === returnFocus.nodeId
        && String(value?.returnAnchor?.focusSurface || '') === 'stream'
      ))
      if (still) restoreNavigatorRow()
    }, 0)
    return () => window.clearTimeout(handle)
  }, [returnFocus, rows, model.runIds, activeThreadId, setPresentation])

  const attentionAnnouncement = React.useMemo(() => {
    const selected = rows.find((row) => row.selected)
    if (selected) {
      return t('core:agentNavigator.live.selected', {
        label: selected.label,
        status: t(`core:agentNavigator.status.${selected.status}`, { defaultValue: selected.status }),
        defaultValue: '{{label}} · {{status}}',
      })
    }
    const attentionRow = rows.find((row) => (
      row.hiddenAttentionStatus
      || ['approval_required', 'waiting', 'failed', 'paused'].includes(row.status)
    ))
    if (!attentionRow) return ''
    const statusKey = attentionRow.hiddenAttentionStatus || attentionRow.status
    return t('core:agentNavigator.live.attention', {
      label: attentionRow.label,
      status: t(`core:agentNavigator.status.${statusKey}`, { defaultValue: statusKey }),
      defaultValue: '{{label}} needs attention · {{status}}',
    })
  }, [rows, t])

  React.useEffect(() => {
    const element = viewportRef.current
    if (!element || !model.virtualize) return undefined
    const sync = () => setScroll({ top: element.scrollTop, height: element.clientHeight })
    sync()
    element.addEventListener('scroll', sync, { passive: true })
    return () => element.removeEventListener('scroll', sync)
  }, [model.virtualize])

  const renderRow = React.useCallback((row, index) => (
    <AgentNavigatorRow
      key={row.key}
      row={row}
      focused={index === focusedIndex}
      statusLabel={localModelWaitLabel(row, t) || t(`core:agentNavigator.status.${row.status}`, { defaultValue: row.status })}
      durationLabel={formatDuration(row.durationMs, locale)}
      hiddenLabel={t('core:agentNavigator.hidden', {
        count: row.hiddenDescendantCount,
        defaultValue: '+{{count}}',
      })}
      hiddenAttentionLabel={row.hiddenAttentionStatus
        ? t(`core:agentNavigator.status.${row.hiddenAttentionStatus}`, {
          defaultValue: row.hiddenAttentionStatus,
        })
        : ''}
      disclosureLabel={row.expanded
        ? t('core:agentNavigator.collapse', { defaultValue: 'Collapse' })
        : t('core:agentNavigator.expand', { defaultValue: 'Expand' })}
      partialVisibilityLabel={t('core:agentNavigator.partialVisibility', {
        defaultValue: 'provider-managed, partial visibility',
      })}
      onSelect={handleSelect}
      onToggle={handleToggle}
      registerRef={(node) => {
        if (node) rowRefs.current.set(index, node)
        else rowRefs.current.delete(index)
      }}
    />
  ), [focusedIndex, handleSelect, handleToggle, locale, t])

  return (
    <aside
      className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-surface"
      data-ui="agent-navigator-panel"
    >
      <div className="sr-only" aria-live="polite" data-ui="agent-navigator-live">
        {attentionAnnouncement}
      </div>
      {!embeddedInCompanion ? (
        <div
          className="flex min-h-panel-header shrink-0 items-center justify-between border-b border-divider px-3"
          data-ui="agent-navigator-header"
          data-surface-region="header"
        >
          <span className="font-display text-xs font-semibold text-text-primary">
            {t('core:agentNavigator.title', { defaultValue: 'Agents' })}
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => openSettingsTarget({ categoryId: 'agents', sectionId: 'moa-agents' })}
              title={t('core:agentNavigator.settings', { defaultValue: 'Agent settings' })}
              aria-label={t('core:agentNavigator.settings', { defaultValue: 'Agent settings' })}
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-text-tertiary transition-colors hover:bg-surface-panel hover:text-text-primary"
            >
              <Icon name="gear" size={14} />
            </button>
            <button
              type="button"
              onClick={onClose}
              title={t('core:agentNavigator.close', { defaultValue: 'Close agents' })}
              aria-label={t('core:agentNavigator.close', { defaultValue: 'Close agents' })}
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-text-tertiary transition-colors hover:bg-surface-panel hover:text-text-primary"
            >
              <CloseIcon />
            </button>
          </div>
        </div>
      ) : null}

      <div
        ref={viewportRef}
        className="min-h-0 flex-1 overflow-y-auto px-1 pb-3"
        data-ui="agent-navigator-viewport" data-scroll-fade-root=""
      >
        <ScrollTopFade inset="top-0 -mx-1" />
        {model.isEmpty ? (
          <p className="px-2 pt-6 text-center text-[11px] text-text-muted">
            {t('core:agentNavigator.emptyThread', { defaultValue: 'No agents in this thread.' })}
          </p>
        ) : (
          <div
            role="tree"
            aria-label={t('core:agentNavigator.title', { defaultValue: 'Agents' })}
            onKeyDown={handleKeyDown}
          >
            {/* With finished agents listed, an empty Active section only repeats that nothing runs. */}
            {model.active.length > 0 || model.doneTotal === 0 ? (
              <AgentNavigatorSection
                label={t('core:agentNavigator.sectionActive', { defaultValue: 'Active' })}
                rows={model.active}
                indexOffset={0}
                virtualize={model.virtualize}
                scrollTop={scroll.top}
                viewportHeight={scroll.height}
                renderRow={renderRow}
                emptyMessage={t('core:agentNavigator.emptyActive', { defaultValue: 'No active agents' })}
              />
            ) : null}

            {model.doneTotal > 0 ? (
              <AgentNavigatorSection
                label={t('core:agentNavigator.sectionFinished', {
                  count: model.doneAgentCount,
                  defaultValue: 'Finished · {{count}}',
                })}
                rows={model.done}
                indexOffset={model.active.length}
                virtualize={model.virtualize}
                scrollTop={scroll.top}
                viewportHeight={scroll.height}
                renderRow={renderRow}
                emptyMessage=""
              />
            ) : null}

            {model.doneHidden > 0 ? (
              <button
                type="button"
                onClick={handleShowMoreCompleted}
                className="mx-2 mt-1 rounded-md px-1 py-1 text-left text-[11px] text-text-tertiary transition-colors hover:text-text-secondary"
              >
                {t('core:agentNavigator.showMore', {
                  count: model.doneHidden,
                  defaultValue: 'Show {{count}} more',
                })}
              </button>
            ) : null}
          </div>
        )}
      </div>
    </aside>
  )
}
