import React from 'react'
import { SETTINGS_SEGMENT_GROUP, settingsSegmentItem } from './settings-controls.mjs'

// A choice of how to sign in: an account or an API key.
// options: [{ value, label }]; the group's label names the choice for screen readers.
export default function AuthMethodToggle({ options = [], value = '', onChange = () => {}, disabled = false, label = '', dataUi = undefined }) {
  return (
    <div
      role="group"
      aria-label={label || undefined}
      data-ui={dataUi}
      className={SETTINGS_SEGMENT_GROUP}
    >
      {options.map((option) => {
        const active = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            disabled={disabled}
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={`${settingsSegmentItem(active)} disabled:cursor-default disabled:opacity-45`}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}
