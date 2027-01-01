import React from 'react'
import Icon from '../ui/Icon.jsx'
import { formatAgeMs, formatTimestamp } from './chat-utils.js'
import { formatBackgroundJobSummary } from './background-job-summary.mjs'
import { backgroundCommandOutcome, isActiveBackgroundJob } from './background-job-state.mjs'
import BackgroundJobOutput from './BackgroundJobOutput.jsx'
import CommandBlock from './CommandText.jsx'
import { currentSelectionText, shouldRowClickToggle } from './row-toggle-click.mjs'

function formatOpenAIBackgroundStatus(t, status = '') {
  const normalized = String(status || '').trim().toLowerCase()
  switch (normalized) {
    case 'polling':
      return t('backgroundJobs.status.polling', { defaultValue: 'Polling' })
    case 'cancel_requested':
      return t('backgroundJobs.status.cancelRequested', { defaultValue: 'Cancel requested' })
    case 'completed':
      return t('backgroundJobs.status.completed', { defaultValue: 'Completed' })
    case 'failed':
      return t('backgroundJobs.status.failed', { defaultValue: 'Failed' })
    case 'cancelled':
      return t('backgroundJobs.status.cancelled', { defaultValue: 'Cancelled' })
    case 'orphaned':
      return t('backgroundJobs.status.orphaned', { defaultValue: 'Orphaned' })
    default:
      return t('backgroundJobs.status.queued', { defaultValue: 'Queued' })
  }
}

function openAIBackgroundStatusClass(status = '') {
  const normalized = String(status || '').trim().toLowerCase()
  if (normalized === 'failed' || normalized === 'cancelled' || normalized === 'orphaned') return 'text-danger-soft'
  return normalized === 'cancel_requested' ? 'text-warning-soft' : 'text-text-tertiary'
}

// One mark per row says how a command went: a dot while running or after a clean finish, a shape
// for what went differently, so the outcome never rests on colour alone. Its words are its name.
const COMMAND_OUTCOME_MARK = {
  running: { dot: 'bg-success activity-blink' },
  succeeded: { dot: 'bg-text-tertiary' },
  failed: { icon: 'x', size: 11, className: 'text-danger-soft' },
  // A small solid square, so a stopped row never reads as an empty checkbox.
  stopped: { dot: 'bg-text-tertiary', shape: 'h-1.5 w-1.5 rounded-[1px]' },
  ended: { dot: 'bg-text-tertiary' },
}

function OutcomeMark({ mark, label, detail }) {
  const text = [label, detail].filter(Boolean).join(' · ')
  return (
    <span role="img" aria-label={text} title={text} data-ui="background-job-outcome" className="inline-flex w-2.5 shrink-0 items-center justify-center">
      {mark.icon
        ? <Icon name={mark.icon} size={mark.size || 10} className={mark.className} />
        : <span className={`${mark.shape || 'h-1 w-1 rounded-full'} ${mark.dot}`} />}
    </span>
  )
}

const ROW_ICON_BUTTON_CLASS = 'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[5px] outline-none transition-colors focus-visible:ring-1 focus-visible:ring-accent/60'

function formatCommandOutcome(t, job, outcome) {
  switch (outcome) {
    case 'running':
      return t('backgroundJobs.status.running', { defaultValue: 'Running' })
    case 'stopped':
      return t('backgroundJobs.status.stopped', { defaultValue: 'Stopped' })
    case 'succeeded':
      return t('backgroundJobs.status.completed', { defaultValue: 'Completed' })
    case 'failed':
      return t('backgroundJobs.status.failed', { defaultValue: 'Failed' })
    default:
      return t('backgroundJobs.status.exited', { defaultValue: 'Exited' })
  }
}

// The exit code stays available on hover, not in the row text; a stopped job's code means nothing.
function outcomeDetail(t, job, outcome) {
  return (outcome === 'succeeded' || outcome === 'failed') && Number.isFinite(job.exitCode)
    ? t('backgroundJobs.status.exitedCode', { defaultValue: 'Exited with code {{code}}', code: job.exitCode })
    : undefined
}

export const STOP_BUTTON_CLASS = 'inline-flex h-6 shrink-0 items-center rounded-md border border-surface-border px-2 text-[11px] text-text-secondary transition-colors hover:border-danger-border hover:bg-danger-bg hover:text-danger-soft focus:outline-none focus-visible:ring-1 focus-visible:ring-accent/60 disabled:pointer-events-none disabled:opacity-40'

// One short time per row: how long it has run, or when it ended. The rest is in the tooltip.
function rowTime(job, active, now = Date.now()) {
  const startedAt = Number(job.startedAt || 0)
  if (startedAt <= 0) return ''
  const stoppedAt = Number(job.stoppedAt || 0)
  // A start stamped a moment ahead of this clock reads as just started, never as "-".
  return active || stoppedAt <= 0 ? formatAgeMs(Math.max(0, now - startedAt)) : formatTimestamp(stoppedAt)
}

const TIME_CLASS = 'shrink-0 text-[10px] tabular-nums text-text-tertiary'

// A running row keeps its own one-second clock, so the time moves steadily instead of jumping
// whenever the list happens to refresh. Only this span re-renders on each tick.
function RunningTime({ job }) {
  const [now, setNow] = React.useState(() => Date.now())
  React.useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const time = rowTime(job, true, now)
  return time ? <span data-ui="background-job-time" className={TIME_CLASS}>{time}</span> : null
}

function timingDetail(t, job) {
  const startedAt = Number(job.startedAt || 0)
  const stoppedAt = Number(job.stoppedAt || 0)
  if (startedAt <= 0) return ''
  const started = t('backgroundJobs.startedAt', { defaultValue: 'Started {{time}}', time: formatTimestamp(startedAt) })
  return stoppedAt > 0
    ? `${started} · ${t('backgroundJobs.ranFor', { defaultValue: 'Ran for {{duration}}', duration: formatAgeMs(Math.max(0, stoppedAt - startedAt)) })}`
    : started
}

function helperWorkspaceText(t, workspace, label) {
  if (workspace === 'worktree') return t('backgroundJobs.helperWorktree', { defaultValue: 'Run by agent {{label}} in its own worktree', label })
  if (workspace === 'project') return t('backgroundJobs.helperProjectFolder', { defaultValue: 'Run by agent {{label}} in the project folder', label })
  return t('backgroundJobs.helperCommand', { defaultValue: 'Run by agent {{label}}', label })
}

export default function BackgroundJobRow({ t, job, threadLabel, busyId, allBusy, expanded, onToggleOutput, onStopJob }) {
  const id = String(job.id || '')
  const kind = String(job.kind || 'command').trim().toLowerCase()
  const isOpenAI = kind === 'openai_response'
  const active = isActiveBackgroundJob(job)
  const pid = Number(job.pid || 0)
  const stopping = busyId === id
  const status = String(job.status || (isOpenAI ? 'queued' : 'running'))
  const outcome = isOpenAI ? '' : backgroundCommandOutcome(job)
  const mark = COMMAND_OUTCOME_MARK[outcome] || COMMAND_OUTCOME_MARK.ended
  const shell = String(job.shell || '').trim()
  const cwd = String(job.cwd || '').trim()
  const title = isOpenAI
    ? (job.model || t('backgroundJobs.openAiResponse', { defaultValue: 'OpenAI background response' }))
    : (formatBackgroundJobSummary(t, job) || t('backgroundJobs.emptyCommand', { defaultValue: '(empty)' }))
  const outputId = `background-job-output-${id}`
  // The model's stated reason names a command in plain words; without one, the command itself does.
  const reason = isOpenAI ? '' : String(job.reason || '').trim()
  const leftRunning = job.origin === 'foreground_leftover'
  const commandText = isOpenAI ? '' : String(job.command || '').trim()
  const name = isOpenAI
    ? (job.promptPreview || job.responseId || t('backgroundJobs.detachedOpenAiResponse', { defaultValue: 'Detached OpenAI response' }))
    : (reason || title)
  // A helper's command names the helper, and whether it ran in its own worktree or the project folder.
  const helperLabel = isOpenAI ? '' : String(job.helperLabel || '').trim()
  const helperWhere = helperLabel ? helperWorkspaceText(t, job.helperWorkspace, helperLabel) : ''
  // Technical details stay out of the row and go to the command's tooltip. The command comes last,
  // so the tooltip's line limit cuts it rather than the facts; the opened row shows it whole.
  const facts = [
    helperWhere,
    timingDetail(t, job),
    isOpenAI && job.responseId ? `response: ${job.responseId}` : '',
    isOpenAI ? '' : outcomeDetail(t, job, outcome),
    cwd,
    shell && shell !== 'auto' ? shell : '',
    active && pid > 0 ? `PID ${pid}` : '',
  ].filter(Boolean).join(' · ')
  const detail = [facts, title].filter(Boolean).join('\n')
  // An OpenAI response keeps its status word: its states have no mark of their own.
  const openAIStatus = isOpenAI ? formatOpenAIBackgroundStatus(t, status) : ''
  const time = active ? '' : rowTime(job, false)
  const leftRunningLabel = t('backgroundJobs.leftRunning', { defaultValue: 'Left running by this command' })
  const stopLabel = stopping
    ? t('backgroundJobs.stopping', { defaultValue: 'Stopping...' })
    : t('backgroundJobs.stop', { defaultValue: 'Stop' })

  return (
    <li data-background-job={id} data-background-job-outcome={outcome || status}>
      {/* The whole row opens the output too; the caret button stays the keyboard control. */}
      <div
        className={`flex h-7 items-center gap-2 pl-3 pr-1.5 transition-colors hover:bg-text-primary/[0.04] ${isOpenAI ? '' : 'cursor-pointer'}`}
        data-ui="background-job-row"
        onClick={isOpenAI ? undefined : (event) => {
          if (shouldRowClickToggle(event, { selectionText: currentSelectionText() })) onToggleOutput?.(id)
        }}
      >
        {isOpenAI
          ? <span aria-hidden="true" className="inline-flex w-2.5 shrink-0 justify-center"><span className="h-1 w-1 rounded-full bg-text-secondary" /></span>
          : <OutcomeMark mark={mark} label={formatCommandOutcome(t, job, outcome)} detail={outcomeDetail(t, job, outcome)} />}
        <p className={['min-w-0 flex-1 truncate text-[11px] text-text-secondary select-text', isOpenAI || reason ? '' : 'font-mono'].join(' ')} title={detail}>{name}</p>
        {leftRunning ? (
          <span role="img" aria-label={leftRunningLabel} title={leftRunningLabel} data-ui="background-job-left-running" className="inline-flex shrink-0 text-text-tertiary">
            <Icon name="arrows-split" size={11} />
          </span>
        ) : null}
        {helperLabel ? <span data-ui="background-job-helper" className="max-w-28 shrink truncate text-[10px] text-text-tertiary" title={helperWhere}>{helperLabel}</span> : null}
        {threadLabel ? <span className="max-w-24 shrink truncate text-[10px] text-text-tertiary" title={threadLabel}>{threadLabel}</span> : null}
        {openAIStatus ? <span className={`shrink-0 text-[10px] ${openAIBackgroundStatusClass(status)}`}>{openAIStatus}</span> : null}
        {active
          ? <RunningTime job={job} />
          : time ? <span data-ui="background-job-time" className={TIME_CLASS}>{time}</span> : null}
        {/* Stop sits before the output toggle, so the toggles line up down the list. A running
            foreground command belongs to its chat turn, which the composer's Stop ends. */}
        {active && job.origin !== 'foreground' ? (
          <button
            type="button"
            onClick={() => onStopJob?.(id)}
            disabled={stopping || allBusy || job.canStop === false}
            aria-label={stopLabel}
            title={job.canStop === false ? job.killReason || stopLabel : stopLabel}
            data-ui="background-job-stop"
            className={`${ROW_ICON_BUTTON_CLASS} text-text-secondary hover:bg-danger-bg hover:text-danger-soft disabled:pointer-events-none disabled:opacity-40`}
          >
            <Icon name={stopping ? 'circle-notch' : 'stop-circle'} size={13} className={stopping ? 'animate-spin' : undefined} />
          </button>
        ) : null}
        {!isOpenAI ? (
          <button
            type="button"
            onClick={() => onToggleOutput?.(id)}
            aria-expanded={expanded}
            aria-controls={expanded ? outputId : undefined}
            aria-label={expanded
              ? t('backgroundJobs.hideOutput', { defaultValue: 'Hide output' })
              : t('backgroundJobs.showOutput', { defaultValue: 'Output' })}
            title={expanded
              ? t('backgroundJobs.hideOutput', { defaultValue: 'Hide output' })
              : t('backgroundJobs.showOutput', { defaultValue: 'Output' })}
            data-ui="background-job-output-toggle"
            className={[
              ROW_ICON_BUTTON_CLASS,
              expanded ? 'bg-text-primary/[0.11] text-text-primary' : 'text-text-tertiary hover:bg-text-primary/[0.07] hover:text-text-primary',
            ].join(' ')}
          >
            <Icon name={expanded ? 'caret-up' : 'caret-down'} size={10} />
          </button>
        ) : null}
      </div>
      {active && job.canStop === false && job.killReason ? <p className="px-3 pb-1 pl-[26px] text-[10px] text-text-tertiary">{job.killReason}</p> : null}
      {expanded && !isOpenAI ? (
        <div id={outputId} className="px-3 pb-2 pl-[26px]">
          {commandText ? (
            <div className="mt-1 rounded-md bg-surface-panel/60" data-ui="background-job-command">
              <CommandBlock command={commandText} shell={shell} className="text-[11px] leading-4" aria-label={t('backgroundJobs.commandLabel', { defaultValue: 'Command' })} />
            </div>
          ) : null}
          <BackgroundJobOutput t={t} jobId={id} running={active} />
        </div>
      ) : null}
    </li>
  )
}
