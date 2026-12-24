import React from 'react'

import { canCloseDockTab } from './chat-terminal-dock-utils.mjs'
import ChatTerminalDockShellPicker from './ChatTerminalDockShellPicker.jsx'
import Icon from '../ui/Icon.jsx'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { getTerminalShortcutLabels } from '../terminal/terminal-keymap.mjs'

export default function ChatTerminalDockTitleArea({
  browserOpen = false,
  labels = {},
  selectedTab = null,
  showTabs = false,
  tabs = [],
  resolvedSelectedTabId = '',
  selectedIdentityLabel = '',
  selectedIdentityDetail = '',
  onSelectTab = null,
  onBackToDock = null,
  onCloseTab = null,
}) {
  const { t } = useRendererTranslation(['core'])
  const platform = typeof navigator === 'undefined' ? '' : (navigator.userAgentData?.platform || navigator.platform)
  const shortcuts = getTerminalShortcutLabels(platform)

  if (browserOpen) {
    return (
      <div className="flex min-w-0 flex-1 items-center gap-1">
        <button
          type="button"
          onClick={() => onBackToDock?.()}
          className="-ml-1.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-surface-panel-alt hover:text-text-primary"
          aria-label={labels.backToDock}
          title={labels.backToDock}
        >
          <Icon name="arrow-left" className="text-[15px]" />
        </button>
        <p className="truncate text-xs font-medium leading-tight text-text-primary">{labels.browserTitle}</p>
      </div>
    )
  }

  if (!selectedTab) {
    return (
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs font-medium leading-tight text-text-primary">{labels.browserTitle}</p>
        <p className="mt-0.5 truncate text-[11px] leading-snug text-text-tertiary">{labels.browserSubtitle}</p>
      </div>
    )
  }

  // Several shells sit behind one picker, so the row never runs out of room for them.
  if (showTabs) {
    return (
      <div className="min-w-0 flex-1">
        <ChatTerminalDockShellPicker
          tabs={tabs}
          resolvedSelectedTabId={resolvedSelectedTabId}
          labels={labels}
          onSelectTab={onSelectTab}
          onCloseTab={onCloseTab}
        />
      </div>
    )
  }

  const closable = canCloseDockTab(selectedTab) && Boolean(onCloseTab)
  return (
    // One shell: a pill like the panel tabs, its name alone; on hover or keyboard focus the pill
    // grows to show the close button after the name. Its folder is in the tooltip.
    <div className="flex min-w-0 flex-1 items-center" data-ui="terminal-dock-identity">
      <div
        className="group flex h-7 min-w-0 max-w-[60%] items-center rounded-md bg-surface-panel text-text-primary"
        title={selectedIdentityDetail || selectedIdentityLabel}
      >
        <span className="min-w-0 truncate px-2 py-1 text-[11px] leading-tight">{selectedIdentityLabel}</span>
        {closable ? (
          <button
            type="button"
            onClick={() => void onCloseTab(selectedTab.session.id)}
            className={[
              // Zero width until hover or focus, so it stays reachable by keyboard while hidden.
              'flex size-3.5 w-0 shrink-0 items-center justify-center overflow-hidden rounded-full text-text-tertiary opacity-0 outline-none',
              'group-hover:-ml-1 group-hover:mr-1.5 group-hover:w-3.5 group-hover:opacity-100',
              'focus-visible:-ml-1 focus-visible:mr-1.5 focus-visible:w-3.5 focus-visible:opacity-100 focus-visible:ring-1 focus-visible:ring-text-tertiary',
              'hover:bg-surface-border hover:text-text-primary',
            ].join(' ')}
            aria-label={t('core:terminal.dock.actions.closeNamedSession', { defaultValue: 'Close {{name}}', name: selectedTab.label })}
            title={`${labels.closeSession} (${shortcuts.closeTerminal})`}
            data-ui="terminal-dock-tab-close"
          >
            <Icon name="x" size={10} />
          </button>
        ) : null}
      </div>
    </div>
  )
}
