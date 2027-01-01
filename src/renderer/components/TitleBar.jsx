import React, { startTransition } from 'react'
import { useShallow } from 'zustand/react/shallow'
import useAppStore from '../store/useAppStore.js'
import useAutomationsStore, { selectAutomationsWantAttention } from '../store/useAutomationsStore.js'
import ApprovalQueueIndicator from './ApprovalQueueIndicator.jsx'
import UpdateControl from './UpdateControl.jsx'
import Icon from './ui/Icon.jsx'
import { useRendererTranslation } from '../i18n/use-renderer-translation.mjs'
import { followWindowMaximizedState } from './window-maximized-state.mjs'
import { APP_PAGES, prewarmAppPage } from './app-pages.mjs'

/**
 * TitleBar - custom frameless window titlebar. The app's pages are switched at its left; approvals
 * waiting and an update sit at its right, before the window controls.
 */
export default function TitleBar() {
  const { t } = useRendererTranslation(['core'])
  const { activePanel, setActivePanel } = useAppStore(useShallow((s) => ({
    activePanel: s.activePanel,
    setActivePanel: s.setActivePanel,
  })))
  const openPage = React.useCallback((pageId) => {
    startTransition(() => { setActivePanel(pageId) })
  }, [setActivePanel])

  // The page's dot shows from any page, so the title bar keeps the automations current.
  const automationsWantAttention = useAutomationsStore(selectAutomationsWantAttention)
  React.useEffect(() => useAutomationsStore.getState().start(), [])

  const [maximized, setMaximized] = React.useState(false)
  React.useEffect(() => followWindowMaximizedState(window.addom?.window, setMaximized), [])

  const minimize = () => window.addom.window.minimize()
  const maximize = () => window.addom.window.maximize()
  const close = () => window.addom.window.close()

  return (
    <div data-surface-region="top-bar" className="titlebar-drag flex items-center justify-between gap-3 min-h-10 pl-1.5 py-1 bg-surface border-b border-divider shrink-0">
      {/* Left: the pages. The space between the two groups stays free for dragging the window. */}
      <nav aria-label={t('core:uiLabels.pages', { defaultValue: 'Pages' })} data-ui="titlebar-pages" className="-ml-0.5 flex min-w-0 items-center gap-0.5">
        {APP_PAGES.map((page) => (
          <PageButton
            key={page.id}
            page={page}
            active={activePanel === page.id}
            attention={page.id === 'automations' && automationsWantAttention ? t('core:automations.wantsAttention') : ''}
            onOpen={openPage}
          />
        ))}
      </nav>

      {/* Right: approvals waiting, an update, then the window controls */}
      <div className="-my-1 flex shrink-0 items-center gap-1 self-stretch">
        <ApprovalQueueIndicator />
        <UpdateControl activePanel={activePanel} />
        {/* Windows-sized slots, 46px wide and the bar's full height, flush to the top-right corner.
            The close glyph stays 22px from the window's right edge, the column the chat header's icons follow. */}
        <div data-ui="window-controls" className="flex self-stretch">
          <TitleBarButton onClick={minimize} label={t('core:uiLabels.minimize')}>
            <WindowControlGlyph path="M2 6h8" />
          </TitleBarButton>
          <MaximizeControl maximized={maximized} onClick={maximize} t={t} />
          <TitleBarButton onClick={close} label={t('core:uiLabels.close')} danger>
            <WindowControlGlyph path="M2 2l8 8M10 2l-8 8" />
          </TitleBarButton>
        </div>
      </div>
    </div>
  )
}

// One page: its icon, with its name unfolding on hover or keyboard focus. The open page has a soft pill.
function PageButton({ page, active, attention = '', onOpen }) {
  const { t } = useRendererTranslation(['core'])
  const label = t(`core:uiLabels.${page.id}`, { defaultValue: page.label })
  return (
    <button
      type="button"
      data-ui="titlebar-page"
      data-page={page.id}
      onClick={() => onOpen(page.id)}
      onPointerEnter={() => prewarmAppPage(page.id)}
      onFocus={() => prewarmAppPage(page.id)}
      aria-current={active ? 'page' : undefined}
      className={[
        'titlebar-no-drag flex h-7 shrink-0 items-center rounded-full px-2.5 text-xs font-medium transition-colors duration-100',
        active
          ? 'bg-text-primary/10 text-text-primary'
          : 'text-text-muted hover:bg-text-primary/[0.06] hover:text-text-primary',
      ].join(' ')}
    >
      <span className="relative flex shrink-0">
        <Icon name={page.icon} size={14} />
        {attention ? <span className="absolute -right-0.5 -top-0.5 size-1.5 rounded-full bg-text-primary outline outline-[var(--color-surface-top-bar)]" /> : null}
      </span>
      <span data-ui="titlebar-page-label">{label}</span>
      {attention ? <span className="sr-only">, {attention}</span> : null}
    </button>
  )
}

// While maximized the control restores the window, so it says so and shows the two-window glyph.
export function MaximizeControl({ maximized = false, onClick, t }) {
  return maximized
    ? <TitleBarButton onClick={onClick} label={t('core:uiLabels.restore')}>
      <WindowControlGlyph path="M2 5h5v5H2zM5 5V2h5v5H7" />
    </TitleBarButton>
    : <TitleBarButton onClick={onClick} label={t('core:uiLabels.maximize')}>
      <WindowControlGlyph path="M2 2h8v8H2z" />
    </TitleBarButton>
}

function WindowControlGlyph({ path }) {
  return (
    <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true" data-ui="window-control-glyph">
      <path d={path} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function TitleBarButton({ onClick, label, children, danger = false }) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      title={label}
      data-ui="window-control"
      className={[
        'titlebar-no-drag flex items-center justify-center w-[46px] self-stretch',
        'text-text-muted transition-colors duration-100',
        danger
          ? 'pl-0.5 hover:bg-danger hover:text-white'
          : 'hover:bg-surface-border hover:text-text-primary',
      ].join(' ')}
    >
      {children}
    </button>
  )
}
