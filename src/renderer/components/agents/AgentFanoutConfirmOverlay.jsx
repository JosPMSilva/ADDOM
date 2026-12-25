import React from 'react'
import useChatStore from '../../store/useChatStore.js'
import useVaultStore from '../../store/useVaultStore.js'
import {
  buildFanoutConfirmViewModel,
  FANOUT_CONFIRM_DECISIONS,
} from './agent-fanout-confirm-view-model.mjs'
import { resolveAgentConversationRoutePresentation } from './agent-conversation-view-model.mjs'
import { DIALOG_Z_ELEVATED } from '../dialog-layering.mjs'
import { useDialogFocusTrap } from '../use-dialog-focus-trap.mjs'
import { useCardShortcuts } from '../use-card-shortcuts.mjs'
import { ShortcutEnterChip, ShortcutEscChip } from '../ui/ShortcutChips.jsx'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'

export default function AgentFanoutConfirmOverlay() {
  const { t } = useRendererTranslation(['core'])
  const request = useChatStore((state) => state.agentFanoutConfirmRequest)
  const clearRequest = useChatStore((state) => state.clearAgentFanoutConfirmRequest)
  const providers = useVaultStore((state) => state.providers)
  const viewModel = buildFanoutConfirmViewModel(request)
  const dialogRef = React.useRef(null)
  // The dialog itself takes focus, so Enter launches and Escape stops until a button is chosen.
  useDialogFocusTrap(!!viewModel, dialogRef, { initialFocus: 'container' })
  const submitted = React.useRef('')
  const submit = (decision) => {
    // A key and a click on the same request answer it once.
    if (!viewModel || submitted.current === viewModel.requestId) return
    submitted.current = viewModel.requestId
    window.addom.agents.respondFanoutConfirm(viewModel.requestId, decision)
    clearRequest(request?.threadId)
  }
  // Enter launches what was asked; Escape stops the turn, as an unanswered request does.
  useCardShortcuts(dialogRef, {
    active: !!viewModel,
    onEnter: () => submit(FANOUT_CONFIRM_DECISIONS.launchAll),
    onEscape: () => submit(FANOUT_CONFIRM_DECISIONS.stopTurn),
  })

  if (!viewModel) return null

  const title = t('core:agents.fanoutConfirmation.title', {
    defaultValue: 'Launch {{count}} agents?',
    count: viewModel.requestedCount,
  })

  return (
    <div className={`fixed inset-0 ${DIALOG_Z_ELEVATED} flex items-center justify-center bg-overlay-scrim-strong px-4`}>
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="agent-fanout-confirm-title"
        aria-describedby="agent-fanout-confirm-description"
        className="w-full max-w-lg rounded-2xl bg-surface-raised px-4 py-4 shadow-2xl outline-none"
        data-ui="agent-fanout-confirmation"
      >
        <h3 id="agent-fanout-confirm-title" className="text-sm font-semibold text-text-primary">
          {title}
        </h3>
        <p id="agent-fanout-confirm-description" className="mt-1 text-xs leading-5 text-text-secondary">
          {t('core:agents.fanoutConfirmation.description', {
            defaultValue: 'The assistant asked for more agents than your {{limit}}-agent confirmation limit.',
            limit: viewModel.threshold,
          })}
        </p>

        {viewModel.agents.length > 0 ? (
          <ol className="mt-3 max-h-[50vh] divide-y divide-surface-border overflow-y-auto border-y border-surface-border" data-ui="agent-fanout-agents">
            {viewModel.agents.map((agent, index) => {
              const route = resolveAgentConversationRoutePresentation({ node: agent, providers, t })?.label || agent.modelId
              return (
                <li key={index} className="flex gap-3 py-2 text-xs leading-5">
                  <span className="w-4 shrink-0 text-right tabular-nums text-text-subtle" aria-hidden="true">{index + 1}</span>
                  <div className="min-w-0 flex-1">
                    <div className="break-words text-text-primary">{agent.label}</div>
                    <div className="text-text-subtle">
                      {[route, agent.canWriteFiles
                        ? t('core:agents.fanoutConfirmation.canChangeFiles', { defaultValue: 'Can change files' })
                        : t('core:agents.fanoutConfirmation.readsOnly', { defaultValue: 'Reads only' })].filter(Boolean).join(' · ')}
                    </div>
                  </div>
                </li>
              )
            })}
          </ol>
        ) : null}

        <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
          {/* Stop sits apart on the left, so a hurried click aimed at Launch does not land on it. */}
          <button
            type="button"
            onClick={() => submit(FANOUT_CONFIRM_DECISIONS.stopTurn)}
            aria-keyshortcuts="Escape"
            className="-ml-3 mr-auto inline-flex min-h-8 items-center gap-1.5 rounded-md px-3 text-xs text-danger-soft hover:bg-danger-bg"
          >
            {t('core:agents.fanoutConfirmation.stopTurn', { defaultValue: 'Stop turn' })}
            <ShortcutEscChip />
          </button>
          <button
            type="button"
            onClick={() => submit(FANOUT_CONFIRM_DECISIONS.withoutAgents)}
            className="min-h-8 rounded-md px-3 text-xs text-text-secondary transition-colors hover:text-text-primary"
          >
            {t('core:agents.fanoutConfirmation.withoutAgents', { defaultValue: 'Continue without agents' })}
          </button>
          <button
            type="button"
            onClick={() => submit(FANOUT_CONFIRM_DECISIONS.limit)}
            className="min-h-8 rounded-md border border-surface-border px-3 text-xs text-text-secondary transition-colors hover:border-border-hover hover:text-text-primary"
          >
            {t('core:agents.fanoutConfirmation.limit', {
              defaultValue: 'Limit to {{count}}',
              count: viewModel.threshold,
            })}
          </button>
          <button
            type="button"
            onClick={() => submit(FANOUT_CONFIRM_DECISIONS.launchAll)}
            aria-keyshortcuts="Enter"
            className="inline-flex min-h-8 items-center gap-1.5 rounded-md bg-primary-fill px-3 text-xs font-semibold text-on-primary hover:bg-primary-fill-hover"
          >
            {t('core:agents.fanoutConfirmation.launch', {
              defaultValue: 'Launch {{count}}',
              count: viewModel.requestedCount,
            })}
            <ShortcutEnterChip />
          </button>
        </div>
      </div>
    </div>
  )
}
