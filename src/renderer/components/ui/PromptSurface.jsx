import React from 'react'

const TONE_CLASS = Object.freeze({
  neutral: 'border-0 bg-surface-panel-alt',
  decision: 'border-0 bg-surface-panel',
  success: 'border-0 bg-surface-panel-alt',
  // The same surface as an approval prompt.
  warning: 'border border-surface-border bg-surface-panel',
  danger: 'border-0 bg-surface-panel-alt',
})

function cx(...parts) {
  return parts.filter(Boolean).join(' ')
}

export default function PromptSurface({ tone = 'neutral', className = '', ...props }) {
  const resolvedTone = TONE_CLASS[tone] ? tone : 'neutral'
  return (
    <section
      data-tone={resolvedTone}
      className={cx(
        'rounded-lg px-2.5 py-2 text-text-primary',
        TONE_CLASS[resolvedTone],
        className,
      )}
      {...props}
    />
  )
}
