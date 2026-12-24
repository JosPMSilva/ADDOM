import React from 'react'

import LMStudioLogo from '../ui/LMStudioLogo.jsx'

/**
 * The provider in the narrow rail: its logo in the trigger's text colour, a step above the model
 * label's because a thin mark reads lighter than text, or its initial where there is no logo.
 * The name stays in the trigger's tooltip and accessible name. The box is the agents icon's 16px,
 * so both land on the same pixels; the logo, cropped to its artwork, fills the 14px inside it.
 * Small (12px) sits beside 10-11px text, as in the Agents rows.
 */
export function ProviderMark({ providerId = '', logoUrl = null, label = '', small = false }) {
  const box = small ? 'h-3 w-3' : 'h-4 w-4'
  // LM Studio's brand terms require the supplied colours, without masks or filters.
  if (logoUrl && providerId === 'lmstudio') {
    return (
      <span aria-hidden="true" className={`flex ${box} shrink-0 items-center justify-center`} data-ui="provider-label" data-mark="logo">
        <LMStudioLogo className={small ? 'h-2.5 w-2.5' : 'h-3.5 w-3.5'} />
      </span>
    )
  }
  if (logoUrl) {
    const mask = `url("${logoUrl}") center / contain no-repeat content-box`
    return (
      <span
        aria-hidden="true"
        className={`block ${box} shrink-0 bg-current p-px`}
        style={{ mask, WebkitMask: mask }}
        data-ui="provider-label"
        data-mark="logo"
      />
    )
  }
  return (
    <span
      aria-hidden="true"
      className={`flex ${box} shrink-0 items-center justify-center rounded-[3px] border border-current ${small ? 'text-[8px]' : 'text-[10px]'} font-semibold leading-none`}
      data-ui="provider-label"
      data-mark="initial"
    >
      {label.charAt(0)}
    </span>
  )
}
