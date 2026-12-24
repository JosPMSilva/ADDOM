/**
 * Scheduled appearance: Light from `lightAt` until `darkAt`, Dark otherwise.
 * Times are local "HH:MM". When `darkAt` is earlier than `lightAt` the light
 * window wraps past midnight (for example a night-shift 20:00–08:00 light).
 */
export const DEFAULT_APPEARANCE_SCHEDULE = Object.freeze({ lightAt: '07:00', darkAt: '19:00' })

const TIME_PATTERN = /^([01]?\d|2[0-3]):([0-5]\d)$/

export function normalizeScheduleTime(raw, fallback) {
  const match = TIME_PATTERN.exec(String(raw || '').trim())
  if (!match) return fallback
  return `${match[1].padStart(2, '0')}:${match[2]}`
}

export function normalizeAppearanceSchedule(raw, fallback = DEFAULT_APPEARANCE_SCHEDULE) {
  const source = raw && typeof raw === 'object' ? raw : {}
  const safeFallback = fallback && typeof fallback === 'object' ? fallback : DEFAULT_APPEARANCE_SCHEDULE
  return {
    lightAt: normalizeScheduleTime(source.lightAt, normalizeScheduleTime(safeFallback.lightAt, DEFAULT_APPEARANCE_SCHEDULE.lightAt)),
    darkAt: normalizeScheduleTime(source.darkAt, normalizeScheduleTime(safeFallback.darkAt, DEFAULT_APPEARANCE_SCHEDULE.darkAt)),
  }
}

function minutesOf(time) {
  const [hours, minutes] = time.split(':').map(Number)
  return hours * 60 + minutes
}

function minutesOfDay(date) {
  return date.getHours() * 60 + date.getMinutes()
}

/** 'light' or 'dark' for a moment in local time. Equal times mean always light. */
export function resolveScheduledAppearance(rawSchedule, now = new Date()) {
  const { lightAt, darkAt } = normalizeAppearanceSchedule(rawSchedule)
  const light = minutesOf(lightAt)
  const dark = minutesOf(darkAt)
  if (light === dark) return 'light'
  const current = minutesOfDay(now)
  const inLight = light < dark
    ? current >= light && current < dark
    : current >= light || current < dark
  return inLight ? 'light' : 'dark'
}

/** Milliseconds until the next scheduled switch (at least one second). */
export function msUntilNextScheduledSwitch(rawSchedule, now = new Date()) {
  const { lightAt, darkAt } = normalizeAppearanceSchedule(rawSchedule)
  const nowMs = now.getTime()
  const candidates = []
  for (const time of [lightAt, darkAt]) {
    const [hours, minutes] = time.split(':').map(Number)
    const at = new Date(now)
    at.setHours(hours, minutes, 0, 0)
    if (at.getTime() <= nowMs) at.setDate(at.getDate() + 1)
    candidates.push(at.getTime() - nowMs)
  }
  return Math.max(1000, Math.min(...candidates))
}
