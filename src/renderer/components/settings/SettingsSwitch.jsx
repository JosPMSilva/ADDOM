import React from 'react'

// The one on/off switch in Settings (20 × 36 px). In the light theme the outline and knob of a
// switch that is off are drawn in a text color: a white knob would vanish on a light track.
export default function SettingsSwitch({ checked = false, onChange = () => {}, label = '', disabled = false, title, id, dataUi }) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={!!checked}
      aria-label={label || undefined}
      aria-disabled={disabled}
      disabled={disabled}
      title={title}
      data-ui={dataUi}
      onClick={() => { if (!disabled) onChange(!checked) }}
      className={[
        'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors duration-100 disabled:cursor-not-allowed disabled:opacity-50',
        checked ? 'border-accent-mark bg-accent-mark' : 'border-text-muted bg-surface-panel-alt dark:border-surface-border',
      ].join(' ')}
    >
      <span
        aria-hidden="true"
        className={[
          'inline-block h-3.5 w-3.5 rounded-full transition-[translate,background-color] duration-100',
          checked ? 'translate-x-[1.125rem] bg-white' : 'translate-x-[0.1875rem] bg-text-muted dark:bg-white',
        ].join(' ')}
      />
    </button>
  )
}
