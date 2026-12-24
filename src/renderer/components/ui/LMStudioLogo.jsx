import React from 'react'
import { getLogoUrl } from '../../utils/model-logos.js'

// Use the supplied black/white artwork, without masks, opacity or colour filters.
export default function LMStudioLogo({ className = '', ...props }) {
  return (
    <span {...props} aria-hidden="true" className={`relative block shrink-0 ${className}`}>
      <img src={getLogoUrl('provider-logos/lmstudio-dark.svg')} alt="" data-ui="lmstudio-logo-dark" className="absolute inset-0 h-full w-full object-contain" />
      <img src={getLogoUrl('provider-logos/lmstudio.svg')} alt="" data-ui="lmstudio-logo-light" className="absolute inset-0 h-full w-full object-contain" />
    </span>
  )
}
