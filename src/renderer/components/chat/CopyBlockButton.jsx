import React from 'react'
import { writeClipboardText } from '../../utils/clipboard-write.mjs'
import Icon from '../ui/Icon.jsx'

export default function CopyBlockButton({
  text,
  className = '',
  idleLabel = 'Copy',
  copiedLabel = 'Copied',
  failedLabel = 'Copy failed',
  iconOnly = true,
  variant = 'default',
  boxClassName = 'h-5 w-5',
  iconClassName = 'text-sm',
}) {
  const [status, setStatus] = React.useState('idle')
  const timeoutRef = React.useRef(null)

  React.useEffect(() => () => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current)
  }, [])

  async function handleCopy() {
    if (timeoutRef.current) clearTimeout(timeoutRef.current)
    try {
      const copied = await writeClipboardText(text)
      setStatus(copied ? 'copied' : 'failed')
    } catch {
      setStatus('failed')
    }
    timeoutRef.current = setTimeout(() => setStatus('idle'), 1400)
  }

  const label = status === 'copied'
    ? copiedLabel
    : status === 'failed'
      ? failedLabel
      : idleLabel

  const currentIconName = status === 'copied'
    ? 'check'
    : status === 'failed'
      ? 'warning-circle'
      : 'copy'
  const resolvedVariant = String(variant || 'default').trim().toLowerCase()
  const idleToneClassName = resolvedVariant === 'ghost'
    ? 'border-transparent bg-transparent text-text-tertiary hover:bg-surface-panel hover:text-text-primary'
    : 'border-surface-border bg-surface-panel text-text-tertiary hover:text-text-primary hover:border-border-hover'
  // Copied is a quiet confirmation in the theme's grays, like a pressed button, not a success colour.
  const copiedToneClassName = resolvedVariant === 'ghost'
    ? 'border-transparent bg-surface-border/45 text-text-primary'
    : 'border-border-hover bg-surface-border/45 text-text-primary'

  return (
    <button
      type="button"
      onClick={handleCopy}
      className={[
        'inline-flex items-center justify-center rounded-md border text-[10px] font-medium transition-colors',
        iconOnly ? boxClassName : 'px-2 py-1',
        status === 'copied'
          ? copiedToneClassName
          : status === 'failed'
            ? 'border-danger-border bg-danger-bg text-danger-soft'
            : idleToneClassName,
        className,
      ].join(' ')}
      title={label}
      aria-label={label}
    >
      {iconOnly ? <Icon name={currentIconName} className={iconClassName} /> : label}
    </button>
  )
}
