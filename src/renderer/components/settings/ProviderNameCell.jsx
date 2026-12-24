import React from 'react'
import { PROVIDER_NAME_COLUMN } from './provider-row-layout.mjs'

// Logo, name and a one-word state under the name, so the page reads as a list of what is ready.
// tone: 'on' (ready), 'pending' (in progress) or 'off' (not set up).
export default function ProviderNameCell({ logo = null, name = '', status = '', tone = 'off' }) {
  return (
    <div className={PROVIDER_NAME_COLUMN} data-ui="settings-provider-name">
      <span aria-hidden="true" className="flex size-4 shrink-0 items-center justify-center">{logo}</span>
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-[13px] font-medium leading-4 text-text-primary" title={name}>{name}</span>
        {status ? (
          <span
            data-ui="settings-provider-status"
            data-tone={tone}
            className={`flex items-center gap-1.5 text-[12px] leading-4 ${tone === 'off' ? 'text-text-muted' : 'text-text-secondary'}`}
          >
            {tone !== 'off' ? (
              <span aria-hidden="true" data-ui="settings-provider-status-dot" className={`size-1.5 shrink-0 rounded-full ${tone === 'on' ? 'bg-text-primary' : 'animate-pulse bg-accent'}`} />
            ) : null}
            <span className="truncate">{status}</span>
          </span>
        ) : null}
      </span>
    </div>
  )
}
