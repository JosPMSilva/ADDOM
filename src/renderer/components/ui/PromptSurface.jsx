import React from 'react'

const TONE_CLASS = Object.freeze({
  neutral: 'bg-surface-panel-alt',
  decision: 'bg-surface-panel',
  success: 'bg-surface-panel-alt',
  warning: 'bg-surface-panel-alt',
  danger: 'bg-surface-panel-alt',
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
        'rounded-lg border-0 px-2.5 py-2 text-text-primary',
        TONE_CLASS[resolvedTone],
        className,
      )}
      {...props}
    />
  )
}
