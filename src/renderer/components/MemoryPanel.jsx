import React, { useEffect, useState, useCallback, useMemo } from 'react'
import { useRendererTranslation } from '../i18n/use-renderer-translation.mjs'
import useAppStore from '../store/useAppStore.js'
import useChatStore from '../store/useChatStore.js'
import Icon from './ui/Icon.jsx'
import { resolveTabListIndex } from './ui/tablist-keyboard.mjs'
import { formatRelativeCalendarDate } from '../i18n/formatters.mjs'
import { useRendererFormattingLocale } from '../i18n/use-formatting-locale.mjs'
import {
  EmptyHistoryState,
  HistoryEventDetail,
  HistoryEventRow,
  MEMORY_QUIET_LINK_CLASS,
} from './memory/MemoryPanelLeafComponents.jsx'
import InstructionsTab from './memory/InstructionsTab.jsx'

const TAB_CLASS = 'inline-block h-7 whitespace-nowrap rounded-md px-2 text-[12px] font-medium leading-7 transition-colors'
const MEMORY_VIEWS = ['instructions', 'history']
const VIEW_TABS = [
  { view: 'instructions', id: 'memory-instructions-tab', panel: 'memory-instructions-view', key: 'core:memoryPanel.tabs.instructions', text: 'Instructions' },
  { view: 'history', id: 'memory-history-tab', panel: 'memory-history-view', key: 'core:memoryPanel.tabs.history', text: 'History' },
]

function startOfLocalDay(value) {
  const date = new Date(Number(value || 0))
  date.setHours(0, 0, 0, 0)
  return date.getTime()
}

function groupHistoryByDay(entries, locale) {
  const groups = []
  for (const entry of entries) {
    const day = startOfLocalDay(entry.createdAt)
    let group = groups[groups.length - 1]
    if (!group || group.day !== day) {
      const label = formatRelativeCalendarDate(entry.createdAt, {
        locale, maxRelativeDays: 1, relativeStyle: 'long', month: 'long', day: 'numeric',
      })
      group = { day, label: label ? label.charAt(0).toLocaleUpperCase(locale || undefined) + label.slice(1) : '', entries: [] }
      groups.push(group)
    }
    group.entries.push(entry)
  }
  return groups
}

function LoadingLine({ children }) {
  return (
    <p className="flex items-center gap-2 px-3 py-8 text-[12.5px] text-text-muted">
      <Icon name="spinner" className="animate-spin" size={13} />
      {children}
    </p>
  )
}

export default function MemoryPanel({ initialView = 'instructions' } = {}) {
  const { t } = useRendererTranslation(['core'])
  const formatLocale = useRendererFormattingLocale()
  const projectFolder = useAppStore((s) => s.projectFolder)
  const projectName = String(projectFolder || '').split(/[\\/]/).filter(Boolean).pop() || ''
  const activeThreadId = useAppStore((s) => s.activeThreadId)
  const activeTimelineSignature = useChatStore((s) => {
    const rows = Array.isArray(s.timeline) ? s.timeline : []
    const lastRow = rows[rows.length - 1]
    const lastRowMarker = lastRow?.message?.id
      || lastRow?.activity?.id
      || lastRow?.turnId
      || lastRow?.id
      || ''
    return `${String(s.activeThreadId || '')}:${rows.length}:${String(lastRowMarker || '')}`
  })
  const [activeView, setActiveView] = useState(initialView)
  const [threadHistory, setThreadHistory] = useState([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [selectedHistoryId, setSelectedHistoryId] = useState('')

  useEffect(() => {
    let cancelled = false
    if (activeView !== 'history') return () => {}
    if (!activeThreadId || !window?.addom?.workspace?.listTimeline) {
      setThreadHistory([])
      return () => {}
    }
    setHistoryLoading(true)
    window.addom.workspace.listTimeline(activeThreadId, { limit: 300 })
      .then((rows) => {
        if (cancelled) return
        const filtered = (Array.isArray(rows) ? rows : [])
          .filter((row) => row?.kind === 'user_message' || row?.kind === 'assistant_message')
          .slice(-200)
        setThreadHistory(filtered)
      })
      .catch(() => {
        if (!cancelled) setThreadHistory([])
      })
      .finally(() => {
        if (!cancelled) setHistoryLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [activeThreadId, activeTimelineSignature, activeView])

  const historyGroups = useMemo(() => groupHistoryByDay(threadHistory, formatLocale), [formatLocale, threadHistory])
  const selectedHistoryEntry = threadHistory.find((entry) => entry.eventId === selectedHistoryId) || null
  const visibleCount = threadHistory.length
  const visibleCountLabel = t(
    visibleCount === 1
      ? 'core:memoryPanel.visibleCount.eventOne'
      : 'core:memoryPanel.visibleCount.eventOther',
    {
      count: visibleCount,
      defaultValue: visibleCount === 1 ? '{{count}} event' : '{{count}} events',
    },
  )

  const closeDetail = useCallback(() => {
    // Return focus to the row that opened the detail, so keyboard users land where they were.
    const openerId = selectedHistoryId ? `memory-history-${selectedHistoryId}` : ''
    setSelectedHistoryId('')
    if (openerId) requestAnimationFrame(() => document.getElementById(openerId)?.focus())
  }, [selectedHistoryId])

  const asideHasContent = !!selectedHistoryEntry
  const asideContent = selectedHistoryEntry
    ? <HistoryEventDetail entry={selectedHistoryEntry} locale={formatLocale} />
    : (
      <p className="text-[12.5px] leading-relaxed text-text-muted">
        {t('core:memoryPanel.history.selectHint', { defaultValue: 'Select a message to read it in full.' })}
      </p>
    )

  const viewTabs = (
    <div
      role="tablist"
      aria-label={t('core:memoryPanel.title', { defaultValue: 'Memory' })}
      className="flex min-w-0 flex-1 gap-0.5 px-3"
      // APG Tabs: one Tab stop; Left/Right (wrapping) and Home/End move to a tab and show it.
      onKeyDown={(event) => {
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
        const next = resolveTabListIndex(event.key, MEMORY_VIEWS.indexOf(activeView), MEMORY_VIEWS.length)
        if (next < 0) return
        event.preventDefault()
        setActiveView(MEMORY_VIEWS[next])
        requestAnimationFrame(() => document.getElementById(VIEW_TABS[next].id)?.focus())
      }}
    >
      {VIEW_TABS.map((tab) => (
        <button
          key={tab.view}
          type="button"
          role="tab"
          id={tab.id}
          tabIndex={activeView === tab.view ? 0 : -1}
          aria-selected={activeView === tab.view}
          aria-controls={tab.panel}
          onClick={() => setActiveView(tab.view)}
          className={`${TAB_CLASS} ${activeView === tab.view
            ? 'bg-surface-border/35 text-text-primary'
            : 'text-text-muted hover:bg-surface-border/35 hover:text-text-primary'
          }`}
        >
          {t(tab.key, { defaultValue: tab.text })}
        </button>
      ))}
    </div>
  )

  return (
    <div data-memory-layout="ledger" data-text-selection-surface="memory" className="flex h-full min-h-0 flex-col bg-surface">
      <div hidden={activeView !== 'instructions'} className="min-h-0 flex-1">
        <InstructionsTab tabs={activeView === 'instructions' ? viewTabs : null} active={activeView === 'instructions'} />
      </div>
      {activeView !== 'instructions' && (
        <header data-surface-region="header" className="flex h-panel-header shrink-0 items-center border-b border-divider">
          <div className="flex h-full w-[280px] shrink-0 items-center">{viewTabs}</div>
          <div className="flex min-w-0 flex-1 items-center justify-between gap-4 pl-4 pr-2">
            <div className="flex min-w-0 items-center gap-2.5">
              {/* The title bar names the page, so the heading says whose memory this is. */}
              <h2 className="min-w-0 truncate font-display text-[12px] font-medium text-text-secondary" title={projectName || undefined}>
                {projectName
                  ? <><span className="sr-only">{t('core:memoryPanel.title', { defaultValue: 'Memory' })}: </span>{projectName}</>
                  : t('core:memoryPanel.title', { defaultValue: 'Memory' })}
              </h2>
              <span className="sr-only" aria-live="polite">{visibleCountLabel}</span>
            </div>
          </div>
        </header>
      )}

      {activeView !== 'instructions' && (
      <div className="relative grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_22.5rem] xl:grid-cols-[minmax(0,1fr)_24rem] 2xl:grid-cols-[minmax(0,1fr)_28rem]">
        <div className="min-h-0 overflow-y-auto">
          {activeView === 'history' && (
            <section id="memory-history-view" role="tabpanel" aria-labelledby="memory-history-tab" className="flex flex-col gap-5 px-2 py-6 sm:px-5">
              {historyLoading && <LoadingLine>{t('core:memoryPanel.loading.threadHistory', { defaultValue: 'Loading thread history...' })}</LoadingLine>}

              {!historyLoading && threadHistory.length === 0 && (
                <EmptyHistoryState hasThread={!!activeThreadId} />
              )}

              {!historyLoading && historyGroups.map((group) => (
                <section key={group.day} className="flex max-w-[56rem] flex-col">
                  <h3 className="px-3 pb-1.5 text-[12.5px] font-semibold text-text-primary font-display">{group.label}</h3>
                  {group.entries.map((entry) => (
                    <HistoryEventRow
                      key={entry.eventId}
                      entry={entry}
                      locale={formatLocale}
                      selected={entry.eventId === selectedHistoryId}
                      onSelect={setSelectedHistoryId}
                    />
                  ))}
                </section>
              ))}
            </section>
          )}
        </div>

        <aside
          aria-label={t('core:memoryPanel.detail.ariaLabel', { defaultValue: 'Details' })}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && asideHasContent) {
              e.stopPropagation()
              closeDetail()
            }
          }}
          className={`${asideHasContent ? 'absolute inset-y-0 right-0 z-30 flex w-full sm:max-w-md' : 'hidden'} min-h-0 flex-col overflow-y-auto border-l border-divider bg-surface lg:static lg:z-auto lg:flex lg:w-auto lg:max-w-none`}
        >
          <div className="flex flex-col px-6 py-6">
            {asideHasContent && (
              <button type="button" onClick={closeDetail} className={`${MEMORY_QUIET_LINK_CLASS} mb-4 inline-flex w-max items-center gap-1.5 lg:hidden`}>
                <Icon name="arrow-left" size={12} />
                {t('core:memoryPanel.detail.back', { defaultValue: 'Back' })}
              </button>
            )}
            {asideContent}
          </div>
        </aside>
      </div>
      )}
    </div>
  )
}
