export function formatExecutionTime({ seconds = 0, startedAt = 0, locale = 'en' } = {}) {
  const total = Math.max(0, Math.round(Number(seconds || 0) || 0))
  if (total >= OLD_TURN_DATE_THRESHOLD_SECONDS && Number(startedAt || 0) > 0) {
    return new Intl.DateTimeFormat(locale, { day: '2-digit', month: '2-digit' }).format(new Date(startedAt))
  }
  const unit = (value, name) =>
    new Intl.NumberFormat(locale, {
      style: 'unit',
      unit: name,
      unitDisplay: 'narrow',
    }).format(value)
  const roundedHours = Math.round(total / 3_600)
  const days = Math.floor(roundedHours / 24)
  if (days > 0) {
    const hours = roundedHours % 24
    return hours > 0 ? `${unit(days, 'day')} ${unit(hours, 'hour')}` : unit(days, 'day')
  }
  const roundedMinutes = Math.round(total / 60)
  const hours = Math.floor(roundedMinutes / 60)
  if (hours > 0) {
    const minutes = roundedMinutes % 60
    return minutes > 0 ? `${unit(hours, 'hour')} ${unit(minutes, 'minute')}` : unit(hours, 'hour')
  }
  const minutes = Math.floor(total / 60)
  const remainder = total % 60
  if (minutes <= 0) return unit(remainder, 'second')
  return `${unit(minutes, 'minute')} ${unit(remainder, 'second')}`
}

const OLD_TURN_DATE_THRESHOLD_SECONDS = 7 * 24 * 60 * 60
