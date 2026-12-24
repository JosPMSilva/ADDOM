import React from 'react'

// A number input with its unit inside the same 28px box, for settings rows.
export default function SettingsUnitInput({ unit = '', className = '', ...input }) {
  return (
    <span className={`flex h-7 shrink-0 items-center rounded-md border border-surface-border bg-surface transition-colors focus-within:border-accent/60 focus-within:ring-1 focus-within:ring-accent/20 ${className}`}>
      <input
        type="number"
        {...input}
        className="h-full w-16 bg-transparent px-2 text-right text-[13px] tabular-nums text-text-primary outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
      />
      {unit ? <span className="min-w-[3.25rem] pr-2 text-[12px] text-text-muted">{unit}</span> : null}
    </span>
  )
}
