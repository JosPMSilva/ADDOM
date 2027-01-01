import React from 'react'
import { formatDurationMs } from '../../i18n/formatters.mjs'
import useAppStore from '../../store/useAppStore.js'
import useAutomationsStore from '../../store/useAutomationsStore.js'
import Icon from '../ui/Icon.jsx'
import ScrollTopFade from '../ui/ScrollTopFade.jsx'
import RunStatus from './RunStatus.jsx'
import { ROW, ROW_ASIDE, ROW_BUTTON, ROW_ITEM, ROW_MAIN } from './automation-rows.mjs'
import { dayTimeText, runIsNew, runLabel, runSummary } from './automation-text.mjs'

const LATEST = 5
const PAGE = 50
// How close to the end of the list the next older runs are read.
const NEAR_END = 400

/** The latest runs of an automation. The older ones open in a list that scrolls in the height the page has left. */
export default function AutomationRuns({ automation, timing, t, locale }) {
  const [runs, setRuns] = React.useState(null)
  const open = useAutomationsStore((state) => Boolean(state.olderRuns))
  const setOlderRuns = useAutomationsStore((state) => state.setOlderRuns)
  const scroller = React.useRef(null)
  const reading = React.useRef(false)
  const api = window.addom.automations

  // Read again whenever the main process reports a change; older rows already shown stay.
  React.useEffect(() => {
    let current = true
    api.runs(automation.id).then(({ runs: newest }) => {
      if (!current) return
      setRuns((shown) => {
        const older = newest.length < PAGE ? [] : (shown?.rows || []).filter((run) => run.dueAt < newest.at(-1).dueAt)
        return { rows: [...newest, ...older], more: older.length > 0 ? shown.more : newest.length === PAGE }
      })
    }).catch(() => { if (current) setRuns((shown) => shown || { rows: [], more: false }) })
    return () => { current = false }
  }, [api, automation])

  const readOlder = async () => {
    const list = scroller.current
    if (!open || !runs?.more || reading.current || list.scrollHeight - list.scrollTop - list.clientHeight > NEAR_END) return
    reading.current = true
    const before = runs.rows.at(-1).dueAt
    try {
      const { runs: older } = await api.runs(automation.id, before)
      setRuns((shown) => ({ rows: [...shown.rows.filter((run) => run.dueAt >= before), ...older], more: older.length === PAGE }))
    } catch { setRuns((shown) => ({ ...shown, more: false })) } finally { reading.current = false }
  }
  // A tall window can have room for more than was read.
  React.useEffect(() => { void readOlder() })

  // Leaving the page keeps the place in the open list; coming back returns to it once the runs are read.
  const read = Boolean(runs)
  React.useLayoutEffect(() => {
    const list = scroller.current
    if (!open || !list) return undefined
    list.scrollTop = useAutomationsStore.getState().olderRuns.scrollTop
    return () => { if (useAutomationsStore.getState().olderRuns) setOlderRuns({ scrollTop: list.scrollTop }) }
  }, [open, read, setOlderRuns])

  const rows = runs?.rows || []
  const shown = open ? rows : rows.slice(0, LATEST)
  const hidesAttention = Boolean(automation.attention) && !shown.some((run) => run.id === automation.attention.id)
  const showRun = (run) => useAppStore.getState().requestOpenThread({ projectId: automation.projectId, threadId: run.threadId })

  return (
    <section className={`mt-8 flex grow flex-col ${open ? '-mb-8' : ''}`}>
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-display text-[15px] font-semibold">{t('core:automations.detail.runs')}</h2>
        <p className="text-[13px] text-text-secondary">{timing}</p>
      </div>
      {runs && !rows.length ? <p className="text-sm text-text-secondary">{t('core:automations.detail.noRuns')}</p> : null}
      {rows.length ? (
        // Open, the scrollbar sits outside the rows, so they keep their width.
        <div ref={scroller} onScroll={open ? readOlder : undefined} data-ui="automation-runs" data-scroll-fade-root={open ? '' : undefined}
          className={open ? 'min-h-56 flex-[1_1_0px] -ml-3 -mr-[22px] overflow-y-auto [scrollbar-gutter:stable]' : '-mx-3'}>
          {open ? <ScrollTopFade /> : null}
          <ul>
            {shown.map((run, index) => <RunRow key={run.id} run={run} latest={index === 0} fresh={runIsNew(run, rows.slice(0, index))} t={t} locale={locale} onOpen={showRun} />)}
          </ul>
          {open ? (
            <div aria-hidden="true" className="pointer-events-none sticky bottom-0 z-[1] h-0">
              <div className="absolute inset-x-0 bottom-0 h-11 bg-gradient-to-t from-surface to-transparent" data-scroll-bottom-fade="" />
            </div>
          ) : null}
        </div>
      ) : null}
      {rows.length > LATEST ? (
        <button type="button" aria-expanded={open} data-ui="automation-runs-toggle" onClick={() => setOlderRuns(open ? null : { scrollTop: 0 })}
          className="mt-1 -ml-3 flex shrink-0 items-center gap-1.5 self-start rounded-[10px] px-3 py-2 text-[13px] text-text-secondary outline-none transition-colors hover:bg-text-primary/5 hover:text-text-primary focus-visible:ring-2 focus-visible:ring-accent/60">
          {t(open ? 'core:chat.userMessage.showLess' : 'core:automations.actions.showMore')}
          <Icon name={open ? 'caret-up' : 'caret-down'} size={12} />
          {hidesAttention ? <><span className="size-1.5 rounded-full bg-text-primary" /><span className="sr-only">, {t('core:automations.wantsAttention')}</span></> : null}
        </button>
      ) : null}
    </section>
  )
}

function RunRow({ run, latest, fresh, t, locale, onOpen }) {
  const summary = runSummary(run, t, locale)
  const took = latest && run.endedAt && run.startedAt ? formatDurationMs(run.endedAt - run.startedAt, { locale, maxParts: 2 }) : ''
  const hideLabel = run.status === 'finished' && Boolean(summary) && !(run.worthALook && fresh)
  const cells = (
    <>
      <span className={`${ROW_MAIN} text-sm wrap-anywhere ${latest ? 'line-clamp-4' : 'line-clamp-2 text-text-secondary'}`}>
        {hideLabel ? <span className="sr-only">{runLabel(run, t).text}. </span> : <RunStatus run={run} fresh={fresh} t={t} />}{!hideLabel && summary ? '. ' : ''}{summary}
      </span>
      <span className={ROW_ASIDE}>
        <time className="tabular-nums" dateTime={new Date(run.dueAt).toISOString()}>{dayTimeText(run.dueAt, locale)}</time>
        {took ? <span className="block text-xs text-text-tertiary">{took}</span> : null}
      </span>
    </>
  )
  return (
    <li data-ui="automation-run" data-status={run.status} className={ROW_ITEM}>
      {run.threadId
        ? <button type="button" title={t('core:automations.actions.openChat')} onClick={() => onOpen(run)} className={ROW_BUTTON}>{cells}</button>
        : <div className={ROW}>{cells}</div>}
    </li>
  )
}
