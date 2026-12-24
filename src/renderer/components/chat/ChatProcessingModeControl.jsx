import React from 'react'
import Icon from '../ui/Icon.jsx'
import { MenuSwitchRow } from './chat-header-control-ornaments.jsx'

/** The Fast switch at the top of the model menu. */
export function ProcessingModeMenuRow({ state = null, disabled = false }) {
  if (!state) return null
  return (
    <MenuSwitchRow
      checked={state.fast}
      label={state.fastLabel}
      ariaLabel={state.switchLabel}
      ariaDescription={state.description}
      title={state.title}
      disabled={disabled}
      onToggle={state.toggle}
      dataUi="chat-composer-processing-mode"
    />
  )
}

/** The mark beside the model name while fast processing is on (it may cost more). */
export function FastProcessingMark() {
  return (
    <Icon
      name="lightning"
      className="ml-1 shrink-0 text-[10px] text-text-subtle"
      aria-hidden="true"
      data-ui="chat-composer-processing-mode-mark"
    />
  )
}
