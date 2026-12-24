import Icon from '../ui/Icon.jsx'

export function ChevronDownIcon({ open }) {
  return <Icon name="caret-down" size={14} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
}

// A switch row at the top of the model menu, for a setting of the chosen model (extended
// thinking, fast processing). `hint` shows on hover and focus. It sits outside the model
// listboxes but in the popup's arrow-key ring (data-listbox-nav), not in the Tab order.
export function MenuSwitchRow({
  checked = false,
  label = '',
  hint = '',
  ariaLabel = '',
  ariaDescription = '',
  title = '',
  disabled = false,
  onToggle = () => {},
  dataUi = '',
}) {
  return (
    <button
      type="button"
      role="switch"
      data-listbox-nav=""
      tabIndex={-1}
      aria-checked={checked}
      aria-label={ariaLabel || label}
      aria-description={ariaDescription || undefined}
      disabled={disabled}
      onClick={onToggle}
      className="group mb-0.5 flex min-h-7 w-full items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-[11px] text-text-secondary transition-colors hover:bg-surface-panel-alt hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-50 focus-inset"
      data-ui={dataUi || undefined}
      title={title || undefined}
    >
      <span className="min-w-0 flex-1 truncate font-medium">{label}</span>
      {hint ? (
        <span className="max-w-0 overflow-hidden truncate text-[10px] text-text-tertiary opacity-0 transition-opacity group-hover:max-w-[40%] group-hover:opacity-100 group-focus-visible:max-w-[40%] group-focus-visible:opacity-100">
          {hint}
        </span>
      ) : null}
      <span
        className={[
          'inline-flex h-4.5 w-8 shrink-0 items-center rounded-full border px-[2px] transition-colors',
          checked
            ? 'justify-end border-border-hover bg-surface-panel-alt'
            : 'justify-start border-surface-border bg-surface-panel',
        ].join(' ')}
        aria-hidden="true"
      >
        <span className="h-3.5 w-3.5 rounded-full bg-accent-strong shadow-[0_1px_2px_rgb(var(--theme-shadow-rgb)_/_0.18)]" />
      </span>
    </button>
  )
}

export function SelectorBadge({ tone = 'neutral', label = '', title = '' }) {
  const className = tone === 'reviewed'
    ? 'border-success/30 bg-success-bg/20 text-success'
    : tone === 'catalog'
      ? 'border-info-border/40 bg-info-bg/40 text-info-soft'
      : tone === 'estimated'
        ? 'border-warning/30 bg-warning/10 text-warning'
      : tone === 'runtime'
        ? 'border-accent/30 bg-accent/10 text-accent-soft'
        : 'border-surface-border bg-surface-panel-alt text-text-muted'
  return (
    <span
      className={['inline-flex shrink-0 rounded-md border px-1.5 py-0.5 text-[9px] uppercase tracking-wide', className].join(' ')}
      title={title || label}
    >
      {label}
    </span>
  )
}
