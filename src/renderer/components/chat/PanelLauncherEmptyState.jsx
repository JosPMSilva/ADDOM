import React from 'react'
import Icon from '../ui/Icon.jsx'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { usePanelLauncher } from './use-panel-launcher.mjs'
import { useRendererFormattingLocale } from '../../i18n/use-formatting-locale.mjs'
import { formatNumber } from '../../i18n/formatters.mjs'

const TONE_CLASS = {
  active: 'text-success',
  warning: 'text-warning',
}

function DiffCounts({ added = 0, removed = 0 }) {
  const locale = useRendererFormattingLocale()
  if (!added && !removed) return null
  const format = (value) => formatNumber(value, { locale, fallback: '0' })
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-[11px] tabular-nums">
      {added ? <span className="changes-count-add">+{format(added)}</span> : null}
      {removed ? <span className="changes-count-del">−{format(removed)}</span> : null}
    </span>
  )
}

/** A row's short note: a count or a state, never a sentence. */
function rowMeta(item) {
  const preview = item.preview || {}
  if (item.id === 'changes' || item.id === 'git') return <DiffCounts added={preview.added} removed={preview.removed} />
  if (item.id === 'browser') return item.disabled ? (item.detail || null) : null
  if (item.id === 'terminal') return item.tone ? item.detail : (preview.text ? item.detail : null)
  if (item.id === 'plan' && preview.progress) return `${preview.progress.done}/${preview.progress.total}`
  return item.detail || null
}

/** What a row's hover card says: the longer detail the row leaves out. */
function rowTitle(item) {
  const preview = item.preview || {}
  return [item.id === 'changes' || item.id === 'git' ? '' : item.detail, preview.text].filter(Boolean).join(' · ') || undefined
}

function LauncherRow({ item, open }) {
  const meta = rowMeta(item)
  return (
    <li>
      <button
        type="button"
        data-launcher-item={item.id}
        disabled={item.disabled}
        onClick={() => open(item.id)}
        title={rowTitle(item)}
        className="group flex h-8 w-full items-center gap-2.5 rounded-md px-2 text-left outline-none transition-colors hover:bg-surface-panel focus-visible:bg-surface-panel disabled:opacity-50"
      >
        <Icon name={item.icon} size={15} className="shrink-0 text-text-secondary group-hover:text-text-primary" />
        <span className="min-w-0 flex-1 truncate text-[12.5px] text-text-primary">{item.label}</span>
        {meta ? <span className={`shrink-0 truncate text-[11px] tabular-nums ${TONE_CLASS[item.tone] || 'text-text-tertiary'}`}>{meta}</span> : null}
      </button>
    </li>
  )
}

/**
 * The open panel without tabs: what this thread has to show, then the tools, as one-line rows
 * whose details wait in each row's hover card. The browser's field sits in the panel header.
 */
export default function PanelLauncherEmptyState() {
  const { t } = useRendererTranslation(['core'])
  const { items, open } = usePanelLauncher()
  const thread = items.filter((item) => item.group === 'thread')
  const tools = items.filter((item) => item.group !== 'thread')
  const heading = (text) => <h3 className="px-2 pb-0.5 pt-2.5 text-[11px] font-medium text-text-tertiary">{text}</h3>
  return (
    <div data-ui="panel-launcher-empty" className="h-full min-h-0 overflow-y-auto px-3 pb-3 pt-3">
      {heading(t('core:panelLauncher.thisThread', { defaultValue: 'This thread' }))}
      {thread.length > 0
        ? <ul role="list" className="flex flex-col">{thread.map((item) => <LauncherRow key={item.id} item={item} open={open} />)}</ul>
        : <p className="px-2 py-1 text-[11.5px] leading-relaxed text-text-tertiary">{t('core:panelLauncher.threadEmptyShort', { defaultValue: 'Changes, notes and commands show up here.' })}</p>}
      {heading(t('core:panelLauncher.tools', { defaultValue: 'Tools' }))}
      <ul role="list" className="flex flex-col">{tools.map((item) => <LauncherRow key={item.id} item={item} open={open} />)}</ul>
    </div>
  )
}
