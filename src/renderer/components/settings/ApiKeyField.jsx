import React from 'react'
import Icon from '../ui/Icon.jsx'

// A key field whose save button sits inside it and only shows once there is something to save,
// so a page of empty fields is not a column of buttons. Enter saves too.
export default function ApiKeyField({
  value = '',
  onChange,
  onSave,
  saving = false,
  autoFocus = false,
  placeholder = '',
  inputLabel = '',
  saveLabel = '',
  saveTitle = '',
}) {
  const ready = saving || String(value).trim().length > 0
  return (
    <div className="relative min-w-0 flex-1">
      <input
        type="password"
        value={value}
        onChange={(event) => onChange?.(event.target.value)}
        onKeyDown={(event) => { if (event.key === 'Enter') onSave?.() }}
        placeholder={placeholder}
        aria-label={inputLabel}
        autoFocus={autoFocus}
        className="h-7 w-full rounded-md border border-surface-border bg-surface pl-2.5 pr-9 font-mono text-[12px] text-text-primary outline-none transition-colors placeholder-text-muted focus:border-accent-muted focus:ring-1 focus:ring-accent-muted/30"
      />
      <button
        type="button"
        onClick={onSave}
        disabled={!ready || saving}
        aria-label={saveLabel}
        title={saveTitle}
        className={`absolute right-1 top-1/2 flex size-5 -translate-y-1/2 items-center justify-center rounded bg-primary-fill text-on-primary transition-colors hover:bg-primary-fill-hover disabled:cursor-default ${ready ? '' : 'invisible'}`}
      >
        {saving ? <Icon name="spinner" className="animate-spin" size={12} /> : <Icon name="check" size={12} />}
      </button>
    </div>
  )
}
