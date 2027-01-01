import React from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { useRendererFormattingLocale } from '../../i18n/use-formatting-locale.mjs'
import { requestAppAlert } from '../../store/useAppStore.js'
import ActionButton from '../ui/ActionButton.jsx'
import Icon from '../ui/Icon.jsx'
import RunStatus from './RunStatus.jsx'
import { ROW_ASIDE, ROW_BUTTON, ROW_ITEM, ROW_MAIN, ROWS } from './automation-rows.mjs'
import { automationState, dayTimeText, runSummary, scheduleText } from './automation-text.mjs'

// Fewer than this are found faster by looking.
const SEARCH_FROM = 9
const MARK_READ = 'rounded-md px-1.5 py-0.5 text-[13px] leading-5'
const isResting = (item) => item.status !== 'active' && !item.attention && !item.openRun

/** One list: what wants the user first, then what runs next, then what is paused or ended. */
export default function AutomationList({ automations, projectNames, focusId = '', onNew, onOpen }) {
  const { t } = useRendererTranslation(['core'])
  const locale = useRendererFormattingLocale()
  const [query, setQuery] = React.useState('')
  const searchable = automations.length >= SEARCH_FROM
  const wanted = searchable ? query.trim().toLocaleLowerCase(locale || undefined) : ''
  const rank = (item) => (item.attention ? 0 : item.openRun ? 1 : isResting(item) ? 3 : 2)
  const found = automations
    .filter((item) => [item.name, item.prompt, projectNames.get(item.projectId)].join('\n').toLocaleLowerCase(locale || undefined).includes(wanted))
    .sort((a, b) => rank(a) - rank(b) || (b.attention?.dueAt || 0) - (a.attention?.dueAt || 0) || (a.nextRunAt || 0) - (b.nextRunAt || 0)
      || a.name.localeCompare(b.name, locale || undefined, { numeric: true }))

  const heading = React.useRef(null)
  // Coming back from an automation puts the focus on its row again.
  const cameFrom = React.useRef(null)
  React.useEffect(() => { cameFrom.current?.focus() }, [])
  const markRead = async (item) => {
    // The button goes away, so the focus goes to the heading instead of getting lost.
    heading.current?.focus()
    await window.addom.automations.opened({ automationId: item.id }).catch(() => {
      void requestAppAlert({ title: t('core:automations.error.action_failed'), message: '' })
    })
  }

  const row = (item) => {
    const state = automationState({ ...item, attention: null }, t, locale)
    const timing = item.status !== 'active' || item.openRun ? state.text : dayTimeText(item.nextRunAt, locale)
    const description = [projectNames.get(item.projectId), scheduleText(item, t, locale)].filter(Boolean).join(' · ')
    const summary = item.attention ? runSummary(item.attention, t, locale) : ''
    return (
      <li key={item.id} className={ROW_ITEM}>
        <button ref={item.id === focusId ? cameFrom : null} type="button" data-ui="automation-row" onClick={() => onOpen(item.id)} className={ROW_BUTTON}>
          <span className={ROW_MAIN}>
            <span className="flex items-center gap-1.5">
              <span className={`truncate text-[15px] ${isResting(item) ? 'text-text-secondary' : 'font-medium'}`} title={item.name}>{item.name}</span>
              {item.setBy === 'agent' ? <span className="shrink-0 text-text-secondary" title={t('core:automations.detail.setByAgent')}><Icon name="robot" size={14} aria-hidden="true" /><span className="sr-only">{t('core:automations.detail.setByAgent')}</span></span> : null}
            </span>
            {item.attention
              ? <span className="mt-0.5 line-clamp-2 text-[13px] text-text-secondary wrap-anywhere" title={`${description}\n${summary}`}><RunStatus run={item.attention} fresh t={t} />{summary ? `. ${summary}` : ''}</span>
              : <span className="mt-0.5 block truncate text-[13px] text-text-secondary" title={description}>{description}</span>}
          </span>
          <span className={`${ROW_ASIDE} ${item.attention ? 'self-start' : ''}`}>
            <span className={`block leading-5 first-letter:uppercase ${state.tone}`}>{timing}</span>
            {/* Keeps the room for the button below, which cannot be inside this one. */}
            {item.attention ? <span aria-hidden="true" className={`invisible mt-0.5 -mr-1.5 block ${MARK_READ}`}>{t('core:automations.actions.markRead')}</span> : null}
          </span>
        </button>
        {item.attention ? (
          <button type="button" data-ui="automation-mark-read" onClick={() => void markRead(item)}
            className={`absolute top-8.5 right-1.5 text-text-secondary outline-none transition-colors hover:bg-text-primary/10 hover:text-text-primary focus-visible:ring-2 focus-visible:ring-accent/60 @max-[32rem]/automations:top-auto @max-[32rem]/automations:right-auto @max-[32rem]/automations:bottom-3 @max-[32rem]/automations:left-1.5 ${MARK_READ}`}>
            {t('core:automations.actions.markRead')}<span className="sr-only">, {item.name}</span>
          </button>
        ) : null}
      </li>
    )
  }

  return (
    <section data-ui="automations-scheduled">
      <header className="flex min-h-8 flex-wrap items-center justify-between gap-3">
        <h1 ref={heading} tabIndex={-1} className="font-display text-[22px] leading-8 font-semibold tracking-tight outline-none">{t('core:automations.scheduled')}</h1>
        <ActionButton variant="primary" size="md" onClick={() => onNew()} data-ui="automation-new">
          <Icon name="plus" size={16} />
          <span className="[text-box:trim-both_cap_alphabetic]">{t('core:automations.newTitle')}</span>
        </ActionButton>
      </header>
      {searchable ? (
        <label className="relative mt-4 block">
          <input type="search" value={query} onChange={(event) => setQuery(event.target.value)}
            aria-label={t('core:automations.search')} placeholder={t('core:automations.search')}
            className="block h-8 w-full rounded-md bg-text-primary/5 pr-3 pl-9 text-[13px] outline-none placeholder:text-text-secondary focus-visible:ring-2 focus-visible:ring-accent/60" />
          <Icon name="magnifying-glass" size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-text-secondary" />
        </label>
      ) : null}
      {found.length ? <ul className={`mt-4 ${ROWS}`}>{found.map(row)}</ul> : null}
      {!automations.length ? <p data-ui="automations-empty" className="mt-4 text-sm text-text-secondary">{t('core:automations.empty.scheduled')}</p>
        : !found.length ? <p role="status" className="mt-4 text-sm text-text-secondary">{t('core:automations.noMatch')}</p> : null}
    </section>
  )
}
