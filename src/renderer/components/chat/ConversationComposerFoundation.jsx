import React from 'react'

// The fill alone draws the field and the caret shows its focus. The clear border keeps the layout and
// becomes a real edge in high-contrast mode.
const INPUT_SURFACE_CLASS = 'overflow-visible rounded-2xl border border-transparent bg-surface-panel-alt/85 backdrop-blur-sm'
// 28 px inside a 2 px margin: the button keeps the 32 px slot, so its centre does not move.
const ACTION_BUTTON_CLASS = 'm-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border transition-colors disabled:cursor-not-allowed disabled:opacity-35'

function mergeClasses(baseClassName, className) {
  return `${baseClassName} ${className || ''}`.trim()
}

// The composer's box: the draft and its buttons on one row; the status line sits under it.
export function ConversationComposerInputSurface({ className = '', children, ...props }) {
  return (
    <div className={mergeClasses(INPUT_SURFACE_CLASS, className)} data-composer-surface="" {...props}>
      {children}
    </div>
  )
}

export const ConversationComposerActionButton = React.forwardRef(function ConversationComposerActionButton({
  tone = 'send',
  className = '',
  type = 'button',
  children,
  ...props
}, ref) {
  const toneClassName = tone === 'stop'
    ? 'border-accent-key bg-accent-key text-on-accent enabled:hover:bg-accent-key-hover'
    : props.disabled
      ? 'border-surface-border bg-transparent text-text-muted hover:bg-transparent'
      : 'border-accent-key bg-accent-key text-on-accent hover:bg-accent-key-hover'
  return (
    <button
      ref={ref}
      type={type}
      className={mergeClasses(`${ACTION_BUTTON_CLASS} ${toneClassName}`, className)}
      {...props}
    >
      {children}
    </button>
  )
})

/** Shared visual boundary; each conversation supplies only the controls valid for its scope. */
export default function ConversationComposerFoundation({ variant = 'root', children }) {
  return (
    <div
      // The padding sits outside the column's width limit, so the box is as wide as the messages above it.
      // Its bottom matches the main composer's, so the two boxes line up side by side.
      className={variant === 'agent' ? 'shrink-0 bg-transparent px-4 pb-2 pt-4' : 'contents'}
      data-composer-variant={variant}
    >
      {children}
    </div>
  )
}
