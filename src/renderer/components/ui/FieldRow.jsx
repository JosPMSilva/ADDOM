import React from 'react'

function cx(...parts) {
  return parts.filter(Boolean).join(' ')
}

// One settings row: label and description on the left, one compact control flush right.
// layout="stack" puts wide content (previews, lists, long text) under the label instead.
export default function FieldRow({
  label,
  description,
  children,
  status,
  htmlFor,
  layout = 'inline',
  className = '',
}) {
  const stacked = layout === 'stack'
  return (
    <div
      data-ui="settings-row"
      className={cx(
        'border-t border-divider py-3',
        stacked ? 'flex flex-col gap-3' : 'flex min-h-[3.25rem] flex-wrap items-center justify-between gap-x-6 gap-y-2',
        className,
      )}
    >
      <div className={stacked ? 'min-w-0' : 'min-w-[12rem] flex-1'}>
        {label ? (
          <label htmlFor={htmlFor} className="text-[13px] font-medium text-text-primary">
            {label}
          </label>
        ) : null}
        {description ? <p className="mt-0.5 max-w-prose text-[12px] leading-[1.125rem] text-text-secondary">{description}</p> : null}
        {/* Current state, in the same muted voice as the description. */}
        {status ? (
          <p className="mt-0.5 text-[12px] leading-[1.125rem] text-text-muted" data-ui="field-row-status">{status}</p>
        ) : null}
      </div>
      <div className={stacked ? 'min-w-0' : 'flex min-w-0 shrink-0 items-center justify-end gap-2'}>{children}</div>
    </div>
  )
}
