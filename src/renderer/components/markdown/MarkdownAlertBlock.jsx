import React from 'react'
import { useTranslation } from 'react-i18next'

// ADDOM's palette has no blue or purple, so note and important stay neutral and differ by weight.
// Not the accent: themes choose it, and a red or green accent would read as caution or tip.
const ALERT_TONES = Object.freeze({
  note: { border: 'border-text-muted', title: 'text-text-secondary' },
  tip: { border: 'border-success', title: 'text-success' },
  important: { border: 'border-text-primary', title: 'text-text-primary' },
  warning: { border: 'border-warning', title: 'text-warning' },
  caution: { border: 'border-danger', title: 'text-danger' },
})

// A GitHub alert (`> [!WARNING]`): a titled callout instead of a quote, in every Markdown surface.
export default function MarkdownAlertBlock({ type, children }) {
  const { t } = useTranslation('core')
  const tone = ALERT_TONES[type] || ALERT_TONES.note
  return (
    <div role="note" data-markdown-alert={type} className={`my-3 border-l-2 pl-3 ${tone.border}`}>
      <p className={`mb-1 font-semibold ${tone.title}`}>{t(`markdownAlert.${type}`)}</p>
      <div className="[&>:last-child]:mb-0">{children}</div>
    </div>
  )
}
