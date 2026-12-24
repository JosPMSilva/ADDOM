import React from 'react'
import Icon from './Icon.jsx'

// The key hints the decision cards draw inside their buttons. Screen readers hear the card's
// own announcement instead, so the chips stay hidden from them.
export function ShortcutEscChip() {
  return (
    <span
      data-ui="approval-shortcut-esc"
      aria-hidden="true"
      className="inline-flex h-3.5 min-w-3.5 shrink-0 items-center justify-center rounded-sm bg-surface px-0.5 font-mono text-[9px] font-medium leading-none tracking-wide text-text-tertiary"
    >
      esc
    </span>
  )
}

export function ShortcutEnterChip() {
  return (
    <span
      data-ui="approval-shortcut-enter"
      aria-hidden="true"
      className="inline-flex h-3.5 min-w-3.5 shrink-0 items-center justify-center rounded-sm bg-surface px-0.5 text-text-tertiary"
    >
      <Icon name="lucide:corner-down-left" size={10} className="block" />
    </span>
  )
}
