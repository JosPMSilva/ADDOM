/**
 * When an automation runs. Everything here takes the times it needs, so it can be checked with any clock.
 *
 * A schedule is one of:
 *   { kind: 'once', date: '2026-12-28', time: '09:00' }
 *   { kind: 'days', days: [1, 5], time: '09:00' }          1 is Monday, 7 is Sunday
 *   { kind: 'interval', everyMinutes: 120, from: <ms> }    counted from `from`, so clock changes do not move it
 *
 * An occurrence is { key, dueAt }. `once` and `days` are keyed by local date and time: the same morning
 * stays one occurrence when the clock or the time zone changes.
 */

export const MIN_INTERVAL_MINUTES = 5
const MAX_INTERVAL_MINUTES = 7 * 24 * 60
export const MISSED_RUN_LIMIT_MS = 7 * 24 * 60 * 60 * 1000
// A run that starts this soon after its time is on time.

const MINUTE_MS = 60 * 1000
const MAX_DAYS_SEARCHED = 4000

function parseDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? '').trim())
  if (!match) return null
  const [year, month, day] = match.slice(1).map(Number)
  const date = new Date(year, month - 1, day)
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? { year, month, day } : null
}

function parseTime(value) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(value ?? '').trim())
  return match ? { hour: Number(match[1]), minute: Number(match[2]) } : null
}

const two = (value) => String(value).padStart(2, '0')

export function localDateKey(ms) {
  const date = new Date(ms)
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
}

// A time the clocks skip in spring becomes the next one that exists; a repeated one in autumn is its first.
function localOccurrence({ year, month, day }, { hour, minute }) {
  const dueAt = new Date(year, month - 1, day, hour, minute).getTime()
  return { key: `${year}-${two(month)}-${two(day)}T${two(hour)}:${two(minute)}`, dueAt }
}

/** Returns { schedule } or { error }, a code the form and the agents' tool turn into words. */
export function normalizeSchedule(raw, { now = Date.now() } = {}) {
  const source = raw && typeof raw === 'object' ? raw : {}
  if (source.kind === 'interval') {
    const everyMinutes = Number(source.everyMinutes)
    if (!Number.isInteger(everyMinutes)) return { error: 'interval_invalid' }
    if (everyMinutes < MIN_INTERVAL_MINUTES) return { error: 'interval_too_short' }
    if (everyMinutes > MAX_INTERVAL_MINUTES) return { error: 'interval_too_long' }
    const from = Number(source.from)
    return { schedule: { kind: 'interval', everyMinutes, from: Number.isSafeInteger(from) && from > 0 ? from : Math.floor(now / MINUTE_MS) * MINUTE_MS } }
  }
  const time = parseTime(source.time)
  if (source.kind === 'once') {
    const date = parseDate(source.date)
    if (!date) return { error: 'date_invalid' }
    if (!time) return { error: 'time_invalid' }
    return { schedule: { kind: 'once', date: String(source.date).trim(), time: String(source.time).trim() } }
  }
  if (source.kind === 'days') {
    const days = [...new Set((Array.isArray(source.days) ? source.days : []).map(Number))].sort((a, b) => a - b)
    if (days.length === 0 || days.some((day) => !Number.isInteger(day) || day < 1 || day > 7)) return { error: 'days_invalid' }
    if (!time) return { error: 'time_invalid' }
    return { schedule: { kind: 'days', days, time: String(source.time).trim() } }
  }
  return { error: 'schedule_invalid' }
}

export function normalizeEndDate(value) {
  const text = String(value ?? '').trim()
  if (!text) return { endsOn: '' }
  return parseDate(text) ? { endsOn: text } : { error: 'end_date_invalid' }
}

// The end date itself still counts.
function endLimit(endsOn) {
  const date = parseDate(endsOn)
  return date ? new Date(date.year, date.month - 1, date.day + 1).getTime() : Infinity
}

function* occurrencesAfter(schedule, after) {
  if (schedule.kind === 'interval') {
    const step = schedule.everyMinutes * MINUTE_MS
    let index = Math.max(1, Math.floor((after - schedule.from) / step) + 1)
    for (; ; index += 1) {
      const dueAt = schedule.from + index * step
      yield { key: `every:${dueAt}`, dueAt }
    }
  }
  const time = parseTime(schedule.time)
  if (schedule.kind === 'once') {
    const occurrence = localOccurrence(parseDate(schedule.date), time)
    if (occurrence.dueAt > after) yield occurrence
    return
  }
  const start = new Date(after)
  // One day back: a skipped time in spring can fall after its own date's clock time.
  for (let offset = -1; offset < MAX_DAYS_SEARCHED; offset += 1) {
    const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + offset)
    if (!schedule.days.includes(day.getDay() || 7)) continue
    const occurrence = localOccurrence({ year: day.getFullYear(), month: day.getMonth() + 1, day: day.getDate() }, time)
    if (occurrence.dueAt > after) yield occurrence
  }
}

/** The first occurrence after `after`, or null when there is none left. */
export function nextOccurrence({ schedule, endsOn = '' }, after) {
  const limit = endLimit(endsOn)
  for (const occurrence of occurrencesAfter(schedule, after)) return occurrence.dueAt < limit ? occurrence : null
  return null
}

/** The latest occurrence in (since, now], the one before it, and how many there were. */
export function occurrencesDue({ schedule, endsOn = '' }, since, now) {
  const until = Math.min(now, endLimit(endsOn) - 1)
  if (schedule.kind === 'interval') {
    const step = schedule.everyMinutes * MINUTE_MS
    const first = Math.max(1, Math.floor((since - schedule.from) / step) + 1)
    const last = Math.floor((until - schedule.from) / step)
    const at = (index) => ({ key: `every:${schedule.from + index * step}`, dueAt: schedule.from + index * step })
    return { latest: last < first ? null : at(last), previous: last > first ? at(last - 1) : null, count: Math.max(0, last - first + 1) }
  }
  let latest = null
  let previous = null
  let count = 0
  for (const occurrence of occurrencesAfter(schedule, since)) {
    if (occurrence.dueAt > until) break
    previous = latest
    latest = occurrence
    count += 1
  }
  return { latest, previous, count }
}

/**
 * What to do now for the times since the last check: run the latest one (also after ADDOM was closed or the
 * PC slept), and how many others were missed, with the last of them. Nothing older than a week runs.
 */
export function resolveDue(automation, now) {
  // A clock that was ahead and got corrected must not hold the automation back until that later time.
  const since = Math.min(automation.checkedUntil, now)
  const { latest, previous, count } = occurrencesDue(automation, since, now)
  if (!latest) return { run: null, missed: 0 }
  if (now - latest.dueAt > MISSED_RUN_LIMIT_MS) return { run: null, missed: count, lastMissed: latest }
  return { run: latest, missed: count - 1, lastMissed: previous }
}

/** How many times a day an interval runs, for the form and the agents' card. */
export function runsPerDay(schedule) {
  return schedule.kind === 'interval' ? Math.floor((24 * 60) / schedule.everyMinutes) : 1
}
