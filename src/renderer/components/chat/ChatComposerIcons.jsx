import React from 'react'
import Icon from '../ui/Icon.jsx'

// A short arrow, drawn on the 14-unit grid's centre so it sits in the middle of the button.
export function SendIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 7h8M7 3l4 4-4 4" />
    </svg>
  )
}

export function StopIcon() {
  // An even box keeps the square centered at every display scale. Drawn with currentColor, not a background: High Contrast replaces backgrounds and would blank it.
  return (
    <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden="true" className="block">
      <rect x="10" y="10" width="28" height="28" rx="6.5" fill="currentColor" />
    </svg>
  )
}

export function JumpToLatestIcon() {
  return <Icon name="caret-down" className="text-base" />
}
