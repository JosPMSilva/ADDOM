import React from 'react'
import { useShallow } from 'zustand/react/shallow'
import useAppStore from '../../store/useAppStore.js'
import useAgentRunStore from '../../store/useAgentRunStore.js'
import { selectAgentCompanionStatus } from '../../store/agents/agent-run-selectors.mjs'
import { CHAT_COMPANION_AGENTS, formatAgentCompanionLabel, shouldShowAgentCompanionTrigger } from './chat-companion-state.mjs'
import Icon from '../ui/Icon.jsx'
import ContextMeter from './ContextMeter.jsx'
import { ProviderModelSelector } from './ChatHeaderControls.jsx'
import ComposerModeMenu from './ComposerModeMenu.jsx'
import useMenuInlineFit from './use-menu-inline-fit.js'
import { RAIL_LABEL_TEXT } from './rail-label-text.mjs'
import { FastProcessingMark, ProcessingModeMenuRow } from './ChatProcessingModeControl.jsx'
import { useProcessingModeState } from './use-processing-mode-state.mjs'
import { POPUP_LISTBOX, usePopupKeyboard } from '../ui/popup-keyboard.mjs'
import { providerSupportsContextMeter } from './chat-context-meter-usage.mjs'
import { formatEffortLabel } from './chat-composer-control-rail-labels.mjs'

/**
 * The line under the composer box: how the next turn runs (mode, provider and model, effort) on
 * the left; agent status and the context meter on the right, the meter under Send.
 * Its side insets match the box's border and padding (11px), so the mode's icon sits under the
 * add button and the meter's 32px column under the send button.
 */
export default function ChatComposerControlRailView({
  activeThreadId,
  activeThreadIsEmpty,
  activeThreadContextFallbackMode,
  agentMenuOpen,
  agentQuickActionsEnabled,
  anthropicThinkingMenuContent,
  contextUsage,
  effectiveEffort,
  effortControlEnabled,
  effortMenuOpen,
  effortOptions,
  effortRef,
  handleReasoningEffortChange,
  hasConversation,
  isStreaming,
  stopHint = '',
  stopHintVisible = false,
  loaded,
  modelCatalogVisibility,
  hideModelsWithoutTools = false,
  onAgentMenuOpenChange,
  onComplianceNotice,
  onModelChange,
  onProviderChange,
  providers,
  selectedProviderRow,
  reasoningEffortButtonAriaLabel,
  reasoningEffortButtonTitle,
  reasoningEffortLabel,
  reasoningEffortOptionsAriaLabel,
  refreshing,
  selectedModel,
  selectedProvider,
  setEffortMenuOpen,
  home = false,
  showContextMeter = true,
  t,
}) {
  const effortMenuRef = React.useRef(null)
  const effortMenuFit = useMenuInlineFit(effortMenuOpen, effortMenuRef)
  const effortTriggerRef = React.useRef(null)
  const effortKeyboard = usePopupKeyboard({
    open: effortMenuOpen && effortControlEnabled,
    kind: POPUP_LISTBOX,
    popupRef: effortMenuRef,
    triggerRef: effortTriggerRef,
    onClose: (returnFocus) => {
      setEffortMenuOpen(false)
      if (returnFocus) effortTriggerRef.current?.focus?.()
    },
  })
  const processingMode = useProcessingModeState({ provider: selectedProviderRow, modelId: selectedModel, activeThreadId })
  const executeOnly = selectedProviderRow?.capabilities?.requiresExecuteMode === true
  // The provider's reasoning effort, last in the provider and model pill: "Effort High".
  const reasoningControls = effortControlEnabled ? (
    <div ref={effortRef} className="relative flex shrink-0 items-center">
      <span aria-hidden="true" className="mx-1 h-3 w-px bg-text-muted/35 @max-md:hidden" />
      <button
        ref={effortTriggerRef}
        type="button"
        onClick={() => setEffortMenuOpen((prev) => !prev)}
        className={[
          'relative inline-flex h-7 max-w-[10rem] items-center rounded-lg px-1.5 @max-md:max-w-[5rem] text-[11.5px] transition-colors',
          effortMenuOpen
            ? 'bg-surface-border/40 text-text-primary'
            : 'text-text-secondary hover:bg-surface-border/30 hover:text-text-primary',
        ].join(' ')}
        title={reasoningEffortButtonTitle}
        aria-haspopup="listbox"
        aria-expanded={effortMenuOpen}
        aria-label={reasoningEffortButtonAriaLabel}
        data-ui="chat-composer-reasoning-effort"
      >
        <span className={`truncate ${RAIL_LABEL_TEXT}`}>
          <span className="text-text-tertiary @max-md:hidden">{t('core:chat.controlRail.reasoningEffort.chipLabel', { defaultValue: 'Effort' })} </span>
          {effectiveEffort === 'provider_default'
            ? t('core:chat.controlRail.reasoningEffort.chipDefault', { defaultValue: 'Default' })
            : reasoningEffortLabel}
        </span>
      </button>

      {effortMenuOpen && (
        <div ref={effortMenuRef} style={effortMenuFit} className="absolute left-0 bottom-[calc(100%+6px)] z-[70] w-max min-w-[min(8rem,var(--menu-inline-available,100vw))] max-w-[min(14rem,88vw,var(--menu-inline-available,100vw))] rounded-lg border border-surface-border bg-surface-panel p-1 shadow-[0_14px_32px_rgb(var(--theme-shadow-rgb)_/_0.28)]" {...effortKeyboard}>
          <div
            className="max-h-56 overflow-y-auto pr-0.5"
            role="listbox"
            aria-label={reasoningEffortOptionsAriaLabel}
          >
            {effortOptions.map((value) => {
              const selected = value === effectiveEffort
              const label = formatEffortLabel(value, t)
              return (
                <button
                  key={value}
                  type="button"
                  tabIndex={-1}
                  onClick={() => {
                    effortTriggerRef.current?.focus?.()
                    handleReasoningEffortChange({ target: { value } })
                    setEffortMenuOpen(false)
                  }}
                  className={[
                    'block min-h-7 w-full rounded-md border px-2 py-1 text-left text-[11px] transition-colors',
                    selected
                      ? 'border-transparent bg-surface-panel-alt text-text-primary font-medium'
                      : 'border-transparent text-text-subtle hover:bg-surface-panel hover:text-text-primary',
                  ].join(' ')}
                  role="option"
                  aria-selected={selected}
                  title={label}
                >
                  <span className="block truncate">{label}</span>
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  ) : null
  const contextMeter = showContextMeter && providerSupportsContextMeter(selectedProviderRow) ? (
    <div className="flex w-8 shrink-0 justify-center" data-ui="chat-composer-status-meter">
      <ContextMeter
        usage={contextUsage}
        activeThreadIsEmpty={activeThreadIsEmpty}
        activeThreadContextFallbackMode={activeThreadContextFallbackMode}
        compact
      />
    </div>
  ) : null

  return (
    // One row at every width: below 28rem the mode shows its icon only and effort its value only
    // (container queries on this line), and the model name truncates.
    <div className="@container w-full min-w-0" data-ui="chat-composer-status-line">
      <div className="flex w-full min-w-0 items-center gap-x-1 pl-[13px] pr-[11px] pt-1">
      <div
        role="group"
        aria-label={t('core:chat.controlRail.runSettings', { defaultValue: 'Run settings' })}
        className="flex min-w-0 flex-1 items-center gap-x-1"
      >
        <ComposerModeMenu executeOnly={executeOnly} disabled={isStreaming} home={home} t={t} />
        <ProviderModelSelector
          providers={providers}
          loaded={loaded}
          refreshing={refreshing}
          selectedProvider={selectedProvider}
          selectedModel={selectedModel}
          modelCatalogVisibility={modelCatalogVisibility}
          activeThreadId={activeThreadId}
          hasConversation={hasConversation}
          onComplianceNotice={onComplianceNotice}
          onChangeProvider={onProviderChange}
          onChangeModel={onModelChange}
          showRefreshButton={false}
          showModelSourceBadge={false}
          allowWrap={false}
          modelMenuTopContent={processingMode || anthropicThinkingMenuContent ? (
            <>
              <ProcessingModeMenuRow state={processingMode} disabled={isStreaming} />
              {anthropicThinkingMenuContent}
            </>
          ) : null}
          modelTriggerMark={processingMode?.fast ? <FastProcessingMark /> : null}
          modelTriggerMarkLabel={processingMode?.fast ? processingMode.fastLabel : ''}
          hideModelsWithoutTools={hideModelsWithoutTools}
          trailingContent={reasoningControls}
        />
      </div>

      {/* An empty message box shows the hint itself; it is still announced from here. */}
      <p role="status" className={stopHintVisible && stopHint ? 'shrink-0 px-1 text-[11.5px] text-text-secondary' : 'sr-only'} data-ui="chat-composer-stop-hint">{stopHint}</p>
      <div className="flex shrink-0 items-center gap-0.5" data-ui="chat-composer-status-actions">
        {agentQuickActionsEnabled && (
          <ComposerAgentControl
            threadId={activeThreadId}
            menuOpen={agentMenuOpen}
            onMenuOpenChange={onAgentMenuOpenChange}
            isStreaming={isStreaming}
            t={t}
          />
        )}
        {contextMeter}
      </div>
      </div>
    </div>
  )
}

// One place for agents. Once a thread has runs, keep its panel reachable even during a turn.
// The command palette can still open the role picker for another delegation.
function ComposerAgentControl({ threadId, menuOpen, onMenuOpenChange, isStreaming, t }) {
  const projectId = useAppStore((state) => state.activeProjectId)
  const agentStatus = useAgentRunStore(useShallow((state) => selectAgentCompanionStatus(state, { projectId, threadId })))
  const showActivity = !menuOpen && shouldShowAgentCompanionTrigger(agentStatus, '')
  if (!showActivity && isStreaming) return null

  const warning = showActivity && (agentStatus.attentionStatus === 'approval_required' || agentStatus.failedCount > 0 || agentStatus.cutOffCount > 0)
  const label = showActivity
    ? formatAgentCompanionLabel(t, agentStatus)
    : t('core:chat.controlRail.directAgentsMenu', { defaultValue: 'Agent selection menu' })
  // The group icon stands in for the localized prefix. Keep the whole phrase for assistive tech.
  const detail = showActivity ? label.split(' · ')[1] : ''
  const count = agentStatus.activeCount || agentStatus.failedCount || agentStatus.cutOffCount
  return (
    <button
      type="button"
      onClick={() => showActivity ? useAppStore.getState().setActiveChatCompanion(CHAT_COMPANION_AGENTS) : onMenuOpenChange(!menuOpen)}
      className={[
        'inline-flex h-7 min-w-7 shrink-0 items-center justify-center gap-1.5 rounded-lg px-1.5 text-[11.5px] transition-colors hover:bg-surface-border/30',
        menuOpen ? 'bg-accent-muted/40 text-accent-soft' : warning ? 'text-warning-soft' : 'text-text-secondary hover:text-text-primary',
      ].join(' ')}
      title={label}
      aria-label={label}
      aria-expanded={showActivity ? undefined : Boolean(menuOpen)}
      aria-haspopup={showActivity ? undefined : 'dialog'}
      data-ui={showActivity ? 'composer-activity-agents' : 'chat-composer-agents-menu-toggle'}
    >
      <Icon name="tabler:users-group" size={16} className={showActivity && agentStatus.activeCount && !warning ? 'text-accent animate-pulse motion-reduce:animate-none' : undefined} />
      {detail && <span className={`max-w-[9rem] truncate tabular-nums @max-xs:hidden ${RAIL_LABEL_TEXT}`}>{detail}</span>}
      {showActivity && count > 0 && <span className="tabular-nums @xs:hidden">{count}</span>}
    </button>
  )
}
