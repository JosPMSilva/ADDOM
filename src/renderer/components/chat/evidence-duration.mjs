import { formatDurationMs, formatNumber } from '../../i18n/formatters.mjs'

// Under 10 s one decimal (1,5 s in pt-BR), as the English label; longer runs in minutes and seconds.
// Formatted in the language the labels use.
export function formatEvidenceDuration(durationMs, locale = '') {
  if (durationMs < 1000) return formatNumber(durationMs, { locale, style: 'unit', unit: 'millisecond', unitDisplay: 'narrow' })
  if (durationMs < 10_000) {
    return formatNumber(durationMs / 1000, { locale, style: 'unit', unit: 'second', unitDisplay: 'narrow', maximumFractionDigits: 1 })
  }
  return formatDurationMs(durationMs, { locale, maxParts: 2 })
}
