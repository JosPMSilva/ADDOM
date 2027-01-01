import { localDateKey, MIN_INTERVAL_MINUTES, nextOccurrence, normalizeSchedule, runsPerDay } from '../../../common/automations/automation-schedule.mjs'
import { formatEffortLabel } from '../chat/chat-composer-control-rail-labels.mjs'
import { formatDate, formatDateTime, formatNumber, formatRelativeCalendarDate, formatTime } from '../../i18n/formatters.mjs'

export function previewNextRun({ schedule: raw, endsOn, status }, now) {
  if (status === 'paused') return null
  const { schedule } = normalizeSchedule(raw, { now })
  return schedule ? nextOccurrence({ schedule, endsOn }, now)?.dueAt ?? null : null
}

/** Day and time. The hour has as many digits here as in a time on its own: 08:30 in German, 8:30 in Spanish. */
function dayAndTime(value, locale) {
  const twoDigits = /^\D*0/.test(formatTime(new Date(2027, 0, 4, 8, 30), { locale }))
  return formatDateTime(value, {
    locale, dateStyle: undefined, timeStyle: undefined, weekday: 'short', day: 'numeric', month: 'short', hour: twoDigits ? '2-digit' : 'numeric', minute: '2-digit',
  })
}

export function nextRunText(time, t, locale) {
  if (!time) return ''
  if (time < new Date().setHours(48, 0, 0, 0)) {
    return t('core:automations.state.nextRunDay', {
      day: formatRelativeCalendarDate(time, { locale, relativeStyle: 'long' }), time: formatTime(time, { locale }),
    })
  }
  return t('core:automations.state.nextRun', { when: dayAndTime(time, locale) })
}

const WEEKDAYS = '1,2,3,4,5'
// 4 January 2027 is a Monday.
const dayDate = (day) => new Date(2027, 0, 3 + day, 12)
const localDate = (key) => { const [year, month, day] = key.split('-').map(Number); return new Date(year, month - 1, day, 12) }

const thisYear = (date) => new Date(date).getFullYear() === new Date().getFullYear()
export const longDate = (value, locale) => formatDate(value, { locale, dateStyle: undefined, day: 'numeric', month: 'long', ...(thisYear(value) ? {} : { year: 'numeric' }) })
export const dayName = (day, locale, weekday = 'short') => formatDate(dayDate(day), { locale, dateStyle: undefined, weekday })
const isToday = (value) => new Date(value).toDateString() === new Date().toDateString()
/** Today's times go without the date. */
export const runTime = (value, locale) => (isToday(value) ? formatTime(value, { locale }) : dayAndTime(value, locale))
/** "tomorrow, 9:00", or the date and time when it is further away. */
export function dayTimeText(value, locale) {
  if (!value) return ''
  const days = Math.round((new Date(value).setHours(12, 0, 0, 0) - new Date().setHours(12, 0, 0, 0)) / (24 * 60 * 60 * 1000))
  return Math.abs(days) > 1 ? dayAndTime(value, locale) : `${formatRelativeCalendarDate(value, { locale, relativeStyle: 'long' })}, ${formatTime(value, { locale })}`
}

const clock = (time, locale) => { const [hour, minute] = time.split(':').map(Number); return formatTime(new Date(2027, 0, 4, hour, minute), { locale }) }
const amount = (value, unit, locale) => formatNumber(value, { locale, style: 'unit', unit, unitDisplay: 'long' })
const DAY = 24 * 60
export const minutesText = (minutes, locale) => (minutes % DAY === 0 && minutes > DAY ? amount(minutes / DAY, 'day', locale) : minutes % 60 === 0 && minutes > 60 ? amount(minutes / 60, 'hour', locale) : amount(minutes, 'minute', locale))

export function scheduleText({ schedule, endsOn }, t, locale) {
  let text
  if (schedule.kind === 'once') return t('core:automations.schedule.once', { date: longDate(localDate(schedule.date), locale), time: clock(schedule.time, locale) })
  if (schedule.kind === 'interval') {
    text = schedule.everyMinutes === 60 ? t('core:automations.schedule.everyHour') : t('core:automations.schedule.every', { amount: minutesText(schedule.everyMinutes, locale) })
  } else {
    const time = clock(schedule.time, locale)
    if (schedule.days.length === 7) text = t('core:automations.schedule.everyDay', { time })
    else if (schedule.days.join() === WEEKDAYS) text = t('core:automations.schedule.weekdays', { time })
    else text = t('core:automations.schedule.days', { days: new Intl.ListFormat(locale || undefined, { style: 'long' }).format(schedule.days.map((day) => dayName(day, locale, schedule.days.length === 1 ? 'long' : 'short'))), time })
  }
  return endsOn ? t('core:automations.schedule.until', { schedule: text, date: longDate(localDate(endsOn), locale) }) : text
}

/** How often an interval runs a day, when that is more than once. */
export function runsPerDayText(schedule, t, locale) {
  if (schedule.kind !== 'interval' || !(schedule.everyMinutes >= MIN_INTERVAL_MINUTES && schedule.everyMinutes <= 12 * 60)) return ''
  return t('core:automations.form.runsPerDay', { count: formatNumber(runsPerDay(schedule), { locale }) })
}

const MODE_KEYS = { ask: 'ask', autonomy: 'autonomy', full_access: 'fullAccess' }
export const permissionsText = (mode, t) => t(`settings:blocks.executionMode.mode.${MODE_KEYS[mode]}`)

export function modelName({ providerId, model }, providers) {
  const entry = (providers || []).find((provider) => provider.id === providerId)?.models?.find((candidate) => candidate.id === model)
  return entry?.label || entry?.name || model
}

export function modelText({ providerId, model, effort }, providers, t) {
  const provider = (providers || []).find((entry) => entry.id === providerId)
  return t(effort ? 'core:automations.detail.modelProviderEffort' : 'core:automations.detail.modelAndProvider', {
    model: modelName({ providerId, model }, providers), provider: provider?.name || providerId, effort: effort ? formatEffortLabel(effort, t) : '',
  })
}

const RUN_LABELS = { finished: 'finished', needs_you: 'needsYou', failed: 'failed', stopped: 'stopped', skipped: 'skipped', missed: 'missed', running: 'running', waiting: 'waiting' }
const RUN_TONES = { needs_you: 'text-warning-soft', failed: 'text-danger-soft' }

export function runLabel(run, t) {
  return run.worthALook && run.status === 'finished' ? { text: t('core:automations.run.worthALook'), tone: 'text-warning-soft' }
    : { text: t(`core:automations.run.${RUN_LABELS[run.status]}`), tone: RUN_TONES[run.status] || 'text-text-secondary' }
}

/** Whether a run still wants a look: not once its chat was opened, nor a failure after a newer run finished. `newer` are the runs after it. */
export const runIsNew = (run, newer) => Boolean(run.threadId) && !run.opened && !(run.status === 'failed' && newer.some((later) => later.status === 'finished'))

const KNOWN_REASONS = new Set(['approval', 'question', 'protected_action', 'time_limit', 'user', 'app_closed', 'chat_deleted', 'stopped', 'still_running', 'still_waiting',
  'waited_too_long', 'keys_locked', 'daily_limit', 'paused', 'closed_or_asleep', 'account_plan_limit', 'network_unreachable', 'project_folder_missing', 'left_running'])
const ON_TIME_MS = 2 * 60 * 1000

// An answer is Markdown; its code and bold marks mean nothing in a plain line.
const plain = (text) => String(text || '').replace(/`+|\*\*/g, '')

// The row shows the day the run was due, so a start on that day needs only its time.
const startTime = ({ startedAt, dueAt }, locale) => (new Date(startedAt).toDateString() === new Date(dueAt).toDateString() ? formatTime(startedAt, { locale }) : dayAndTime(startedAt, locale))

/** One line about a run: why it ended as it did, else what it answered. */
export function runSummary(run, t, locale) {
  if (run.worthALook && run.status === 'finished') return plain(run.detail)
  const parts = []
  if (KNOWN_REASONS.has(run.reason)) parts.push(t(`core:automations.reason.${run.reason}`))
  else if (run.detail) parts.push(plain(run.detail))
  if (run.status === 'finished' && run.startedAt - run.dueAt > ON_TIME_MS && !run.manual) parts.unshift(t('core:automations.run.late', { time: startTime(run, locale) }))
  if (run.times > 1) parts.push(t('core:automations.run.times', { count: formatNumber(run.times, { locale }) }))
  return parts.join(' ')
}

/** The line under an automation's name in the list and on its page. */
export function automationState(automation, t, locale) {
  const { attention, openRun, schedule } = automation
  if (openRun?.status === 'running') return { text: t('core:automations.state.running'), tone: 'text-accent' }
  if (attention) return { text: `${runLabel(attention, t).text}, ${runTime(attention.dueAt, locale)}`, tone: runLabel(attention, t).tone }
  if (openRun) return { text: t('core:automations.state.waiting'), tone: '' }
  if (automation.status === 'paused') return { text: t(automation.pausedReason === 'failures' ? 'core:automations.state.pausedFailures' : 'core:automations.state.paused'), tone: automation.pausedReason === 'failures' ? 'text-warning-soft' : '' }
  if (automation.status === 'ended') {
    // An agent can end one early, also one without a date. Ending is the last change of an ended automation.
    const planned = schedule.date || automation.endsOn
    const ended = localDateKey(automation.updatedAt)
    const day = planned && ended < planned ? ended : planned
    return { text: day ? t('core:automations.state.endedOn', { date: longDate(localDate(day), locale) }) : t('core:automations.state.ended'), tone: '' }
  }
  return { text: scheduleText(automation, t, locale), tone: '' }
}
